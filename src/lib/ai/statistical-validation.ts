/**
 * Phase 1.41 — STATISTICAL VALIDATION & CANDIDATE GATE (pure, deterministic).
 *
 * BASELINE vs CANDIDATE'ı AYNI holdout gözlemleri üzerinde (paired) istatistiksel olarak
 * doğrular. PURE TS: db/drizzle/next/AI/action IMPORT ETMEZ. Reproducible randomness (seed).
 * MODEL ÜRETMEZ, production'a dokunmaz.
 *
 * KESİN sınırlar (doküman): CANDIDATE_PROMISING ≠ VALIDATED ≠ CAUSAL ≠ BUSINESS ROI ≠ PRODUCTION.
 * statistical significance ≠ practical significance. random split PRIMARY validation OLAMAZ.
 * Eşikler VERİYE göre ayarlanmaz (post-hoc data mining YASAK).
 */
import { MIN_MATURED as MIN_N, MIN_POSITIVE } from "./evaluation";

export const STAT_VALIDATION_VERSION = "1.0.0";
export { MIN_N, MIN_POSITIVE };
/** Ön-kayıtlı, konservatif practical-effect eşiği (veriden SONRA değiştirilmez). */
export const MIN_PR_AUC_ABSOLUTE_DELTA = 0.02;
export const CALIBRATION_TOLERANCE = 0.0; // candidateGap <= baselineGap (kötüleşme yok)
export const SEGMENT_MIN_N = 30;
export const SEGMENT_MIN_POSITIVE = 5;
export const SEGMENT_MAX_REGRESSION = 0.10; // segment PR-AUC düşüşü bu kadar/fazlaysa blokla
export const DEFAULT_BOOTSTRAP_ITERATIONS = 2000;
export const DEFAULT_SEED = 12345;

export type PairedObservation = {
  entityId: number;
  label: 0 | 1;          // 1 = pozitif (T3: NO_SHOW)
  baselineProb: number;  // [0,1]
  candidateProb: number; // [0,1]
  segment?: string;
};

export type HoldoutMeta = {
  temporalHoldout: boolean;
  untouchedHoldout: boolean;
  outcomeVersion: string;
  trainEnd?: string; validationStart?: string; validationEnd?: string;
  holdoutStart?: string; holdoutEnd?: string;
  eligibilityRule?: string;
  selectionHoldoutSeparate?: boolean; // §34: candidate seçimi holdout'u görmemeli
};

export type ComparisonVerdict =
  | "INSUFFICIENT_EVIDENCE"
  | "REQUIRES_TEMPORAL_HOLDOUT"
  | "COMPARISON_NOT_PAIRED"
  | "NO_PRACTICAL_IMPROVEMENT"
  | "STATISTICAL_SUPPORT_INSUFFICIENT"
  | "UNCERTAINTY_UNAVAILABLE"
  | "CALIBRATION_REGRESSION"
  | "SEGMENT_REGRESSION_BLOCKED"
  | "SEGMENT_REGRESSION_REVIEW"
  | "VALIDATION_BLOCKED"
  | "NO_IMPROVEMENT"
  | "CANDIDATE_PROMISING";

// --------------------------------------------------------------------------- //
//  METRIKLER (pure)                                                            //
// --------------------------------------------------------------------------- //
function finiteProb(x: number): boolean { return Number.isFinite(x) && x >= 0 && x <= 1; }

/** Average Precision (PR-AUC). Pozitif yoksa null. Deterministik (skor desc). */
export function prAuc(pairs: { label: number; score: number }[]): number | null {
  const n = pairs.length;
  const P = pairs.reduce((s, p) => s + (p.label === 1 ? 1 : 0), 0);
  if (n === 0 || P === 0) return null;
  const sorted = [...pairs].sort((a, b) => b.score - a.score || a.label - b.label);
  let tp = 0, fp = 0, ap = 0, prevRecall = 0;
  for (const p of sorted) {
    if (p.label === 1) tp++; else fp++;
    const recall = tp / P;
    const precision = tp / (tp + fp);
    ap += (recall - prevRecall) * precision;
    prevRecall = recall;
  }
  return +ap.toFixed(6);
}

