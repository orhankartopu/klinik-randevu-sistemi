/**
 * Phase 1.40 — LEARNING HYPOTHESIS ENGINE (pure, deterministic).
 *
 * Error Intelligence çıktısından TEST EDİLEBİLİR öğrenme hipotezleri üretir. PURE TS (yan etki yok).
 * "Kesin işe yarar" / "conversion artırır" / causal DİL YASAK. Yalnız: "gözlenen association;
 * kontrollü test ile doğrulanabilir." Hepsi başlangıçta PROPOSED; otomatik SUPPORTED YOK.
 * Yetersiz örneklem / temporal-invalid / leakage şüphesi → hipotez ÜRETİLMEZ.
 */
import type { ErrorSummary, SegmentStrength } from "./error-intelligence";
import { MIN_SEGMENT_N } from "./error-intelligence";

export const HYPOTHESIS_ANALYSIS_VERSION = "1.0.0";

export type HypothesisStatus = "PROPOSED" | "UNDER_REVIEW" | "REJECTED" | "TESTED" | "SUPPORTED" | "NOT_SUPPORTED";
export type EvidenceStrength = "INSUFFICIENT" | "DESCRIPTIVE" | "WEAK" | "ROBUST";

export type LearningHypothesis = {
  hypothesisId: string;
  tenantId: number;
  modelVersion: string;
  segmentDefinition: string;
  observation: string;
  hypothesis: string;       // association dili; causal DEĞİL
  proposedTest: string;
  expectedDirection: string;
  evidenceStrength: EvidenceStrength;
  sampleSize: number;
  confidence: number | null;
  status: HypothesisStatus; // her zaman PROPOSED (bu faz)
  analysisVersion: string;
  sourceErrorIds: string[];
  limitations: string[];
  createdAt: string;
};

function strengthOf(seg: SegmentStrength | undefined, n: number): EvidenceStrength {
  if (n < MIN_SEGMENT_N) return "INSUFFICIENT";
  if (seg === "ROBUST_SIGNAL") return "ROBUST";
  if (seg === "WEAK_SIGNAL") return "WEAK";
  return "DESCRIPTIVE";
}

function hid(tenantId: number, modelVersion: string, segment: string, kind: string): string {
  return `hyp:${tenantId}:${modelVersion}:${segment}:${kind}:${HYPOTHESIS_ANALYSIS_VERSION}`;
}

/**
 * Bir segment için hipotez üret. Yetersiz örneklem → BOŞ liste (hipotez yok).
 * @param leakageSuspected true → hipotez üretilmez (learning evidence sayılmaz).
 */
export function generateHypotheses(input: {
  tenantId: number;
  modelVersion: string;
  segmentDefinition: string;
  summary: ErrorSummary;
  segmentStrength?: SegmentStrength;
  sourceErrorIds: string[];
  now: string;
  leakageSuspected?: boolean;
  temporalValid?: boolean;
}): LearningHypothesis[] {
  const { summary } = input;
  const n = summary.metrics.n;
  // Guard: yetersiz örneklem / temporal-invalid / leakage → hipotez YOK
  if (n < MIN_SEGMENT_N) return [];
  if (input.temporalValid === false) return [];
  if (input.leakageSuspected) return [];

  const out: LearningHypothesis[] = [];
  const strength = strengthOf(input.segmentStrength, n);
  const base = (kind: string, observation: string, hypothesis: string, proposedTest: string, direction: string): LearningHypothesis => ({
    hypothesisId: hid(input.tenantId, input.modelVersion, input.segmentDefinition, kind),
    tenantId: input.tenantId, modelVersion: input.modelVersion, segmentDefinition: input.segmentDefinition,
    observation, hypothesis, proposedTest, expectedDirection: direction,
    evidenceStrength: strength, sampleSize: n, confidence: null,
    status: "PROPOSED", analysisVersion: HYPOTHESIS_ANALYSIS_VERSION,
    sourceErrorIds: input.sourceErrorIds, createdAt: input.now,
    limitations: ["association_not_causal", "not_business_impact", "requires_controlled_test",
      strength === "DESCRIPTIVE" || strength === "WEAK" ? "small_or_weak_sample" : "adequate_sample"],
  });

  // FALSE_NEGATIVE yoğunluğu (recall düşük): model bu segmentte no-show'u kaçırıyor OLABİLİR.
  if (summary.false_negative > 0 && summary.metrics.recall != null && summary.metrics.recall < 0.5) {
    out.push(base("high_fn",
      `segment '${input.segmentDefinition}': FN=${summary.false_negative}, recall=${summary.metrics.recall} (n=${n}).`,
      `Modelin bu segmentte no-show'u yeterince ayırt edemediğine dair GÖZLENEN association mevcut (nedensellik DEĞİL).`,
      "Yeni feature ailesi / segment-özel kalibrasyon kontrollü, temporal-holdout değerlendirmede test edilmeli.",
      "recall artışı (doğrulanmadı)"));
  }
  // FALSE_POSITIVE yoğunluğu (precision düşük): fazla-alarm.
  if (summary.false_positive > 0 && summary.metrics.precision != null && summary.metrics.precision < 0.5) {
    out.push(base("high_fp",
      `segment '${input.segmentDefinition}': FP=${summary.false_positive}, precision=${summary.metrics.precision} (n=${n}).`,
      `Bu segmentte fazla-pozitif (over-alarm) association GÖZLENDİ; nedensel/iş etkisi iddiası YOK.`,
      "Eşik/kalibrasyon ayarı kontrollü değerlendirmede test edilmeli (production'a dokunmadan).",
      "precision artışı (doğrulanmadı)"));
  }
  return out;
}
