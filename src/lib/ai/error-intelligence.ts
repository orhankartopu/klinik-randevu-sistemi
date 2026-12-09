/**
 * Phase 1.40 — ERROR INTELLIGENCE (pure, deterministic).
 *
 * Matured VALID evidence'tan sistematik hata sınıfları + segment sinyal gücü + etki metrikleri üretir.
 * PURE TS: db/drizzle/next/AI/action IMPORT ETMEZ (yan etki yok, unit-test). Persistence YOK (bu faz).
 *
 * KESİN bilimsel sınırlar:
 *  - UNKNOWN ≠ FALSE_NEGATIVE · IMMATURE ≠ NEGATIVE · MISSING ≠ FAILURE · TEMPORAL_INVALID ≠ hata.
 *  - association ≠ causality. Küçük örneklem ≠ sinyal. Threshold gevşetme YOK.
 *  - Metrikler yalnız yeterli örneklemde "sinyal" sayılır; aksi DESCRIPTIVE_ONLY/INSUFFICIENT_SAMPLE.
 *  - T3 pozitif etiketi = NO_SHOW (attendance "kötü" demek değil; model konvansiyonu).
 */

export const ERROR_INTELLIGENCE_VERSION = "1.0.0";

/** Segment yorumlanabilirliği için ön-kayıtlı eşikler (sonuç güzelleşsin diye DÜŞÜRÜLMEZ). */
export const MIN_SEGMENT_N = 30;      // altı → INSUFFICIENT_SAMPLE
export const LOW_CONF_SEGMENT_N = 100; // altı → DESCRIPTIVE_ONLY / LOW_CONFIDENCE

export type PredictedClass = "POSITIVE" | "NEGATIVE";
export type ObservedFact = "NO_SHOW" | "ATTENDED" | null;

export type ErrorType =
  | "TRUE_POSITIVE" | "TRUE_NEGATIVE" | "FALSE_POSITIVE" | "FALSE_NEGATIVE"
  | "UNKNOWN_OUTCOME" | "IMMATURE" | "TEMPORAL_INVALID" | "DATA_QUALITY_ERROR";

export type ErrorClass = {
  type: ErrorType;
  isError: boolean;      // yalnız FP/FN
  isCorrect: boolean;    // yalnız TP/TN
  countsInMetrics: boolean; // yalnız matured+temporal-valid+known outcome
  reason?: string;
};

/**
 * Deterministik hata sınıflandırması. predicted = modelin ön-tanımlı bandından (HIGH→POSITIVE)
 * türetilmiş sınıf. observed = gerçekleşmiş fact. Matured/temporal/known olmayan → hata SAYILMAZ.
 */
export function classifyError(input: {
  predicted: PredictedClass;
  observed: ObservedFact;
  evidenceQuality: string; // VALID | IMMATURE | UNKNOWN | INVALID
  temporalOk: boolean;
}): ErrorClass {
  const none = { isError: false, isCorrect: false, countsInMetrics: false } as const;
  if (input.evidenceQuality === "INVALID") return { type: "DATA_QUALITY_ERROR", ...none, reason: "invalid_evidence" };
  if (input.evidenceQuality === "IMMATURE") return { type: "IMMATURE", ...none, reason: "not_matured" };
  if (!input.temporalOk) return { type: "TEMPORAL_INVALID", ...none, reason: "temporal_invalid_not_error" };
  if (input.evidenceQuality === "UNKNOWN" || input.observed == null) return { type: "UNKNOWN_OUTCOME", ...none, reason: "unknown_not_false_negative" };
  // Yalnız matured (VALID) + known + temporal-ok → gerçek TP/TN/FP/FN
  const pos = input.observed === "NO_SHOW";
  if (input.predicted === "POSITIVE" && pos) return { type: "TRUE_POSITIVE", isError: false, isCorrect: true, countsInMetrics: true };
  if (input.predicted === "POSITIVE" && !pos) return { type: "FALSE_POSITIVE", isError: true, isCorrect: false, countsInMetrics: true };
  if (input.predicted === "NEGATIVE" && pos) return { type: "FALSE_NEGATIVE", isError: true, isCorrect: false, countsInMetrics: true };
  return { type: "TRUE_NEGATIVE", isError: false, isCorrect: true, countsInMetrics: true };
}