/** ROC-AUC (Mann-Whitney, ortalama rank). Tek sınıf → null. */
export function rocAuc(pairs: { label: number; score: number }[]): number | null {
  const pos = pairs.filter((p) => p.label === 1).length;
  const neg = pairs.length - pos;
  if (pos === 0 || neg === 0) return null;
  const sorted = [...pairs].map((p) => ({ ...p })).sort((a, b) => a.score - b.score);
  let i = 0, rankSumPos = 0;
  while (i < sorted.length) {
    let j = i;
    while (j < sorted.length && sorted[j].score === sorted[i].score) j++;
    const avgRank = (i + 1 + j) / 2; // 1-indexed ortalama rank
    for (let k = i; k < j; k++) if (sorted[k].label === 1) rankSumPos += avgRank;
    i = j;
  }
  return +(((rankSumPos - (pos * (pos + 1)) / 2) / (pos * neg))).toFixed(6);
}

// --------------------------------------------------------------------------- //
//  REPRODUCIBLE BOOTSTRAP                                                      //
// --------------------------------------------------------------------------- //
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type DeltaCi = {
  method: "paired_bootstrap" | "UNCERTAINTY_UNAVAILABLE";
  deltaPoint: number | null;
  ciLow: number | null; ciHigh: number | null;
  iterations: number; seed: number; validSamples: number;
};

/** delta = candidate PR-AUC − baseline PR-AUC; paired bootstrap %95 CI. Güvenilmezse UNAVAILABLE. */
export function bootstrapPairedDelta(obs: PairedObservation[], opts?: { seed?: number; iterations?: number }): DeltaCi {
  const seed = opts?.seed ?? DEFAULT_SEED;
  const iterations = opts?.iterations ?? DEFAULT_BOOTSTRAP_ITERATIONS;
  const basePairsB = obs.map((o) => ({ label: o.label, score: o.baselineProb }));
  const basePairsC = obs.map((o) => ({ label: o.label, score: o.candidateProb }));
  const b0 = prAuc(basePairsB), c0 = prAuc(basePairsC);
  const point = b0 == null || c0 == null ? null : +(c0 - b0).toFixed(6);
  const n = obs.length;
  if (n < 2 || point == null) return { method: "UNCERTAINTY_UNAVAILABLE", deltaPoint: point, ciLow: null, ciHigh: null, iterations, seed, validSamples: 0 };
  const rng = mulberry32(seed);
  const deltas: number[] = [];
  for (let it = 0; it < iterations; it++) {
    const bl: { label: number; score: number }[] = [];
    const cd: { label: number; score: number }[] = [];
    for (let k = 0; k < n; k++) {
      const idx = Math.floor(rng() * n);
      const o = obs[idx];
      bl.push({ label: o.label, score: o.baselineProb });
      cd.push({ label: o.label, score: o.candidateProb });
    }
    const pb = prAuc(bl), pc = prAuc(cd);
    if (pb == null || pc == null) continue;
    deltas.push(pc - pb);
  }
  if (deltas.length < Math.max(100, iterations * 0.5)) {
    return { method: "UNCERTAINTY_UNAVAILABLE", deltaPoint: point, ciLow: null, ciHigh: null, iterations, seed, validSamples: deltas.length };
  }
  deltas.sort((a, b) => a - b);
  const pct = (q: number) => deltas[Math.min(deltas.length - 1, Math.max(0, Math.floor(q * (deltas.length - 1))))];
  return { method: "paired_bootstrap", deltaPoint: point, ciLow: +pct(0.025).toFixed(6), ciHigh: +pct(0.975).toFixed(6), iterations, seed, validSamples: deltas.length };
}

