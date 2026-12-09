/**
 * Phase 1.40 — LEARNING INTELLIGENCE HEALTH (SALT-OKUMA).
 *
 * Evidence → Error Intelligence → Hypothesis → Learning State zincirini gözlemsel raporlar.
 * YALNIZ SELECT. DB'ye YAZMAZ (persistence yok). Tenant fail-closed (TENANT_ID; fallback YOK). PII YOK.
 * Bugün matured VALID=0 → errors=0/INSUFFICIENT, hypotheses=0 (dürüst; olgunlaşınca kendiliğinden dolar).
 *   TENANT_ID=1 DATABASE_URL=... npx tsx --tsconfig tests/tsconfig.itest.json scripts/ml/learning-intelligence-health.ts
 */
import { sql } from "drizzle-orm";
import { db } from "../../src/lib/db";
import { classifyError, summarizeErrors, type ErrorClass } from "../../src/lib/ai/error-intelligence";
import { generateHypotheses } from "../../src/lib/ai/learning-hypothesis";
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
  const now = new Date().toISOString();

  const h = (await db.execute(sql`
    select count(*)::int total,
      count(*) filter (where quality='IMMATURE')::int immature,
      count(*) filter (where quality='VALID')::int valid,
      count(*) filter (where quality='UNKNOWN')::int unknown,
      count(*) filter (where quality='INVALID')::int invalid,
      count(*) filter (where quality='VALID' and outcome_status='POSITIVE')::int valid_positive
    from ai_evidence where tenant_id = ${tenantId}
  `) as unknown as { rows: Record<string, number>[] }).rows[0];

  // Matured VALID evidence → predicted class (ml_predictions.risk_band) → error classification
  const rows = (await db.execute(sql`
    select e.evidence_id, e.outcome_fact, e.quality, e.lead_time_ms, p.risk_band
    from ai_evidence e
    left join ml_predictions p
      on p.tenant_id = e.tenant_id and p.prediction_type='T3' and e.correlation_id = concat('t3:pred:', p.id)
    where e.tenant_id = ${tenantId} and e.quality='VALID'
  `) as unknown as { rows: Record<string, unknown>[] }).rows;

  const classes: ErrorClass[] = rows.map((r) => classifyError({
    predicted: String(r.risk_band).toUpperCase() === "HIGH" ? "POSITIVE" : "NEGATIVE",
    observed: r.outcome_fact == null ? null : (String(r.outcome_fact) as "NO_SHOW" | "ATTENDED"),
    evidenceQuality: String(r.quality),
    temporalOk: r.lead_time_ms == null || Number(r.lead_time_ms) >= 0,
  }));
  const errorSummary = summarizeErrors(classes);

  const hyps = generateHypotheses({
    tenantId, modelVersion: "t3-serve-v2", segmentDefinition: "all",
    summary: errorSummary, sourceErrorIds: [], now, temporalValid: true, leakageSuspected: false,
  });

  const valid = Number(h.valid ?? 0), positive = Number(h.valid_positive ?? 0), immature = Number(h.immature ?? 0);
  const stInput = {
    immatureCount: immature, validCount: valid, positiveCount: positive,
    minMatured: MIN_MATURED, minPositive: MIN_POSITIVE,
    errorsAnalyzed: errorSummary.status === "ANALYZED" ? errorSummary.metrics.n : 0,
    hypothesesProposed: hyps.length,
  };
  const state = classifyLearningState(stInput);

  console.log(JSON.stringify({
    phase: "1.40", tenant_id: tenantId,
    evidence: { total: Number(h.total ?? 0), immature, valid, unknown: Number(h.unknown ?? 0), invalid: Number(h.invalid ?? 0) },
    errors: {
      total: errorSummary.total, false_positive: errorSummary.false_positive, false_negative: errorSummary.false_negative,
      true_positive: errorSummary.true_positive, true_negative: errorSummary.true_negative,
      unknown_outcome: errorSummary.unknown_outcome, temporal_invalid: errorSummary.temporal_invalid,
      data_quality_error: errorSummary.data_quality_error,
      metrics: errorSummary.metrics, status: errorSummary.status,
    },
    hypotheses: { total: hyps.length, proposed: hyps.length, tested: 0, supported: 0 },
    evaluation_gate: { persistent_valid: valid, positive, MIN_MATURED, MIN_POSITIVE,
      status: valid >= MIN_MATURED && positive >= MIN_POSITIVE ? "EVALUATION_READY" : "INSUFFICIENT_EVIDENCE" },
    learning_state: { state, rationale: learningStateRationale(state, stInput) },
    scientific_boundary: "association ≠ causality; persistent evidence ≠ validated; no ROI/business-impact; T3 shadow-only.",
  }, null, 2));
  process.exit(0);
}

main().catch((e) => { console.error("ERROR", (e as Error).message); process.exit(1); });
