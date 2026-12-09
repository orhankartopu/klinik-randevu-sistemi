/**
 * Phase 1.41 — STATISTICAL VALIDATION HEALTH (SALT-OKUMA).
 *
 * Candidate validation altyapısının durumunu + config eşiklerini raporlar. YALNIZ SELECT.
 * Bu faz MODEL ÜRETMEZ → gerçek candidate = 0 (sahte candidate ÜRETİLMEZ). Tenant fail-closed. PII YOK.
 *   TENANT_ID=1 DATABASE_URL=... npx tsx --tsconfig tests/tsconfig.itest.json scripts/ml/statistical-validation-health.ts
 */
import { sql } from "drizzle-orm";
import { db } from "../../src/lib/db";
import {
  MIN_N, MIN_POSITIVE, MIN_PR_AUC_ABSOLUTE_DELTA, CALIBRATION_TOLERANCE,
  SEGMENT_MIN_N, SEGMENT_MIN_POSITIVE, SEGMENT_MAX_REGRESSION, DEFAULT_BOOTSTRAP_ITERATIONS, STAT_VALIDATION_VERSION,
} from "../../src/lib/ai/statistical-validation";
import { classifyLearningState, learningStateRationale } from "../../src/lib/ai/learning-state";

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
    select count(*)::int total, count(*) filter (where quality='IMMATURE')::int immature,
      count(*) filter (where quality='VALID')::int valid,
      count(*) filter (where quality='VALID' and outcome_status='POSITIVE')::int valid_positive
    from ai_evidence where tenant_id = ${tenantId}
  `) as unknown as { rows: Record<string, number>[] }).rows[0];

  const valid = Number(h.valid ?? 0), positive = Number(h.valid_positive ?? 0), immature = Number(h.immature ?? 0);
  const st = { immatureCount: immature, validCount: valid, positiveCount: positive, minMatured: MIN_N, minPositive: MIN_POSITIVE };
  const state = classifyLearningState(st);

  console.log(JSON.stringify({
    phase: "1.41", tenant_id: tenantId, stat_validation_version: STAT_VALIDATION_VERSION,
    config: {
      MIN_N, MIN_POSITIVE, MIN_PR_AUC_ABSOLUTE_DELTA, CALIBRATION_TOLERANCE,
      SEGMENT_MIN_N, SEGMENT_MIN_POSITIVE, SEGMENT_MAX_REGRESSION, DEFAULT_BOOTSTRAP_ITERATIONS,
    },
    evidence: { total: Number(h.total ?? 0), immature, valid },
    candidate_validations: {
      total: 0, promising: 0, blocked: 0, insufficient: 0,
      statistical_support: 0, practical_effect: 0, calibration_regression: 0, segment_regression: 0,
      note: "Bu faz MODEL ÜRETMEDİ → gerçek candidate yok (sahte candidate üretilmez). validateCandidate altyapısı hazır+test-edilmiş.",
    },
    forward_validation_required: true,
    learning_state: { state, rationale: learningStateRationale(state, st) },
    scientific_boundary: "CANDIDATE_PROMISING ≠ VALIDATED ≠ CAUSAL ≠ BUSINESS_ROI ≠ PRODUCTION_SAFE. statistical ≠ practical significance.",
  }, null, 2));
  process.exit(0);
}

main().catch((e) => { console.error("ERROR", (e as Error).message); process.exit(1); });
