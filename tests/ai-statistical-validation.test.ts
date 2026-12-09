/**
 * Phase 1.41 — Statistical validation & candidate gate tests (pure, DB'siz).
 *   npx tsx --test tests/ai-statistical-validation.test.ts
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import {
  prAuc, rocAuc, mulberry32, bootstrapPairedDelta, observationSetHash,
  practicalEffectGate, statisticalSupport, calibrationRegression, segmentRegression, validateCandidate,
  MIN_N, MIN_POSITIVE, MIN_PR_AUC_ABSOLUTE_DELTA, type PairedObservation, type DeltaCi, type HoldoutMeta,
} from "../src/lib/ai/statistical-validation";

const HOLD: HoldoutMeta = { temporalHoldout: true, untouchedHoldout: true, outcomeVersion: "v1" };

/** Deterministik paired gözlem. mode: uninformative(0.5) / separable(iyi) / inverted(kötü) / same. */
type Mode = "uninformative" | "separable" | "inverted";
function probFor(mode: Mode, label: 0 | 1): number {
  return mode === "separable" ? (label ? 0.9 : 0.1) : mode === "inverted" ? (label ? 0.1 : 0.9) : 0.5;
}
function obs(n: number, posEvery = 5, opts: { candidate?: Mode | "same"; baseline?: Mode; segment?: string; startId?: number } = {}): PairedObservation[] {
  const arr: PairedObservation[] = [];
  const baseMode: Mode = opts.baseline ?? "uninformative";
  const start = opts.startId ?? 1;
  for (let i = 0; i < n; i++) {
    const label = (i % posEvery === 0 ? 1 : 0) as 0 | 1;
    const baselineProb = probFor(baseMode, label);
    const candidateProb = opts.candidate === "same" ? baselineProb : probFor((opts.candidate ?? "separable") as Mode, label);
    arr.push({ entityId: start + i, label, baselineProb, candidateProb, segment: opts.segment });
  }
  return arr;
}

/* ---------- Metrics ---------- */
test("prAuc: pozitif yoksa null; separable → yüksek", () => {
  assert.equal(prAuc([{ label: 0, score: 0.1 }]), null);
  const o = obs(100);
  assert.ok((prAuc(o.map((x) => ({ label: x.label, score: x.candidateProb }))) ?? 0) > 0.99);
});
test("rocAuc: tek sınıf null; ayrık → 1", () => {
  assert.equal(rocAuc([{ label: 1, score: 0.5 }]), null);
  const o = obs(100);
  assert.equal(rocAuc(o.map((x) => ({ label: x.label, score: x.candidateProb }))), 1);
});

/* ---------- Bootstrap / RNG ---------- */
test("mulberry32 deterministik (aynı seed → aynı dizi)", () => {
  const a = mulberry32(42), b = mulberry32(42);
  assert.equal(a(), b()); assert.equal(a(), b());
});
test("bootstrap: n<2 → UNCERTAINTY_UNAVAILABLE", () => {
  assert.equal(bootstrapPairedDelta(obs(1)).method, "UNCERTAINTY_UNAVAILABLE");
  assert.equal(bootstrapPairedDelta([]).method, "UNCERTAINTY_UNAVAILABLE");
});
test("bootstrap: aynı input+seed → aynı CI (reproducible)", () => {
  const a = bootstrapPairedDelta(obs(150), { seed: 7, iterations: 500 });
  const b = bootstrapPairedDelta(obs(150), { seed: 7, iterations: 500 });
  assert.deepEqual(a, b);
  assert.equal(a.method, "paired_bootstrap");
  assert.ok((a.ciLow ?? -1) > 0); // separable candidate → CI tamamen > 0
});

/* ---------- Observation set hash ---------- */
test("observationSetHash: aynı set → aynı; farklı → farklı; sıra bağımsız", () => {
  assert.equal(observationSetHash([3, 1, 2], "v1", "w"), observationSetHash([1, 2, 3], "v1", "w"));
  assert.notEqual(observationSetHash([1, 2, 3], "v1", "w"), observationSetHash([1, 2, 4], "v1", "w"));
});

