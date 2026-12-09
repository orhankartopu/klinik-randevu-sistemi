/**
 * Phase 1.40 — Error Intelligence + Hypothesis + Model Comparison + Learning State (pure).
 *   npx tsx --test tests/ai-error-intelligence.test.ts
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import {
  classifyError, segmentStrength, effectMetrics, summarizeErrors, wilsonCi, makeErrorId,
  MIN_SEGMENT_N, LOW_CONF_SEGMENT_N, type ErrorClass,
} from "../src/lib/ai/error-intelligence";
import { generateHypotheses } from "../src/lib/ai/learning-hypothesis";
import { compareModels, type ModelEvaluation } from "../src/lib/ai/model-comparison";
import { classifyLearningState } from "../src/lib/ai/learning-state";

/* ---------- A) Error classification ---------- */
const ok = (predicted: "POSITIVE" | "NEGATIVE", observed: "NO_SHOW" | "ATTENDED" | null, q = "VALID", t = true) =>
  classifyError({ predicted, observed, evidenceQuality: q, temporalOk: t });

test("TP/TN/FP/FN doğru", () => {
  assert.equal(ok("POSITIVE", "NO_SHOW").type, "TRUE_POSITIVE");
  assert.equal(ok("NEGATIVE", "ATTENDED").type, "TRUE_NEGATIVE");
  assert.equal(ok("POSITIVE", "ATTENDED").type, "FALSE_POSITIVE");
  assert.equal(ok("NEGATIVE", "NO_SHOW").type, "FALSE_NEGATIVE");
});

test("IMMATURE → hata DEĞİL (countsInMetrics false)", () => {
  const c = ok("POSITIVE", null, "IMMATURE");
  assert.equal(c.type, "IMMATURE"); assert.equal(c.isError, false); assert.equal(c.countsInMetrics, false);
});

test("UNKNOWN ≠ FALSE_NEGATIVE", () => {
  const c = ok("NEGATIVE", null, "UNKNOWN");
  assert.equal(c.type, "UNKNOWN_OUTCOME"); assert.notEqual(c.type as string, "FALSE_NEGATIVE"); assert.equal(c.isError, false);
});

test("temporal invalid → hata sayılmaz", () => {
  const c = ok("POSITIVE", "NO_SHOW", "VALID", false);
  assert.equal(c.type, "TEMPORAL_INVALID"); assert.equal(c.countsInMetrics, false);
});

test("INVALID evidence → DATA_QUALITY_ERROR (model hatası değil)", () => {
  assert.equal(ok("POSITIVE", "NO_SHOW", "INVALID").type, "DATA_QUALITY_ERROR");
});

/* ---------- B) Small sample protection ---------- */
test("segmentStrength eşikleri (n=0,1,29,30,99,100)", () => {
  const base = 0.07;
  assert.equal(segmentStrength({ n: 0, positive: 0, baseRate: base }).strength, "INSUFFICIENT_SAMPLE");
  assert.equal(segmentStrength({ n: 1, positive: 1, baseRate: base }).strength, "INSUFFICIENT_SAMPLE");
  assert.equal(segmentStrength({ n: 29, positive: 20, baseRate: base }).strength, "INSUFFICIENT_SAMPLE");
  assert.equal(segmentStrength({ n: 30, positive: 3, baseRate: base }).strength, "DESCRIPTIVE_ONLY");
  assert.equal(segmentStrength({ n: 99, positive: 8, baseRate: base }).strength, "DESCRIPTIVE_ONLY");
  // n=8 conversion=75% ASLA güçlü sinyal değil
  assert.equal(segmentStrength({ n: 8, positive: 6, baseRate: base }).strength, "INSUFFICIENT_SAMPLE");
});

test("ROBUST çok yüksek bar: n>=100 + CI baz-orandan ayrık", () => {
  // 100 örnek, hepsi pozitif → CI base=0.07'den kesinlikle ayrık → ROBUST
  assert.equal(segmentStrength({ n: 100, positive: 100, baseRate: 0.07 }).strength, "ROBUST_SIGNAL");
  // 100 örnek, 7 pozitif (base civarı) → CI base içerir → WEAK
  assert.equal(segmentStrength({ n: 100, positive: 7, baseRate: 0.07 }).strength, "WEAK_SIGNAL");
});

