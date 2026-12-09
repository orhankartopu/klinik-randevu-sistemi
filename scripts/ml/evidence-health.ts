/**
 * Phase 1.39 — EVIDENCE HEALTH + LEARNING-LOOP STATE (SALT-OKUMA).
 *
 * ai_evidence üzerinden gözlemsel sağlık özeti + öğrenme-döngüsü durumu üretir. YALNIZ SELECT.
 * DB'ye YAZMAZ; hiçbir yazma/maturation çağrısı yok. Tenant fail-closed (TENANT_ID; fallback YOK).
 * PII YOK — yalnız teknik sayımlar/kimlik. Overclaim YOK (bkz. learning-state.ts).
 *   TENANT_ID=1 DATABASE_URL=... npx tsx --tsconfig tests/tsconfig.itest.json scripts/ml/evidence-health.ts
 */
import { sql } from "drizzle-orm";
import { db } from "../../src/lib/db";
import { classifyLearningState, learningStateRationale } from "../../src/lib/ai/learning-state";
import { MIN_MATURED, MIN_POSITIVE } from "../../src/lib/ai/evaluation";

function resolveTenantId(): number {
  const raw = process.env.TENANT_ID;
  if (!raw || !/^[0-9]+$/.test(raw.trim())) throw new Error("TENANT_ID pozitif tam sayı olmalı (fail-closed; fallback YOK).");
  const t = parseInt(raw.trim(), 10);
  if (t <= 0) throw new Error("TENANT_ID pozitif olmalı.");
  return t;
}

async function main() {
  const tenantId = resolveTenantId();

  const h = (await db.execute(sql`
    select
      count(*)::int as total,
      count(*) filter (where quality = 'IMMATURE')::int as immature,
      count(*) filter (where quality = 'VALID')::int as valid,
      count(*) filter (where quality = 'UNKNOWN')::int as unknown,
      count(*) filter (where quality = 'INVALID')::int as invalid,
      count(*) filter (where quality = 'VALID' and outcome_status = 'POSITIVE')::int as valid_positive,
      count(*) filter (where quality = 'VALID' and outcome_status = 'NEGATIVE')::int as valid_negative,
      count(distinct tenant_id)::int as tenants,
      count(distinct correlation_id)::int as correlations,
      count(*)::int - count(distinct evidence_id)::int as duplicate_evidence_ids,
      to_char(min(prediction_at) filter (where quality='IMMATURE'), 'YYYY-MM-DD"T"HH24:MI:SSZ') as oldest_immature_pred_at,
      to_char(max(created_at), 'YYYY-MM-DD"T"HH24:MI:SSZ') as newest_created_at,
      avg(lead_time_ms) filter (where quality='VALID')::bigint as avg_valid_lead_ms
    from ai_evidence
    where tenant_id = ${tenantId}
  `) as unknown as { rows: Record<string, number | string | null>[] }).rows[0];

  const immature = Number(h.immature ?? 0);
  const valid = Number(h.valid ?? 0);
  const positive = Number(h.valid_positive ?? 0);
  const total = Number(h.total ?? 0);
  const stInput = { immatureCount: immature, validCount: valid, positiveCount: positive, minMatured: MIN_MATURED, minPositive: MIN_POSITIVE };
  const state = classifyLearningState(stInput);

  console.log(JSON.stringify({
    phase: "1.39",
    tenant_id: tenantId,
    evidence_health: {
      total, immature, valid, unknown: Number(h.unknown ?? 0), invalid: Number(h.invalid ?? 0),
      valid_positive: positive, valid_negative: Number(h.valid_negative ?? 0),
      distinct_tenants: Number(h.tenants ?? 0), distinct_correlations: Number(h.correlations ?? 0),
      duplicate_evidence_ids: Number(h.duplicate_evidence_ids ?? 0),
      oldest_immature_prediction_at: h.oldest_immature_pred_at ?? null,
      newest_created_at: h.newest_created_at ?? null,
      maturation_rate: total > 0 ? +(valid / total).toFixed(4) : null,
      avg_valid_lead_ms: h.avg_valid_lead_ms == null ? null : Number(h.avg_valid_lead_ms),
      lead_precision: "AVAILABLE_DATE", // outcomeAt randevu TARİHİ (kesin timestamp değil)
    },
    evaluation_gate: {
      persistent_valid: valid, matured: valid, positive,
      MIN_MATURED, MIN_POSITIVE,
      status: valid >= MIN_MATURED && positive >= MIN_POSITIVE ? "EVALUATION_READY" : "INSUFFICIENT_EVIDENCE",
      metrics: null,
    },
    learning_state: { state, rationale: learningStateRationale(state, stInput) },
    scientific_boundary: "persistent evidence ≠ model validated; accumulation ≠ causal; no ROI claim; T3 shadow-only (is_active=false).",
  }, null, 2));
  process.exit(0);
}

main().catch((e) => { console.error("ERROR", (e as Error).message); process.exit(1); });
