import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

/**
 * PRD-1 Faz G/H — T3 monitoring + learning-loop kancaları. Hepsi tenant-scoped, READ
 * (matchOutcomes yalnız eventual_outcome doldurur — retraining YOK). Prod'a otomatik koşMAZ.
 */

/** Prediction/olasılık/risk-band dağılımı + eksik-feature oranı (snapshot'tan). */
export async function t3PredictionStats(tenantId: number, modelVersionId: number) {
  const p = (await db.execute(sql`
    select count(*)::int as n,
      avg(probability)::float as mean_prob,
      percentile_cont(0.5) within group (order by probability)::float as p50,
      percentile_cont(0.9) within group (order by probability)::float as p90,
      max(probability)::float as max_prob,
      count(*) filter (where risk_band='HIGH')::int as high,
      count(*) filter (where risk_band='MEDIUM')::int as medium,
      count(*) filter (where risk_band='LOW')::int as low,
      count(*) filter (where eventual_outcome is not null)::int as with_outcome
    from ml_predictions
    where tenant_id = ${tenantId} and prediction_type='T3' and model_version_id = ${modelVersionId}
  `) as unknown as { rows: { n: number; mean_prob: number; p50: number; p90: number; max_prob: number; high: number; medium: number; low: number; with_outcome: number }[] }).rows[0];

  // eksik-feature oranı: snapshot jsonb'de null değer içeren tahmin oranı
  const miss = (await db.execute(sql`
    select count(*)::int as n,
      count(*) filter (where exists (
        select 1 from jsonb_each(features) e where e.value = 'null'::jsonb
      ))::int as with_missing
    from ml_feature_snapshots
    where tenant_id = ${tenantId} and entity_type='appointment'
  `) as unknown as { rows: { n: number; with_missing: number }[] }).rows[0];

  return { ...p, missingFeatureRate: miss.n ? miss.with_missing / miss.n : 0 };
}

/**
 * LEARNING LOOP — outcome accumulation. Randevu artık geldi/gelmedi ise eventual_outcome doldurur
 * (gelmedi=1, geldi=0). eventual_outcome NULL olanları günceller (idempotent). RETRAINING YOK.
 */
export async function matchOutcomesT3(tenantId: number): Promise<number> {
  const r = (await db.execute(sql`
    update ml_predictions p
    set eventual_outcome = case when a.status='gelmedi' then 1 when a.status='geldi' then 0 end,
        outcome_recorded_at = now()
    from appointments a
    where p.tenant_id = ${tenantId} and p.prediction_type='T3' and p.entity_type='appointment'
      and p.entity_id = a.id and a.tenant_id = ${tenantId}
      and a.status in ('geldi','gelmedi') and p.eventual_outcome is null
  `) as unknown as { rowCount?: number }).rowCount ?? 0;
  return r;
}

/** Kalibrasyon/başarım izleme — eventual_outcome dolu tahminler üzerinde Brier + base-rate + drift. */
export async function t3CalibrationMonitor(tenantId: number, modelVersionId: number) {
  const rows = (await db.execute(sql`
    select probability, eventual_outcome
    from ml_predictions
    where tenant_id = ${tenantId} and prediction_type='T3' and model_version_id = ${modelVersionId}
      and eventual_outcome is not null
  `) as unknown as { rows: { probability: number; eventual_outcome: number }[] }).rows;
  const n = rows.length;
  if (n === 0) return { n: 0 };
  const base = rows.reduce((s, r) => s + r.eventual_outcome, 0) / n;
  const brier = rows.reduce((s, r) => s + (r.probability - r.eventual_outcome) ** 2, 0) / n;
  // 10-kova kalibrasyon eğrisi (pred vs obs)
  const bins = Array.from({ length: 10 }, () => ({ sp: 0, so: 0, k: 0 }));
  for (const r of rows) { const b = Math.min(9, Math.floor(r.probability * 10)); bins[b].sp += r.probability; bins[b].so += r.eventual_outcome; bins[b].k++; }
  const curve = bins.filter((b) => b.k > 0).map((b) => ({ pred: +(b.sp / b.k).toFixed(3), obs: +(b.so / b.k).toFixed(3), n: b.k }));
  return { n, observedBaseRate: +base.toFixed(4), brier: +brier.toFixed(4), calibrationCurve: curve };
}

/** Drift: eğitim base-rate'i (≈%7) ile canlı observed base-rate'i karşılaştırır. */
export async function t3BaseRateDrift(tenantId: number, modelVersionId: number, trainBaseRate = 0.071) {
  const m = await t3CalibrationMonitor(tenantId, modelVersionId);
  if (!m.n) return { status: "no_outcomes" as const };
  const drift = (m.observedBaseRate ?? 0) - trainBaseRate;
  return { trainBaseRate, observedBaseRate: m.observedBaseRate, drift: +drift.toFixed(4),
    alert: Math.abs(drift) > 0.03 ? "DRIFT_ALERT" as const : "ok" as const };
}
