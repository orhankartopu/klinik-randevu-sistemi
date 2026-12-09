/**
 * Faz J2 — T3 FORWARD SHADOW harness (izole replika, prod'a DOKUNMAZ).
 * Gerçek GELECEK/pending randevular (date > cutoff, status=bekliyor) üzerinde tahmin üretir;
 * outcome HENÜZ YOK (pending) → forward mekaniği + as-of integrity gösterilir.
 * t3-serve-v2, is_active=false. HİÇBİR aksiyon (SMS/reminder/task/UI). Retraining YOK.
 *   ART_PATH=... DATABASE_URL=... npx tsx --tsconfig tests/tsconfig.itest.json scripts/ml/forward-shadow.ts
 */
import { appendFileSync, writeFileSync, readFileSync } from "node:fs";
import { sql } from "drizzle-orm";
import { db } from "../../src/lib/db";
import { computeT3Features } from "../../src/lib/ml/features/t3-appointment";
import { predictT3, type T3Artifact } from "../../src/lib/ml/inference/t3-model";
import { ensureModelVersion, persistT3Prediction } from "../../src/lib/ml/inference/persist";
import { matchOutcomesT3, t3PredictionStats } from "../../src/lib/ml/monitoring/t3-monitor";
import { Pool } from "pg";
import { ingestT3Evidence, isRuntimeEvidenceWriteEnabled, canaryLimit, type T3EvidenceInput } from "../../src/lib/ai/evidence-ingest";

const CUTOFF = process.env.CUTOFF || "2026-08-28"; // prediction anı (bugün)
const HORIZON = Number(process.env.HORIZON || 1); // kaç gün ilerisi (gün-öncesi tahmin)
const OUT = process.env.SHADOW_OUT || "/tmp/forward-shadow.txt";
const ART = JSON.parse(readFileSync(process.env.ART_PATH || "/tmp/artifacts/t3-serve-v2.json", "utf8")) as T3Artifact;
const log = (s: string) => appendFileSync(OUT, s + "\n");
async function mapLimit<T, R>(a: T[], l: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const r: R[] = new Array(a.length); let i = 0;
  await Promise.all(Array.from({ length: l }, async () => { while (i < a.length) { const k = i++; r[k] = await fn(a[k]); } }));
  return r;
}