/* ---------- Gate parçaları ---------- */
test("practicalEffectGate: eşik altı/üstü", () => {
  assert.equal(practicalEffectGate(0.01), false);
  assert.equal(practicalEffectGate(MIN_PR_AUC_ABSOLUTE_DELTA), true);
  assert.equal(practicalEffectGate(null), false);
});
test("statisticalSupport: CI>0 destekler, 0'ı içeren desteklemez", () => {
  const ci = (lo: number, hi: number): DeltaCi => ({ method: "paired_bootstrap", deltaPoint: (lo + hi) / 2, ciLow: lo, ciHigh: hi, iterations: 100, seed: 1, validSamples: 100 });
  assert.equal(statisticalSupport(ci(0.01, 0.05)), true);
  assert.equal(statisticalSupport(ci(-0.01, 0.05)), false);
  assert.equal(statisticalSupport({ method: "UNCERTAINTY_UNAVAILABLE", deltaPoint: null, ciLow: null, ciHigh: null, iterations: 0, seed: 1, validSamples: 0 }), false);
});
test("calibrationRegression: yön doğru (daha yüksek gap = kötü)", () => {
  assert.equal(calibrationRegression(0.05, 0.03), false); // candidate daha iyi
  assert.equal(calibrationRegression(0.03, 0.05), true);  // candidate kötüleşti
  assert.equal(calibrationRegression(null, 0.05), false); // bilinmiyor → iddia yok
});

/* ---------- Segment regression ---------- */
test("segment: regresyon yok → OK; ciddi → REVIEW; priority → BLOCKED", () => {
  const good = obs(120, 5, { segment: "s_good", candidate: "separable" });
  assert.equal(segmentRegression(good).status, "OK");
  // kötü segment: baseline separable (iyi) + candidate inverted (kötü) → delta çok negatif
  const bad = [...obs(120, 5, { segment: "s_good", candidate: "separable", startId: 1 }),
    ...obs(60, 5, { segment: "s_bad", baseline: "separable", candidate: "inverted", startId: 1000 })];
  assert.equal(segmentRegression(bad).status, "SEGMENT_REGRESSION_REVIEW");
  assert.equal(segmentRegression(bad, { prioritySegments: ["s_bad"] }).status, "SEGMENT_REGRESSION_BLOCKED");
});
test("segment: küçük örneklem regresyon sayılmaz", () => {
  const small = obs(20, 5, { segment: "tiny", candidate: "inverted" });
  assert.equal(segmentRegression(small).status, "OK"); // n<30 → eligible değil
});

/* ---------- validateCandidate — verdict matrisi ---------- */
const V = (over: Partial<Parameters<typeof validateCandidate>[0]> = {}) => validateCandidate({
  tenantId: 1, baselineVersion: "t3-serve-v2", candidateVersion: "t3-cand-x", analysisVersion: "1.0.0",
  holdout: HOLD, observations: obs(150), outcomeWindow: "2026-08", calibration: { baselineGap: 0.1, candidateGap: 0.05 },
  ...over,
});

