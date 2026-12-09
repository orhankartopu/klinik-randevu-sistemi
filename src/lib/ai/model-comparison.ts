/**
 * Phase 1.40/1.41 — MODEL COMPARISON CONTRACT (pure; henüz MODEL ÜRETİLMEZ).
 *
 * `compareModels` yalnız HIZLI AGREGAT ön-kontroldür ve ARTIK CANDIDATE_PROMISING VEREMEZ:
 * agregat PR-AUC iyileşmesi tek başına yetersizdir (istatistiksel belirsizlik + paired-olmama +
 * segment regresyonu). Yetkili karar → statistical-validation.ts `validateCandidate` (paired
 * bootstrap CI + minimum effect + calibration + segment regression + temporal/untouched holdout).
 */
import { validateCandidate } from "./statistical-validation";
export { validateCandidate } from "./statistical-validation";
export type { CandidateResult, CandidateProvenance, PairedObservation, HoldoutMeta, DeltaCi, SegmentRegression } from "./statistical-validation";

export const MODEL_COMPARISON_VERSION = "1.1.0";

export type ModelMetrics = {
  rocAuc: number | null; prAuc: number | null; brier: number | null;
  topKLift: number | null; calibrationGap: number | null;
  n: number; positive: number;
};

export type ModelEvaluation = {
  modelVersion: string;
  temporalHoldout: boolean;
  untouchedHoldout: boolean;
  metrics: ModelMetrics;
  segmentMetrics?: Record<string, ModelMetrics>;
};

export type ComparisonVerdict =
  | "INSUFFICIENT_EVIDENCE"
  | "REQUIRES_TEMPORAL_HOLDOUT"
  | "NO_IMPROVEMENT"
  | "AGGREGATE_IMPROVEMENT_UNVERIFIED"; // agregat iyileşme VAR ama yetkili gate (validateCandidate) gerekli

/**
 * HIZLI AGREGAT ön-kontrol. En iyi çıktı AGGREGATE_IMPROVEMENT_UNVERIFIED'dır — bu "promising"
 * DEĞİLDİR; yalnızca paired istatistiksel gate'e (validateCandidate) GÖTÜRÜLMESİ gerektiğini söyler.
 */
export function compareModels(baseline: ModelEvaluation, candidate: ModelEvaluation, minN = 100, minPositive = 20): { verdict: ComparisonVerdict; reasons: string[] } {
  if (!candidate.temporalHoldout || !candidate.untouchedHoldout) {
    return { verdict: "REQUIRES_TEMPORAL_HOLDOUT", reasons: ["temporal+untouched holdout zorunlu (random split reddedilir)"] };
  }
  if (candidate.metrics.n < minN || candidate.metrics.positive < minPositive) {
    return { verdict: "INSUFFICIENT_EVIDENCE", reasons: [`n=${candidate.metrics.n}/${minN}, pos=${candidate.metrics.positive}/${minPositive}`] };
  }
  const bPr = baseline.metrics.prAuc, cPr = candidate.metrics.prAuc;
  if (bPr == null || cPr == null) return { verdict: "INSUFFICIENT_EVIDENCE", reasons: ["PR-AUC hesaplanamadı"] };
  if (cPr > bPr) return { verdict: "AGGREGATE_IMPROVEMENT_UNVERIFIED", reasons: ["agregat PR-AUC iyileşti — yetkili karar için validateCandidate (paired) gerekli"] };
  return { verdict: "NO_IMPROVEMENT", reasons: ["agregat PR-AUC iyileşmedi"] };
}

/** Kolaylık: model-comparison.ts'ten yetkili gate'e köprü. */
export const authoritativeGate = validateCandidate;