// --------------------------------------------------------------------------- //
//  GATE PARÇALARI                                                             //
// --------------------------------------------------------------------------- //
export function practicalEffectGate(delta: number | null, minEffect = MIN_PR_AUC_ABSOLUTE_DELTA): boolean {
  return delta != null && delta >= minEffect;
}
export function statisticalSupport(ci: DeltaCi): boolean {
  return ci.method === "paired_bootstrap" && ci.ciLow != null && ci.ciLow > 0;
}
export function calibrationRegression(baselineGap: number | null, candidateGap: number | null, tol = CALIBRATION_TOLERANCE): boolean {
  if (baselineGap == null || candidateGap == null) return false; // bilinmiyorsa regresyon iddiası yok
  return candidateGap > baselineGap + tol; // true → regresyon var
}

export type SegmentResult = { segment: string; n: number; positive: number; baselinePrAuc: number | null; candidatePrAuc: number | null; delta: number | null; adequacy: "INSUFFICIENT_SAMPLE" | "DESCRIPTIVE_ONLY" | "ADEQUATE" };
export type SegmentRegression = { status: "OK" | "SEGMENT_REGRESSION_BLOCKED" | "SEGMENT_REGRESSION_REVIEW"; segments: SegmentResult[]; worst: SegmentResult | null };

/** Segment bazlı candidate regresyonu. prioritySegments verilmezse ciddi regresyon → REVIEW (blok değil). */
export function segmentRegression(obs: PairedObservation[], opts?: { prioritySegments?: string[] }): SegmentRegression {
  const bySeg = new Map<string, PairedObservation[]>();
  for (const o of obs) { if (!o.segment) continue; (bySeg.get(o.segment) ?? bySeg.set(o.segment, []).get(o.segment)!).push(o); }
  const segments: SegmentResult[] = [];
  for (const [seg, list] of bySeg) {
    const n = list.length, positive = list.reduce((s, o) => s + o.label, 0);
    const adequacy = n < SEGMENT_MIN_N ? "INSUFFICIENT_SAMPLE" : n < 100 ? "DESCRIPTIVE_ONLY" : "ADEQUATE";
    const bp = prAuc(list.map((o) => ({ label: o.label, score: o.baselineProb })));
    const cp = prAuc(list.map((o) => ({ label: o.label, score: o.candidateProb })));
    const delta = bp == null || cp == null ? null : +(cp - bp).toFixed(6);
    segments.push({ segment: seg, n, positive, baselinePrAuc: bp, candidatePrAuc: cp, delta, adequacy });
  }
  // Yeterli örneklemli segmentlerde ciddi düşüş
  const eligible = segments.filter((s) => s.n >= SEGMENT_MIN_N && s.positive >= SEGMENT_MIN_POSITIVE && s.delta != null);
  const regressed = eligible.filter((s) => (s.delta as number) <= -SEGMENT_MAX_REGRESSION);
  const worst = eligible.slice().sort((a, b) => (a.delta as number) - (b.delta as number))[0] ?? null;
  if (regressed.length === 0) return { status: "OK", segments, worst };
  const pri = opts?.prioritySegments;
  const priHit = pri && regressed.some((s) => pri.includes(s.segment));
  // priority tanımlıysa ve isabet → BLOCKED; değilse (business priority uydurma YOK) → REVIEW
  return { status: priHit ? "SEGMENT_REGRESSION_BLOCKED" : (pri ? "SEGMENT_REGRESSION_BLOCKED" : "SEGMENT_REGRESSION_REVIEW"), segments, worst };
}

// --------------------------------------------------------------------------- //
//  OBSERVATION SET IDENTITY (PII yok, canonical entity IDs)                    //
// --------------------------------------------------------------------------- //
export function observationSetHash(entityIds: number[], outcomeVersion: string, window: string): string {
  const key = [...entityIds].sort((a, b) => a - b).join(",") + "|" + outcomeVersion + "|" + window;
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return "obs:" + (h >>> 0).toString(16);
}