/** Wilson skor aralığı (ikili oran). n=0 → null. */
export function wilsonCi(k: number, n: number, z = 1.96): [number, number] | null {
  if (n <= 0) return null;
  const phat = k / n;
  const d = 1 + (z * z) / n;
  const c = (phat + (z * z) / (2 * n)) / d;
  const h = (z * Math.sqrt((phat * (1 - phat)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, +(c - h).toFixed(4)), Math.min(1, +(c + h).toFixed(4))];
}

export type SegmentStrength = "INSUFFICIENT_SAMPLE" | "DESCRIPTIVE_ONLY" | "WEAK_SIGNAL" | "ROBUST_SIGNAL";

/**
 * Segment sinyal gücü. Küçük örneklem asla "başarılı segment" sayılmaz.
 * ROBUST çok yüksek bar: n>=100 VE oran CI'si baz-orandan tamamen ayrık.
 */
export function segmentStrength(input: { n: number; positive: number; baseRate: number | null }): { strength: SegmentStrength; ci: [number, number] | null; note: string } {
  const { n, positive } = input;
  if (n < MIN_SEGMENT_N) return { strength: "INSUFFICIENT_SAMPLE", ci: null, note: `n=${n} < ${MIN_SEGMENT_N}` };
  const ci = wilsonCi(positive, n);
  if (n < LOW_CONF_SEGMENT_N) return { strength: "DESCRIPTIVE_ONLY", ci, note: `n=${n} < ${LOW_CONF_SEGMENT_N} (yorum betimleyici)` };
  const base = input.baseRate;
  if (base != null && ci && (ci[1] < base || ci[0] > base)) return { strength: "ROBUST_SIGNAL", ci, note: "CI baz-orandan ayrık, n>=100" };
  return { strength: "WEAK_SIGNAL", ci, note: "n>=100 ama CI baz-oranı içeriyor" };
}

export type EffectMetrics = {
  n: number; tp: number; fp: number; tn: number; fn: number;
  precision: number | null; recall: number | null; fpr: number | null; fnr: number | null;
  adequacy: "INSUFFICIENT_SAMPLE" | "DESCRIPTIVE_ONLY" | "ADEQUATE";
};

/** Confusion sayımlarından etki metrikleri + örneklem yeterliliği (sahte kesinlik yok). */
export function effectMetrics(c: { tp: number; fp: number; tn: number; fn: number }): EffectMetrics {
  const n = c.tp + c.fp + c.tn + c.fn;
  const div = (a: number, b: number) => (b > 0 ? +(a / b).toFixed(4) : null);
  const adequacy = n < MIN_SEGMENT_N ? "INSUFFICIENT_SAMPLE" : n < LOW_CONF_SEGMENT_N ? "DESCRIPTIVE_ONLY" : "ADEQUATE";
  return {
    n, tp: c.tp, fp: c.fp, tn: c.tn, fn: c.fn,
    precision: div(c.tp, c.tp + c.fp), recall: div(c.tp, c.tp + c.fn),
    fpr: div(c.fp, c.fp + c.tn), fnr: div(c.fn, c.fn + c.tp),
    adequacy,
  };
}

export type ErrorSummary = {
  total: number; true_positive: number; true_negative: number;
  false_positive: number; false_negative: number;
  unknown_outcome: number; immature: number; temporal_invalid: number; data_quality_error: number;
  metrics: EffectMetrics;
  status: "INSUFFICIENT_EVIDENCE" | "ANALYZED";
};

/** Sınıflandırılmış hata listesini özetler. matured (countsInMetrics) < MIN_SEGMENT_N → INSUFFICIENT. */
export function summarizeErrors(classes: ErrorClass[]): ErrorSummary {
  const cnt = (t: ErrorType) => classes.filter((c) => c.type === t).length;
  const tp = cnt("TRUE_POSITIVE"), tn = cnt("TRUE_NEGATIVE"), fp = cnt("FALSE_POSITIVE"), fn = cnt("FALSE_NEGATIVE");
  const metrics = effectMetrics({ tp, fp, tn, fn });
  return {
    total: classes.length, true_positive: tp, true_negative: tn, false_positive: fp, false_negative: fn,
    unknown_outcome: cnt("UNKNOWN_OUTCOME"), immature: cnt("IMMATURE"),
    temporal_invalid: cnt("TEMPORAL_INVALID"), data_quality_error: cnt("DATA_QUALITY_ERROR"),
    metrics,
    status: metrics.n < MIN_SEGMENT_N ? "INSUFFICIENT_EVIDENCE" : "ANALYZED",
  };
}

/** Deterministik error kimliği (idempotency; gelecekteki persistence için). */
export function makeErrorId(tenantId: number, evidenceId: string, analysisVersion: string, errorType: string): string {
  return `err:${tenantId}:${evidenceId}:${analysisVersion}:${errorType}`;
}