test("wilsonCi n=0 → null; 0/100 alt sınır 0", () => {
  assert.equal(wilsonCi(0, 0), null);
  const ci = wilsonCi(0, 100)!; assert.equal(ci[0], 0); assert.ok(ci[1] < 0.05);
});

/* ---------- Effect metrics ---------- */
test("effectMetrics + adequacy", () => {
  const m = effectMetrics({ tp: 10, fp: 5, tn: 80, fn: 5 });
  assert.equal(m.n, 100); assert.equal(m.precision, 0.6667); assert.equal(m.recall, 0.6667); assert.equal(m.adequacy, "ADEQUATE");
  assert.equal(effectMetrics({ tp: 1, fp: 1, tn: 1, fn: 1 }).adequacy, "INSUFFICIENT_SAMPLE");
});

test("summarizeErrors: matured yoksa INSUFFICIENT_EVIDENCE", () => {
  const classes: ErrorClass[] = [ok("POSITIVE", null, "IMMATURE"), ok("NEGATIVE", null, "UNKNOWN")];
  const s = summarizeErrors(classes);
  assert.equal(s.metrics.n, 0); assert.equal(s.status, "INSUFFICIENT_EVIDENCE");
  assert.equal(s.immature, 1); assert.equal(s.unknown_outcome, 1);
});

/* ---------- C) Hypotheses ---------- */
test("hypothesis: yeterli örneklem + yüksek FN → PROPOSED (association dili)", () => {
  const s = summarizeErrors(Array(120).fill(0).map((_, i) => (i < 40 ? ok("NEGATIVE", "NO_SHOW") : ok("NEGATIVE", "ATTENDED"))));
  const hs = generateHypotheses({ tenantId: 1, modelVersion: "t3-serve-v2", segmentDefinition: "all", summary: s, sourceErrorIds: [], now: "2026-09-04T00:00:00Z" });
  assert.ok(hs.length >= 1);
  assert.equal(hs[0].status, "PROPOSED");
  assert.ok(hs[0].limitations.includes("association_not_causal"));
});

test("hypothesis: yetersiz örneklem → BOŞ", () => {
  const s = summarizeErrors([ok("NEGATIVE", "NO_SHOW"), ok("NEGATIVE", "ATTENDED")]);
  assert.deepEqual(generateHypotheses({ tenantId: 1, modelVersion: "m", segmentDefinition: "all", summary: s, sourceErrorIds: [], now: "n" }), []);
});

test("hypothesis: leakage/temporal-invalid → BOŞ", () => {
  const s = summarizeErrors(Array(120).fill(0).map((_, i) => (i < 40 ? ok("NEGATIVE", "NO_SHOW") : ok("NEGATIVE", "ATTENDED"))));
  assert.deepEqual(generateHypotheses({ tenantId: 1, modelVersion: "m", segmentDefinition: "all", summary: s, sourceErrorIds: [], now: "n", leakageSuspected: true }), []);
  assert.deepEqual(generateHypotheses({ tenantId: 1, modelVersion: "m", segmentDefinition: "all", summary: s, sourceErrorIds: [], now: "n", temporalValid: false }), []);
});

test("hypothesis: hiçbir zaman otomatik SUPPORTED değil", () => {
  const s = summarizeErrors(Array(120).fill(0).map((_, i) => (i < 40 ? ok("NEGATIVE", "NO_SHOW") : ok("NEGATIVE", "ATTENDED"))));
  for (const h of generateHypotheses({ tenantId: 1, modelVersion: "m", segmentDefinition: "all", summary: s, sourceErrorIds: [], now: "n" })) {
    assert.equal(h.status, "PROPOSED");
    assert.ok(!/artırıyor|conversion increased|causal|kesin işe yarar/i.test(h.hypothesis), "causal/overclaim dili");
  }
});

