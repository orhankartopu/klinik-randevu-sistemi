/**
 * Phase 1.30 — Signal Policy + Decision Intelligence unit + invariant + architecture tests (pure).
 *   npx tsx --test tests/ai-signal-policy.test.ts
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { type UnifiedSignal } from "../src/lib/ai/signal";
import { applySignalPolicy, dedupeSignals, assessCompatibility, ENTITY_FOR_TYPE } from "../src/lib/ai/signal-policy";
import { decide } from "../src/lib/ai/decision-core";

const NOW = "2026-09-03T12:00:00.000Z";
const FRESH = "2026-09-03T06:00:00.000Z";
const PAST = "2026-08-30T12:00:00.000Z";

function t3(over: Partial<UnifiedSignal> = {}): UnifiedSignal {
  return {
    signalId: "T3_NO_SHOW_RISK:appointment:100:v1", signalType: "T3_NO_SHOW_RISK", sourceService: "t3-no-show",
    entityType: "appointment", entityId: 100, tenantId: 1, correlationId: "t3:pred:900", value: 0.42,
    confidence: null, evidence: [{ field: "riskBand", ref: "HIGH" }], modelVersion: "v1", availableAt: FRESH,
    safety: "SHADOW_EVIDENCE_ONLY", ...over,
  };
}
function callSig(over: Partial<UnifiedSignal> = {}): UnifiedSignal {
  return {
    signalId: "CALL_OBJECTION:call:55:1.0.0", signalType: "CALL_OBJECTION", sourceService: "call-intelligence",
    entityType: "call", entityId: 55, tenantId: 1, correlationId: "corr-xyz", value: "price",
    confidence: 0.8, evidence: [{ field: "objection", ref: "call_ai_suggestions" }], modelVersion: "1.0.0",
    availableAt: FRESH, safety: "OBSERVATIONAL", ...over,
  };
}
const ctx = { tenantId: 1, now: NOW };

/* ---------- A) Signal policy ---------- */
test("valid T3 → eligible, SHADOW + FRESHNESS_UNKNOWN, actionable false", () => {
  const p = applySignalPolicy(t3(), ctx);
  assert.equal(p.eligible, true);
  assert.ok(p.statuses.includes("SHADOW_EVIDENCE_ONLY"));
  assert.ok(p.statuses.includes("FRESHNESS_UNKNOWN"));
  assert.equal(p.actionable, false);
});

test("valid call → eligible, OK, actionable false", () => {
  const p = applySignalPolicy(callSig(), ctx);
  assert.equal(p.eligible, true);
  assert.ok(p.statuses.includes("OK"));
  assert.equal(p.actionable, false);
});

test("invalid tenant (signal) → not eligible", () => {
  assert.equal(applySignalPolicy(t3({ tenantId: 0 }), ctx).eligible, false);
});

test("cross-tenant → REJECTED_TENANT", () => {
  const p = applySignalPolicy(t3({ tenantId: 2 }), ctx);
  assert.equal(p.eligible, false);
  assert.ok(p.statuses.includes("REJECTED_TENANT"));
});

test("entity mismatch → ENTITY_MISMATCH, not eligible", () => {
  const p = applySignalPolicy(t3({ entityType: "patient" }), ctx);
  assert.equal(p.eligible, false);
  assert.ok(p.statuses.includes("ENTITY_MISMATCH"));
});

test("missing correlation → PROVENANCE_MISSING", () => {
  const p = applySignalPolicy(callSig({ correlationId: "" }), ctx);
  assert.equal(p.eligible, false);
  assert.ok(p.statuses.includes("PROVENANCE_MISSING"));
});

test("missing sourceService → PROVENANCE_MISSING", () => {
  const p = applySignalPolicy(callSig({ sourceService: "" }), ctx);
  assert.equal(p.eligible, false);
  assert.ok(p.statuses.includes("PROVENANCE_MISSING"));
});

test("invalid confidence → not eligible", () => {
  assert.equal(applySignalPolicy(callSig({ confidence: 1.5 }), ctx).eligible, false);
});

test("expiresAt geçmiş → STALE, not eligible", () => {
  const p = applySignalPolicy(callSig({ expiresAt: PAST }), ctx);
  assert.equal(p.eligible, false);
  assert.ok(p.statuses.includes("STALE"));
});

test("call fresh (expiry yok) → OK (invented window YOK)", () => {
  const p = applySignalPolicy(callSig({ availableAt: PAST }), ctx); // eski ama expiry yok
  assert.equal(p.eligible, true);
  assert.ok(p.statuses.includes("OK"));
});

test("unknown type → UNKNOWN_SIGNAL", () => {
  const p = applySignalPolicy(t3({ signalType: "MYSTERY" as unknown as UnifiedSignal["signalType"] }), ctx);
  assert.equal(p.eligible, false);
  assert.ok(p.statuses.includes("UNKNOWN_SIGNAL"));
});

/* ---------- B) T3 semantics ---------- */
test("T3 probability ≠ confidence (confidence null → düşük-confidence reddi değil)", () => {
  const p = applySignalPolicy(t3({ confidence: null }), { ...ctx, lowConfidenceThreshold: 0.9 });
  assert.equal(p.eligible, true);
  assert.equal(p.statuses.includes("LOW_CONFIDENCE"), false); // null confidence → eşik uygulanmaz
});

test("T3 shadow-only + asla actionable", () => {
  const p = applySignalPolicy(t3(), ctx);
  assert.equal(p.actionable, false);
  assert.ok(p.statuses.includes("SHADOW_EVIDENCE_ONLY"));
});

