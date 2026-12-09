/**
 * Phase 1.22B — AiServiceResult contract adapter unit tests (pure, DB'siz).
 *   npx tsx --test tests/ai-contract.test.ts
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { toAiServiceResult, AI_CONTRACT_VERSION, type CallActionContractInput } from "../src/lib/ai/contract";
import type { NormalizedSuggestion } from "../src/lib/ai/call-action/types";

const normalized: NormalizedSuggestion = {
  gate: "review",
  actionType: "callback",
  date: "2026-09-10",
  needsDate: false,
  priority: 1,
  treatmentId: 42,
  playbookKey: "price",
  safeNote: "Fiyat itirazı; geri arama planlandı.",
  reviewFlags: ["low_confidence_treatment"],
  policyNotes: ["confidence_action>=0.6"],
};

const baseInput: CallActionContractInput = {
  normalized,
  confidenceOverall: 0.82,
  evidence: [{ field: "objection", excerpt: "biraz pahalı geldi" }],
  reviewFlags: ["low_confidence_treatment"],
  invalidReason: null,
};
const CORR = "11111111-2222-3333-4444-555555555555";
const TS = "2026-09-03T10:00:00.000Z";

test("normal result dönüşümü: zorunlu alanlar + kind=RECOMMENDATION", () => {
  const r = toAiServiceResult(baseInput, CORR, TS);
  assert.equal(r.service, "call-intelligence");
  assert.equal(r.version, AI_CONTRACT_VERSION);
  assert.equal(r.status, "success");
  assert.equal(r.kind, "RECOMMENDATION");
  assert.deepEqual(r.data, normalized); // data = NormalizedSuggestion (davranış değişmez)
  assert.equal(r.timestamp, TS);
});

test("evidence + confidence korunur", () => {
  const r = toAiServiceResult(baseInput, CORR, TS);
  assert.equal(r.confidence, 0.82);
  assert.deepEqual(r.evidence, [{ field: "objection", excerpt: "biraz pahalı geldi" }]);
});

test("correlationId doğrudan geçer (adapter üretmez, verilen değeri kullanır)", () => {
  const r = toAiServiceResult(baseInput, CORR, TS);
  assert.equal(r.correlationId, CORR);
});

test("undefined/null opsiyonel alan: null confidence + null evidence", () => {
  const r = toAiServiceResult({ ...baseInput, confidenceOverall: null, evidence: null }, CORR, TS);
  assert.equal(r.confidence, null);
  assert.deepEqual(r.evidence, []);
  assert.ok(r.limitations?.includes("provenance_full_in:call_ai_suggestions"));
});

test("timestamp opsiyonel: verilmezse undefined", () => {
  const r = toAiServiceResult(baseInput, CORR);
  assert.equal(r.timestamp, undefined);
});

test("invalidReason → status=partial + limitations", () => {
  const r = toAiServiceResult({ ...baseInput, invalidReason: "schema_mismatch" }, CORR, TS);
  assert.equal(r.status, "partial");
  assert.ok(r.limitations?.includes("invalid:schema_mismatch"));
});

test("pure / no-side-effect: aynı giriş → aynı çıktı; ACTION alanı yok; girdi mutasyonu yok", () => {
  const snapshot = JSON.stringify(baseInput);
  const a = toAiServiceResult(baseInput, CORR, TS);
  const b = toAiServiceResult(baseInput, CORR, TS);
  assert.deepEqual(a, b);                       // deterministik
  assert.equal(JSON.stringify(baseInput), snapshot); // girdi değişmedi (no mutation)
  assert.equal("action" in a, false);           // envelope'ta ACTION yok
  assert.equal("appliedAction" in a, false);
});
