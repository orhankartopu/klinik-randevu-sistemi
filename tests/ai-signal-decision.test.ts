/**
 * Phase 1.28/1.30 — Unified Signal + Decision Core unit tests (pure, DB'siz).
 *   npx tsx --test tests/ai-signal-decision.test.ts
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  validateSignal,
  t3ToSignal,
  callObjectionToSignal,
  makeSignalId,
  type UnifiedSignal,
} from "../src/lib/ai/signal";
import { decide, type DecisionResult } from "../src/lib/ai/decision-core";
import type { AiServiceResult } from "../src/lib/ai/contract";
import type { NormalizedSuggestion } from "../src/lib/ai/call-action/types";
import type { T3Prediction } from "../src/lib/ml/inference/t3-model";

const NOW = "2026-09-03T12:00:00.000Z";
const FRESH = "2026-09-03T06:00:00.000Z";
const PAST = "2026-08-30T12:00:00.000Z";

function sig(over: Partial<UnifiedSignal> = {}): UnifiedSignal {
  return {
    signalId: "T3_NO_SHOW_RISK:appointment:100:v1",
    signalType: "T3_NO_SHOW_RISK",
    sourceService: "t3-no-show",
    entityType: "appointment",
    entityId: 100,
    tenantId: 1,
    correlationId: "corr-abc",
    value: 0.42,
    confidence: null,
    evidence: [{ field: "riskBand", ref: "HIGH" }],
    modelVersion: "v1",
    availableAt: FRESH,
    safety: "SHADOW_EVIDENCE_ONLY",
    ...over,
  };
}

/* ---------- A) Signal contract ---------- */
test("valid signal doğrulanır", () => {
  assert.equal(validateSignal(sig()).ok, true);
});

test("invalid confidence reddedilir (uydurma yok)", () => {
  for (const c of [1.5, -0.1, Number.NaN]) assert.equal(validateSignal(sig({ confidence: c })).ok, false);
  assert.equal(validateSignal(sig({ confidence: 0.7 })).ok, true);
  assert.equal(validateSignal(sig({ confidence: null })).ok, true);
});

test("missing provenance reddedilir", () => {
  assert.equal(validateSignal(sig({ sourceService: "" })).ok, false);
  assert.equal(validateSignal(sig({ correlationId: "  " })).ok, false);
});

test("tenant fail-closed (0/negatif/non-int)", () => {
  for (const t of [0, -1, 1.5]) assert.equal(validateSignal(sig({ tenantId: t })).ok, false);
});

test("bilinmeyen signalType reddedilir", () => {
  assert.equal(validateSignal(sig({ signalType: "MYSTERY" as unknown as UnifiedSignal["signalType"] })).ok, false);
});

/* ---------- Adapters ---------- */
test("t3ToSignal → SHADOW_EVIDENCE_ONLY, confidence null, t3_inactive", () => {
  const pred: T3Prediction = { probability: 0.42, riskBand: "MEDIUM" } as T3Prediction;
  const s = t3ToSignal(pred, { tenantId: 1, appointmentId: 100, correlationId: "corr-abc", modelVersion: "t3-serve-v2", availableAt: FRESH });
  assert.equal(s.safety, "SHADOW_EVIDENCE_ONLY");
  assert.equal(s.value, 0.42);
  assert.equal(s.confidence, null);
  assert.ok(s.limitations?.includes("t3_inactive"));
  assert.equal(s.signalId, makeSignalId("T3_NO_SHOW_RISK", "appointment", 100, "t3-serve-v2"));
  assert.equal(validateSignal(s).ok, true);
});

test("callObjectionToSignal → OBSERVATIONAL, evidence yalnız {field,ref}", () => {
  const result: AiServiceResult<NormalizedSuggestion> = {
    service: "call-intelligence", version: "1.0.0", status: "success",
    data: { objections: { primary: "price" } } as unknown as NormalizedSuggestion,
    correlationId: "corr-xyz", confidence: 0.8,
    evidence: [{ field: "objection", excerpt: "fiyat çok yüksek dedi 0555..." } as unknown as { field: string; excerpt: string }],
    timestamp: FRESH, limitations: [],
  };
  const s = callObjectionToSignal(result, { tenantId: 1, callLogId: 55 });
  assert.equal(s.safety, "OBSERVATIONAL");
  assert.equal(s.value, "price");
  assert.equal(s.confidence, 0.8);
  assert.ok(s.limitations?.includes("not_predictive_conversion"));
  for (const e of s.evidence) {
    assert.deepEqual(Object.keys(e).sort(), ["field", "ref"]);
    assert.equal(e.ref, "call_ai_suggestions");
  }
});

/* ---------- B) Tenant ---------- */
test("decide: tenant invalid → NO_ACTION + REJECTED_TENANT (fail-closed)", () => {
  const d = decide({ tenantId: 0, signals: [sig()], now: NOW });
  assert.equal(d.decisionType, "NO_ACTION");
  assert.ok(d.policyStatus.includes("REJECTED_TENANT"));
  assert.equal(d.reviewRequired, false);
});

test("decide: cross-tenant sinyal dışlanır", () => {
  const d = decide({ tenantId: 1, signals: [sig({ tenantId: 2 })], now: NOW });
  assert.equal(d.decisionType, "NO_ACTION");
  assert.ok(d.policyStatus.includes("REJECTED_TENANT"));
});