async function main() {
  writeFileSync(OUT, "T3 FORWARD SHADOW — prediction cutoff " + CUTOFF + " (t3-serve-v2, is_active=false)\n");
  const mvId = await ensureModelVersion(1, { modelType: "T3", algorithm: "HistGradientBoosting+sigmoid(Platt)",
    featureSetVersion: "v1", modelVersion: process.env.MODEL_VER || "t3-serve-v2", metrics: ART.metrics_test, calibrationMethod: "sigmoid" });
  const active = (await db.execute(sql`select is_active from ml_model_versions where id=${mvId}`) as unknown as { rows: { is_active: boolean }[] }).rows[0].is_active;
  log("model: id=" + mvId + " is_active=" + active);

  // FORWARD set = gelecek/pending (karar VERİLMEMİŞ) randevular
  const fwd = (await db.execute(sql`
    select id, to_char(date,'YYYY-MM-DD') as date from appointments
    where tenant_id=1 and date > ${CUTOFF}::date and date <= (${CUTOFF}::date + ${HORIZON}::int) and status='bekliyor' order by date
  `) as unknown as { rows: { id: number; date: string }[] }).rows;
  log("forward set (pending, date>cutoff): " + fwd.length + " randevu (" + fwd[0]?.date + " → " + fwd[fwd.length-1]?.date + ")");

  // Phase 1.34B — runtime evidence: flag + gerçek model version (hard-code YOK) + as_of (predictionAt).
  const writeEvidence = isRuntimeEvidenceWriteEnabled();
  const modelVersionStr = (await db.execute(sql`select model_version from ml_model_versions where id=${mvId}`) as unknown as { rows: { model_version: string | null }[] }).rows[0]?.model_version ?? null;
  const asOfIso = new Date(CUTOFF + "T00:00:00Z").toISOString();
  const evidenceInputs: T3EvidenceInput[] = [];

  // Tahmin üret + persist (idempotent, tenant-scoped). Outcome NULL kalır (pending).
  let created = 0, nullF082 = 0, invalidProb = 0;
  await mapLimit(fwd, 24, async (a) => {
    const f = await computeT3Features({ tenantId: 1, appointmentId: a.id });
    if (!f) return;
    const fv = f as unknown as Record<string, number | null>;
    if (fv.f082NoshowSegmentRate == null) nullF082++;
    const pred = predictT3(ART, fv);
    if (!(pred.probability >= 0 && pred.probability <= 1)) invalidProb++;
    const r = await persistT3Prediction({ tenantId: 1, appointmentId: a.id, asOf: new Date(CUTOFF + "T00:00:00Z"),
      features: fv, prediction: pred, modelVersionId: mvId, featureSetVersion: "v1" });
    if (r.created) created++;
    // YALNIZ bu run'da CREATED prediction'lar (§103 only-new; historical backfill imkânsız). forward set = pending.
    if (writeEvidence && r.created) {
      evidenceInputs.push({ predictionId: r.predictionId, tenantId: 1, appointmentId: a.id,
        appointmentTenantId: 1, appointmentStatus: "bekliyor", appointmentDate: a.date, asOf: asOfIso,
        probability: pred.probability, riskBand: pred.riskBand, modelVersion: modelVersionStr });
    }
  });
  log("forward prediction yazıldı: " + created + " | invalid prob: " + invalidProb);

  // Phase 1.34B — RUNTIME EVIDENCE INGEST (flag-gated; default OFF → no-op). T3 aktivasyonu DEĞİL; aksiyon YOK.
  if (writeEvidence) {
    const cap = canaryLimit();
    const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
    try {
      const exec = { query: async (text: string, params?: unknown[]) => ({ rows: (await pool.query(text, params as unknown[])).rows as Record<string, unknown>[] }) };
      const em = await ingestT3Evidence(exec, evidenceInputs, { maxWrites: cap, now: new Date().toISOString() });
      log("evidence ingest (ON): " + JSON.stringify(em) + " | cap=" + (cap ?? "none") + " | new_preds=" + evidenceInputs.length);
    } finally { await pool.end(); }
  } else {
    log("evidence ingest: DISABLED (AI_EVIDENCE_RUNTIME_WRITE!=1) — no-op");
  }

  // OUTCOME MATCHING — pending oldukları için 0 eşleşmeli (forward: sonuç henüz yok)
  const matched = await matchOutcomesT3(1);
  const pending = (await db.execute(sql`select count(*)::int c from ml_predictions where tenant_id=1 and model_version_id=${mvId} and eventual_outcome is null`) as unknown as { rows: { c: number }[] }).rows[0].c;
  log("outcome matched (resolved): " + matched + " | pending (henüz sonuç yok): " + pending);

  // AS-OF INTEGRITY (§8): pending prediction'ların hiçbirinde outcome sızıntısı olmamalı
  const leaked = (await db.execute(sql`
    select count(*)::int c from ml_predictions p join appointments a on a.id=p.entity_id and a.tenant_id=p.tenant_id
    where p.tenant_id=1 and p.model_version_id=${mvId} and p.eventual_outcome is not null and a.status='bekliyor'
  `) as unknown as { rows: { c: number }[] }).rows[0].c;
  log("as-of integrity: pending randevuya outcome sızıntısı = " + leaked + " (0 olmalı)");

  // DAĞILIM + risk band
  const stats = await t3PredictionStats(1, mvId);
  log("\n=== FORWARD PREDICTION DAĞILIMI ===");
  log(JSON.stringify(stats));

  // F082 HEALTH (§15): tekrar sabit-median'a dönmedi mi
  const f082 = (await db.execute(sql`
    select count(*)::int total,
      count(*) filter (where (features->>'f082NoshowSegmentRate') is not null)::int nonnull,
      count(distinct (features->>'f082NoshowSegmentRate'))::int distinct_vals
    from ml_feature_snapshots s
    where s.tenant_id=1 and s.entity_id in (select entity_id from ml_predictions where model_version_id=${mvId})
  `) as unknown as { rows: { total: number; nonnull: number; distinct_vals: number }[] }).rows[0];
  log("\n=== F082 HEALTH ===");
  log("total=" + f082.total + " nonnull=" + f082.nonnull + " distinct=" + f082.distinct_vals +
      " → " + (f082.distinct_vals >= 2 ? "SAĞLIKLI (varying, sabit-median DEĞİL)" : (f082.total > 5 ? "CRITICAL_ALERT (distinct=1 sabit-median?)" : "az örneklem")));

  // TENANT + DATA QUALITY
  const dup = (await db.execute(sql`select count(*)::int c from (select tenant_id,model_version_id,entity_id,as_of_ts,count(*) c from ml_predictions group by 1,2,3,4 having count(*)>1) x`) as unknown as { rows: { c: number }[] }).rows[0].c;
  const tmix = (await db.execute(sql`select count(*)::int c from ml_predictions where tenant_id not in (1,2)`) as unknown as { rows: { c: number }[] }).rows[0].c;
  log("\n=== DATA QUALITY ===");
  log("duplicate=" + dup + " | tenant-mismatch=" + tmix + " | invalid-prob=" + invalidProb + " | f082-null=" + nullF082);

  log("\n=== PERFORMANS / LIFT / CALIBRATION ===");
  log("completed forward outcomes = " + matched + " → INSUFFICIENT_EVIDENCE (performans/lift/kalibrasyon hesaplanamaz; gelecek outcome birikmeli)");
  log("\nDONE");
  process.exit(0);
}
main().catch((e) => { log("ERROR " + (e as Error).message); process.exit(1); });