// --------------------------------------------------------------------------- //
//  AUTHORITATIVE CANDIDATE GATE                                               //
// --------------------------------------------------------------------------- //
export type CandidateProvenance = {
  baselineVersion: string; candidateVersion: string; analysisVersion: string;
  n: number; positive: number;
  prAucBaseline: number | null; prAucCandidate: number | null; prAucDelta: number | null;
  uncertainty: DeltaCi;
  minEffect: number;
  calibration: { baselineGap: number | null; candidateGap: number | null; regression: boolean };
  segment: SegmentRegression;
  holdout: HoldoutMeta;
  observationSetHash: string;
  limitations: string[];
};
export type CandidateResult = { verdict: ComparisonVerdict; reasons: string[]; provenance: CandidateProvenance };

/**
 * Tam, sıralı gate. İlk başarısız koşul verdict'i belirler. CANDIDATE_PROMISING yalnız TÜM
 * koşullar geçerse (paired + temporal/untouched holdout + minN/minPos + practical effect +
 * statistical support + calibration OK + segment regresyon yok). "production-ready" DEĞİLDİR.
 */
export function validateCandidate(input: {
  tenantId: number;
  baselineVersion: string; candidateVersion: string; analysisVersion: string;
  holdout: HoldoutMeta;
  observations: PairedObservation[];
  outcomeWindow: string;
  baselineObsHash?: string; candidateObsHash?: string;
  calibration: { baselineGap: number | null; candidateGap: number | null };
  prioritySegments?: string[];
  seed?: number; iterations?: number; minEffect?: number;
}): CandidateResult {
  const minEffect = input.minEffect ?? MIN_PR_AUC_ABSOLUTE_DELTA;
  const obs = input.observations;
  const entityIds = obs.map((o) => o.entityId);
  const hash = observationSetHash(entityIds, input.holdout.outcomeVersion, input.outcomeWindow);
  const positive = obs.reduce((s, o) => s + (o.label === 1 ? 1 : 0), 0);
  const uncertainty0: DeltaCi = { method: "UNCERTAINTY_UNAVAILABLE", deltaPoint: null, ciLow: null, ciHigh: null, iterations: input.iterations ?? DEFAULT_BOOTSTRAP_ITERATIONS, seed: input.seed ?? DEFAULT_SEED, validSamples: 0 };
  const prov = (over: Partial<CandidateProvenance> = {}): CandidateProvenance => ({
    baselineVersion: input.baselineVersion, candidateVersion: input.candidateVersion, analysisVersion: input.analysisVersion,
    n: obs.length, positive, prAucBaseline: null, prAucCandidate: null, prAucDelta: null,
    uncertainty: uncertainty0, minEffect,
    calibration: { baselineGap: input.calibration.baselineGap, candidateGap: input.calibration.candidateGap, regression: false },
    segment: { status: "OK", segments: [], worst: null },
    holdout: input.holdout, observationSetHash: hash,
    limitations: ["association_not_causal", "candidate_promising_is_not_validated", "not_production_ready", "forward_validation_required"],
    ...over,
  });
  const done = (verdict: ComparisonVerdict, reasons: string[], over?: Partial<CandidateProvenance>): CandidateResult => ({ verdict, reasons, provenance: prov(over) });

  // 0) Tenant fail-closed
  if (!Number.isInteger(input.tenantId) || input.tenantId <= 0) return done("VALIDATION_BLOCKED", ["tenantId geçersiz (fail-closed; fallback yok)"]);
  // 1) Girdi geçerliliği (sayısal robustness)
  if (obs.length === 0) return done("INSUFFICIENT_EVIDENCE", ["gözlem yok"]);
  for (const o of obs) if (!finiteProb(o.baselineProb) || !finiteProb(o.candidateProb) || (o.label !== 0 && o.label !== 1)) return done("VALIDATION_BLOCKED", ["geçersiz sayısal gözlem (NaN/Inf/aralık dışı/label)"]);
  // 2) Temporal + untouched holdout
  if (!input.holdout.temporalHoldout || !input.holdout.untouchedHoldout) return done("REQUIRES_TEMPORAL_HOLDOUT", ["temporal+untouched holdout zorunlu (random split reddedilir)"]);
  // 3) Multiple-comparison / holdout leakage (§34)
  if (input.holdout.selectionHoldoutSeparate === false) return done("VALIDATION_BLOCKED", ["candidate seçimi final holdout'u gördü (holdout leakage)"]);
  // 4) Paired: aynı gözlem seti
  if (input.baselineObsHash != null && input.candidateObsHash != null && input.baselineObsHash !== input.candidateObsHash) return done("COMPARISON_NOT_PAIRED", ["baseline/candidate farklı gözlem seti"]);
  // 5) Minimum eligibility
  if (obs.length < MIN_N || positive < MIN_POSITIVE) return done("INSUFFICIENT_EVIDENCE", [`n=${obs.length}/${MIN_N}, pos=${positive}/${MIN_POSITIVE}`]);
  // 6) PR-AUC + uncertainty
  const uncertainty = bootstrapPairedDelta(obs, { seed: input.seed, iterations: input.iterations });
  const bPr = prAuc(obs.map((o) => ({ label: o.label, score: o.baselineProb })));
  const cPr = prAuc(obs.map((o) => ({ label: o.label, score: o.candidateProb })));
  const delta = uncertainty.deltaPoint;
  const calibReg = calibrationRegression(input.calibration.baselineGap, input.calibration.candidateGap);
  const seg = segmentRegression(obs, { prioritySegments: input.prioritySegments });
  const withAll = (over: Partial<CandidateProvenance> = {}) => prov({ prAucBaseline: bPr, prAucCandidate: cPr, prAucDelta: delta, uncertainty, calibration: { baselineGap: input.calibration.baselineGap, candidateGap: input.calibration.candidateGap, regression: calibReg }, segment: seg, ...over });
  const res = (verdict: ComparisonVerdict, reasons: string[]): CandidateResult => ({ verdict, reasons, provenance: withAll() });

  if (uncertainty.method === "UNCERTAINTY_UNAVAILABLE") return res("UNCERTAINTY_UNAVAILABLE", ["paired bootstrap güvenilir değil (yetersiz/tek-sınıf resample)"]);
  // 7) Practical effect (statistical ≠ practical)
  if (!practicalEffectGate(delta, minEffect)) return res("NO_PRACTICAL_IMPROVEMENT", [`PR-AUC delta=${delta} < min effect=${minEffect}`]);
  // 8) Statistical support (CI > 0)
  if (!statisticalSupport(uncertainty)) return res("STATISTICAL_SUPPORT_INSUFFICIENT", [`CI [${uncertainty.ciLow}, ${uncertainty.ciHigh}] 0'ı içeriyor/altında`]);
  // 9) Calibration
  if (calibReg) return res("CALIBRATION_REGRESSION", [`calibration kötüleşti (${input.calibration.candidateGap} > ${input.calibration.baselineGap})`]);
  // 10) Segment regression
  if (seg.status === "SEGMENT_REGRESSION_BLOCKED") return res("SEGMENT_REGRESSION_BLOCKED", [`kritik segment regresyonu (worst delta=${seg.worst?.delta})`]);
  if (seg.status === "SEGMENT_REGRESSION_REVIEW") return res("SEGMENT_REGRESSION_REVIEW", [`segment regresyonu var ama priority tanımsız → inceleme (worst delta=${seg.worst?.delta})`]);
  // 11) Hepsi geçti
  return res("CANDIDATE_PROMISING", ["paired + temporal/untouched holdout + minN/minPos + practical effect + CI>0 + calibration OK + segment OK (forward validation YİNE gerekli)"]);
}