test("PROMISING: tüm gate'ler geçince (yine forward gerekli)", () => {
  const r = V();
  assert.equal(r.verdict, "CANDIDATE_PROMISING");
  assert.ok(r.provenance.limitations.includes("candidate_promising_is_not_validated"));
  assert.ok(r.provenance.uncertainty.method === "paired_bootstrap");
  assert.ok((r.provenance.prAucDelta ?? 0) >= MIN_PR_AUC_ABSOLUTE_DELTA);
});
test("VALIDATION_BLOCKED: tenant geçersiz (fail-closed)", () => {
  assert.equal(V({ tenantId: 0 }).verdict, "VALIDATION_BLOCKED");
});
test("INSUFFICIENT_EVIDENCE: n<100 / pos<20", () => {
  assert.equal(V({ observations: obs(50) }).verdict, "INSUFFICIENT_EVIDENCE");
  assert.equal(V({ observations: [] }).verdict, "INSUFFICIENT_EVIDENCE");
});
test("VALIDATION_BLOCKED: NaN/Infinity/aralık dışı gözlem", () => {
  const bad = obs(150); bad[0].candidateProb = Number.NaN;
  assert.equal(V({ observations: bad }).verdict, "VALIDATION_BLOCKED");
  const bad2 = obs(150); bad2[1].baselineProb = 1.5;
  assert.equal(V({ observations: bad2 }).verdict, "VALIDATION_BLOCKED");
});
test("REQUIRES_TEMPORAL_HOLDOUT: random split reddi", () => {
  assert.equal(V({ holdout: { ...HOLD, temporalHoldout: false } }).verdict, "REQUIRES_TEMPORAL_HOLDOUT");
  assert.equal(V({ holdout: { ...HOLD, untouchedHoldout: false } }).verdict, "REQUIRES_TEMPORAL_HOLDOUT");
});
test("VALIDATION_BLOCKED: holdout leakage (§34)", () => {
  assert.equal(V({ holdout: { ...HOLD, selectionHoldoutSeparate: false } }).verdict, "VALIDATION_BLOCKED");
});
test("COMPARISON_NOT_PAIRED: farklı gözlem seti hash", () => {
  assert.equal(V({ baselineObsHash: "obs:a", candidateObsHash: "obs:b" }).verdict, "COMPARISON_NOT_PAIRED");
});
test("NO_PRACTICAL_IMPROVEMENT: candidate=baseline (delta 0)", () => {
  assert.equal(V({ observations: obs(150, 5, { candidate: "same" }) }).verdict, "NO_PRACTICAL_IMPROVEMENT");
});
test("CALIBRATION_REGRESSION: candidate daha iyi ama calibration kötü", () => {
  assert.equal(V({ calibration: { baselineGap: 0.02, candidateGap: 0.2 } }).verdict, "CALIBRATION_REGRESSION");
});
test("SEGMENT_REGRESSION: overall iyi ama segment kötü → REVIEW/BLOCKED", () => {
  // Ayrık skor bantları: good (0.7-0.9) tüm bad'ın (0.1-0.3) ÜSTÜNDE → pooled CI>0 kalır,
  // ama s_bad segmentinde baseline(0.95/0.05) separable, candidate inverted → segment regresyonu.
  const good: PairedObservation[] = Array.from({ length: 200 }, (_, i) => { const label = (i % 5 === 0 ? 1 : 0) as 0 | 1; return { entityId: i + 1, label, baselineProb: 0.5, candidateProb: label ? 0.9 : 0.7, segment: "s_good" }; });
  const bad: PairedObservation[] = Array.from({ length: 40 }, (_, i) => { const label = (i % 5 === 0 ? 1 : 0) as 0 | 1; return { entityId: 6000 + i, label, baselineProb: label ? 0.95 : 0.05, candidateProb: label ? 0.1 : 0.3, segment: "s_bad" }; });
  const mixed = [...good, ...bad];
  const rev = V({ observations: mixed });
  assert.equal(rev.verdict, "SEGMENT_REGRESSION_REVIEW", `beklenen REVIEW, gelen ${rev.verdict} (${rev.reasons.join(";")})`);
  assert.equal(V({ observations: mixed, prioritySegments: ["s_bad"] }).verdict, "SEGMENT_REGRESSION_BLOCKED");
});

/* ---------- Tenant / provenance ---------- */
test("provenance: model versionları + obs hash + minEffect taşınır", () => {
  const r = V();
  assert.equal(r.provenance.baselineVersion, "t3-serve-v2");
  assert.equal(r.provenance.candidateVersion, "t3-cand-x");
  assert.ok(r.provenance.observationSetHash.startsWith("obs:"));
  assert.equal(r.provenance.minEffect, MIN_PR_AUC_ABSOLUTE_DELTA);
});

/* ---------- Threshold integrity ---------- */
test("eşikler sabit: MIN_N=100, MIN_POSITIVE=20, effect=0.02", () => {
  assert.equal(MIN_N, 100); assert.equal(MIN_POSITIVE, 20); assert.equal(MIN_PR_AUC_ABSOLUTE_DELTA, 0.02);
});

/* ---------- Purity ---------- */
test("STATIC: statistical-validation pure (db/next/AI/action import yok)", () => {
  const src = readFileSync("src/lib/ai/statistical-validation.ts", "utf8");
  const imports = src.split("\n").filter((l) => /^\s*import\b/.test(l));
  for (const bad of ["drizzle", "next/", "openai", "anthropic", "/db", "/actions/", "recall", "waitlist", "Math.random"]) {
    assert.ok(!imports.some((l) => l.includes(bad)), `import: ${bad}`);
  }
  assert.ok(!src.includes("Math.random("), "Math.random kullanılmamalı (seed'li RNG)");
});