/* ---------- C) Correlation + D) Decision ---------- */
test("decide: sinyal yok → NO_ACTION", () => {
  const d = decide({ tenantId: 1, signals: [], now: NOW });
  assert.equal(d.decisionType, "NO_ACTION");
  assert.equal(d.reviewRequired, false);
});

test("decide: geçerli sinyal → REVIEW_REQUIRED + correlation korunur", () => {
  const d = decide({ tenantId: 1, signals: [sig()], now: NOW });
  assert.equal(d.decisionType, "REVIEW_REQUIRED");
  assert.equal(d.reviewRequired, true);
  assert.equal(d.correlationId, "corr-abc");
  assert.deepEqual(d.selectedSignals, ["T3_NO_SHOW_RISK:appointment:100:v1"]);
});

test("decide: AYNI entity çelişen sinyaller → REVIEW_REQUIRED + CONFLICT", () => {
  // Phase 1.30: çelişki yalnız AYNI entity için. İki T3, aynı appointment, farklı değer.
  const a = sig({ signalId: "s1", modelVersion: "v1", value: 0.9 });
  const b = sig({ signalId: "s2", modelVersion: "v2", value: 0.1 });
  const d = decide({ tenantId: 1, signals: [a, b], now: NOW });
  assert.equal(d.decisionType, "REVIEW_REQUIRED");
  assert.ok(d.policyStatus.includes("CONFLICT"));
});

test("decide: FARKLI entity sinyalleri otomatik CONFLICT DEĞİL", () => {
  const t3 = sig();
  const call = sig({ signalId: "c1", signalType: "CALL_OBJECTION", entityType: "call", entityId: 55, value: "price", safety: "OBSERVATIONAL", confidence: 0.7, correlationId: "corr-abc" });
  const d = decide({ tenantId: 1, signals: [t3, call], now: NOW });
  assert.equal(d.decisionType, "REVIEW_REQUIRED");
  assert.equal(d.policyStatus.includes("CONFLICT"), false);
});

test("decide: düşük confidence (açık eşik) → yine REVIEW_REQUIRED (aksiyon yok)", () => {
  const d = decide({ tenantId: 1, signals: [sig({ safety: "OBSERVATIONAL", confidence: 0.2 })], now: NOW, lowConfidenceThreshold: 0.5 });
  assert.equal(d.decisionType, "REVIEW_REQUIRED");
  assert.ok(d.policyStatus.includes("LOW_CONFIDENCE"));
});

test("decide: expiresAt geçmiş → NO_ACTION + STALE", () => {
  const d = decide({ tenantId: 1, signals: [sig({ safety: "OBSERVATIONAL", expiresAt: PAST })], now: NOW });
  assert.equal(d.decisionType, "NO_ACTION");
  assert.ok(d.policyStatus.includes("STALE"));
});

test("decide: bilinmeyen signalType yok sayılır (fail-open aksiyon yok)", () => {
  const bad = sig({ signalType: "MYSTERY" as unknown as UnifiedSignal["signalType"] });
  const d = decide({ tenantId: 1, signals: [bad], now: NOW });
  assert.equal(d.decisionType, "NO_ACTION");
  assert.ok(d.policyStatus.includes("UNKNOWN_SIGNAL"));
});

/* ---------- E) T3 safety ---------- */
test("decide: T3 sinyali aksiyona yol açamaz (en fazla REVIEW) + SHADOW etiketi", () => {
  const d = decide({ tenantId: 1, signals: [sig()], now: NOW });
  assert.ok(["NO_ACTION", "REVIEW_REQUIRED"].includes(d.decisionType));
  assert.notEqual(d.decisionType as string, "ACTION");
  assert.ok(d.policyStatus.includes("SHADOW_EVIDENCE_ONLY"));
});

/* ---------- F) Idempotency ---------- */
test("decide: aynı girdi → aynı sonuç (idempotent, stabil decisionId)", () => {
  const d1 = decide({ tenantId: 1, signals: [sig()], now: NOW });
  const d2 = decide({ tenantId: 1, signals: [sig()], now: NOW });
  assert.deepEqual(d1, d2);
  assert.equal(d1.decisionId, d2.decisionId);
});

test("decide: mükerrer sinyal → tek seçim (DUPLICATE)", () => {
  const d = decide({ tenantId: 1, signals: [sig(), sig()], now: NOW });
  assert.deepEqual(d.selectedSignals, ["T3_NO_SHOW_RISK:appointment:100:v1"]);
  assert.ok(d.policyStatus.includes("DUPLICATE"));
});

/* ---------- G) Safety: mutation/action yolu yok ---------- */
test("DecisionResult yalnız NO_ACTION/REVIEW_REQUIRED; aksiyon alanı yok", () => {
  const d: DecisionResult = decide({ tenantId: 1, signals: [sig()], now: NOW });
  assert.ok(d.decisionType === "NO_ACTION" || d.decisionType === "REVIEW_REQUIRED");
  const keys = Object.keys(d);
  for (const forbidden of ["sms", "action", "send", "mutation", "recall", "waitlist"]) {
    assert.equal(keys.includes(forbidden), false);
  }
});
