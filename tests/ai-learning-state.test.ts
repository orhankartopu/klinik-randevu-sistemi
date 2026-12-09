/**
 * Phase 1.39 — Learning-loop state classifier tests (pure, DB'siz).
 *   npx tsx --test tests/ai-learning-state.test.ts
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { classifyLearningState, learningStateRationale, type LearningStateInput } from "../src/lib/ai/learning-state";

const T = { minMatured: 100, minPositive: 20 };
const inp = (over: Partial<LearningStateInput> = {}): LearningStateInput =>
  ({ immatureCount: 0, validCount: 0, positiveCount: 0, ...T, ...over });

test("BOOTSTRAP: hiç evidence yok", () => {
  assert.equal(classifyLearningState(inp()), "BOOTSTRAP");
});

test("EVIDENCE_ACCUMULATING: IMMATURE var, VALID yok (mevcut gerçek durum)", () => {
  assert.equal(classifyLearningState(inp({ immatureCount: 5 })), "EVIDENCE_ACCUMULATING");
});

test("EVIDENCE_MATURING: VALID var ama eşik altında", () => {
  assert.equal(classifyLearningState(inp({ immatureCount: 5, validCount: 40, positiveCount: 10 })), "EVIDENCE_MATURING");
  // matured yeter ama pozitif yetmez → yine MATURING
  assert.equal(classifyLearningState(inp({ validCount: 120, positiveCount: 10 })), "EVIDENCE_MATURING");
  // pozitif yeter ama matured yetmez → yine MATURING
  assert.equal(classifyLearningState(inp({ validCount: 80, positiveCount: 25 })), "EVIDENCE_MATURING");
});

test("EVALUATION_READY: yalnız her iki eşik de sağlanınca", () => {
  assert.equal(classifyLearningState(inp({ validCount: 100, positiveCount: 20 })), "EVALUATION_READY");
  assert.equal(classifyLearningState(inp({ validCount: 250, positiveCount: 60 })), "EVALUATION_READY");
});

test("eşik SINIRLARI (99/19 vs 100/20)", () => {
  assert.equal(classifyLearningState(inp({ validCount: 99, positiveCount: 20 })), "EVIDENCE_MATURING");
  assert.equal(classifyLearningState(inp({ validCount: 100, positiveCount: 19 })), "EVIDENCE_MATURING");
  assert.equal(classifyLearningState(inp({ validCount: 100, positiveCount: 20 })), "EVALUATION_READY");
});

test("LEARNING_READY asla otomatik verilmez (overclaim yok)", () => {
  // Sınıflandırıcı LEARNING_READY üretmez; en fazla EVALUATION_READY.
  for (const v of [0, 5, 100, 1000]) {
    assert.notEqual(classifyLearningState(inp({ validCount: v, positiveCount: v })), "LEARNING_READY" as unknown);
  }
});

test("rationale overclaim içermez (causal/ROI/validated iddiası yok)", () => {
  const r = learningStateRationale("EVALUATION_READY", inp({ validCount: 100, positiveCount: 20 }));
  assert.ok(r.includes("GELMEZ")); // 'model doğrulandı/causal/ROI anlamına GELMEZ'
});

test("deterministik + negatif/NaN girdiye dayanıklı", () => {
  assert.equal(classifyLearningState(inp({ immatureCount: -3, validCount: -1 })), "BOOTSTRAP");
});

test("STATIC: learning-state.ts pure (db/action/AI import yok)", () => {
  const src = readFileSync("src/lib/ai/learning-state.ts", "utf8");
  const imports = src.split("\n").filter((l) => /^\s*import\b/.test(l));
  for (const bad of ["drizzle", "next/", "openai", "anthropic", "/db", "/actions/", "recall", "waitlist"]) {
    assert.ok(!imports.some((l) => l.includes(bad)), `yasak import: ${bad}`);
  }
});