/* ---------- C) Call semantics ---------- */
test("call low confidence YALNIZ açık eşikte işaretlenir (uydurma eşik yok)", () => {
  assert.equal(applySignalPolicy(callSig({ confidence: 0.2 }), ctx).statuses.includes("LOW_CONFIDENCE"), false);
  assert.ok(applySignalPolicy(callSig({ confidence: 0.2 }), { ...ctx, lowConfidenceThreshold: 0.5 }).statuses.includes("LOW_CONFIDENCE"));
});

/* ---------- D) Dedup ---------- */
test("dedupe: aynı signalId iki kez → 1 unique + 1 duplicate", () => {
  const r = dedupeSignals([t3(), t3()]);
  assert.equal(r.unique.length, 1);
  assert.deepEqual(r.duplicateIds, ["T3_NO_SHOW_RISK:appointment:100:v1"]);
});

test("dedupe: farklı signalId → hepsi unique", () => {
  const r = dedupeSignals([t3(), t3({ signalId: "x2", modelVersion: "v2" })]);
  assert.equal(r.unique.length, 2);
  assert.equal(r.duplicateIds.length, 0);
});

/* ---------- E) Compatibility ---------- */
test("compat: aynı entity farklı value → conflict", () => {
  const r = assessCompatibility([t3({ signalId: "a", value: 0.9 }), t3({ signalId: "b", modelVersion: "v2", value: 0.1 })]);
  assert.equal(r.conflict, true);
});

test("compat: farklı entity → conflict DEĞİL", () => {
  const r = assessCompatibility([t3(), callSig()]);
  assert.equal(r.conflict, false);
});

test("compat: aynı entity aynı value → conflict DEĞİL", () => {
  const r = assessCompatibility([t3({ signalId: "a" }), t3({ signalId: "b", modelVersion: "v2" })]); // ikisi de value 0.42
  assert.equal(r.conflict, false);
});

test("ENTITY_FOR_TYPE haritası doğru", () => {
  assert.equal(ENTITY_FOR_TYPE.T3_NO_SHOW_RISK, "appointment");
  assert.equal(ENTITY_FOR_TYPE.CALL_OBJECTION, "call");
  assert.equal(ENTITY_FOR_TYPE.PATIENT_HISTORY, "patient");
});

/* ---------- F) Decision integration ---------- */
test("policy-rejected (entity mismatch) → decide NO_ACTION", () => {
  const d = decide({ tenantId: 1, signals: [t3({ entityType: "patient" })], now: NOW });
  assert.equal(d.decisionType, "NO_ACTION");
  assert.ok(d.policyStatus.includes("ENTITY_MISMATCH"));
});

test("valid signal → REVIEW; shadow T3 → SHADOW status", () => {
  const d = decide({ tenantId: 1, signals: [t3()], now: NOW });
  assert.equal(d.decisionType, "REVIEW_REQUIRED");
  assert.ok(d.policyStatus.includes("SHADOW_EVIDENCE_ONLY"));
});

/* ---------- INVARIANTS ---------- */
test("INV1: invalid signal → asla ACTION (NO_ACTION)", () => {
  for (const s of [t3({ tenantId: 0 }), t3({ signalType: "X" as unknown as UnifiedSignal["signalType"] }), callSig({ correlationId: "" })]) {
    assert.equal(decide({ tenantId: 1, signals: [s], now: NOW }).decisionType, "NO_ACTION");
  }
});

test("INV2: T3 → decisionType asla ACTION; actionable false", () => {
  const d = decide({ tenantId: 1, signals: [t3()], now: NOW });
  assert.ok(["NO_ACTION", "REVIEW_REQUIRED"].includes(d.decisionType));
  assert.equal(applySignalPolicy(t3(), ctx).actionable, false);
});

test("INV3: cross-tenant → yabancı sinyal selectedSignals'a girmez", () => {
  const d = decide({ tenantId: 1, signals: [t3({ tenantId: 2, signalId: "foreign" })], now: NOW });
  assert.equal(d.selectedSignals.includes("foreign"), false);
});

test("INV4: missing provenance → asla eligible", () => {
  assert.equal(applySignalPolicy(callSig({ sourceService: "" }), ctx).eligible, false);
  assert.equal(applySignalPolicy(callSig({ correlationId: "" }), ctx).eligible, false);
});

test("INV5: same input → same decisionId", () => {
  assert.equal(decide({ tenantId: 1, signals: [t3()], now: NOW }).decisionId, decide({ tenantId: 1, signals: [t3()], now: NOW }).decisionId);
});

test("INV6: duplicate signals → selectedSignals benzersiz", () => {
  const d = decide({ tenantId: 1, signals: [t3(), t3(), t3()], now: NOW });
  assert.equal(new Set(d.selectedSignals).size, d.selectedSignals.length);
  assert.equal(d.selectedSignals.length, 1);
});

test("INV7: farklı entity → otomatik CONFLICT yok", () => {
  const d = decide({ tenantId: 1, signals: [t3(), callSig()], now: NOW });
  assert.equal(d.policyStatus.includes("CONFLICT"), false);
});

/* ---------- STATIC ARCHITECTURE ---------- */
test("INV8/STATIC: policy pure — db/drizzle/next/AI/action import etmez", () => {
  const forbidden = ["from \"drizzle", "next/", "openai", "anthropic", "transcribe", "db\"", "/actions/",
    "recall", "waitlist", "notification", "sendSms", "sendWhatsApp", "updateAppointment"];
  for (const f of ["src/lib/ai/signal-policy.ts", "src/lib/ai/decision-core.ts", "src/lib/ai/shadow-pipeline.ts"]) {
    const src = readFileSync(f, "utf8");
    const importLines = src.split("\n").filter((l) => /^\s*import\b/.test(l));
    for (const bad of forbidden) assert.ok(!importLines.some((l) => l.includes(bad)), `${f}: ${bad}`);
  }
});