/* ---------- D) Model comparison ---------- */
const mev = (over: Partial<ModelEvaluation> = {}): ModelEvaluation => ({
  modelVersion: "c", temporalHoldout: true, untouchedHoldout: true,
  metrics: { rocAuc: 0.8, prAuc: 0.4, brier: 0.1, topKLift: 2, calibrationGap: 0.02, n: 200, positive: 40 }, ...over,
});
test("compareModels: holdout yoksa REQUIRES_TEMPORAL_HOLDOUT", () => {
  assert.equal(compareModels(mev(), mev({ temporalHoldout: false })).verdict, "REQUIRES_TEMPORAL_HOLDOUT");
});
test("compareModels: agregat PR-AUC iyileşir → AGGREGATE_IMPROVEMENT_UNVERIFIED (PROMISING DEĞİL)", () => {
  const base = mev({ metrics: { ...mev().metrics, prAuc: 0.3, calibrationGap: 0.03 } });
  assert.equal(compareModels(base, mev()).verdict, "AGGREGATE_IMPROVEMENT_UNVERIFIED");
});
test("compareModels: iyileşme yok → NO_IMPROVEMENT; küçük n → INSUFFICIENT", () => {
  const base = mev({ metrics: { ...mev().metrics, prAuc: 0.5 } });
  assert.equal(compareModels(base, mev()).verdict, "NO_IMPROVEMENT");
  assert.equal(compareModels(mev(), mev({ metrics: { ...mev().metrics, n: 10, positive: 2 } })).verdict, "INSUFFICIENT_EVIDENCE");
});

/* ---------- E/H) Learning state (extended, backward-compat) ---------- */
const st = (o: object) => classifyLearningState({ immatureCount: 0, validCount: 0, positiveCount: 0, minMatured: 100, minPositive: 20, ...o } as never);
test("learning-state genişletildi + geriye uyumlu", () => {
  assert.equal(st({ immatureCount: 5 }), "EVIDENCE_ACCUMULATING");
  assert.equal(st({ validCount: 100, positiveCount: 20 }), "EVALUATION_READY");       // eski davranış
  assert.equal(st({ validCount: 100, positiveCount: 20, errorsAnalyzed: 50 }), "ERROR_ANALYSIS_READY");
  assert.equal(st({ validCount: 100, positiveCount: 20, hypothesesProposed: 2 }), "HYPOTHESIS_READY");
  assert.equal(st({ validCount: 100, positiveCount: 20, candidateInValidation: true }), "CANDIDATE_VALIDATION");
});

/* ---------- Idempotency / Provenance ---------- */
test("makeErrorId deterministik + kimlik alanları", () => {
  assert.equal(makeErrorId(1, "ev:x", "1.0.0", "FALSE_NEGATIVE"), makeErrorId(1, "ev:x", "1.0.0", "FALSE_NEGATIVE"));
  assert.notEqual(makeErrorId(1, "ev:x", "1.0.0", "FP"), makeErrorId(2, "ev:x", "1.0.0", "FP"));
});

/* ---------- I) Robustness ---------- */
test("NaN/negatif dayanıklılık", () => {
  assert.equal(segmentStrength({ n: -5, positive: -1, baseRate: null }).strength, "INSUFFICIENT_SAMPLE");
  assert.equal(effectMetrics({ tp: 0, fp: 0, tn: 0, fn: 0 }).precision, null);
});

/* ---------- STATIC ---------- */
test("STATIC: pure modüller db/action/AI import etmez", () => {
  for (const f of ["src/lib/ai/error-intelligence.ts", "src/lib/ai/learning-hypothesis.ts", "src/lib/ai/model-comparison.ts", "src/lib/ai/learning-state.ts"]) {
    const src = readFileSync(f, "utf8");
    const imports = src.split("\n").filter((l) => /^\s*import\b/.test(l));
    for (const bad of ["drizzle", "next/", "openai", "anthropic", "/db", "/actions/", "recall", "waitlist"]) {
      assert.ok(!imports.some((l) => l.includes(bad)), `${f}: ${bad}`);
    }
  }
  assert.ok(MIN_SEGMENT_N === 30 && LOW_CONF_SEGMENT_N === 100);
});
