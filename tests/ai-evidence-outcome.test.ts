/**
 * Phase 1.31 — Evidence + Outcome + Evaluation tests (pure) + invariant + static architecture.
 *   npx tsx --test tests/ai-evidence-outcome.test.ts
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import {
  resolveAttendanceOutcome, resolveBookingOutcome, resolveOperationOutcome, resolveRevenueOutcome,
  isMatured, isImmature, type OutcomeResult,
} from "../src/lib/ai/outcome";
import { buildEvidence, validateEvidence, evidenceMetrics, makeEvidenceId, type EvidenceRecord } from "../src/lib/ai/evidence";
import { evaluateT3Evidence, MIN_MATURED, MIN_POSITIVE } from "../src/lib/ai/evaluation";
import type { DecisionResult } from "../src/lib/ai/decision-core";

const PRED_AT = "2026-08-01T10:00:00.000Z";

function decisionOf(over: Partial<DecisionResult> = {}): DecisionResult {
  return {
    decisionId: "dec:1:t3:pred:900:REVIEW_REQUIRED:s1", decisionType: "REVIEW_REQUIRED",
    entityType: "appointment", entityId: 100, tenantId: 1, correlationId: "t3:pred:900",
    selectedSignals: ["s1"], rationale: [], confidence: null, policyStatus: ["OK"],
    reviewRequired: true, createdAt: PRED_AT, ...over,
  };
}
function evFrom(o: OutcomeResult, d = decisionOf()): EvidenceRecord {
  return buildEvidence({ decision: d, predictionAt: PRED_AT, outcome: o, sourceService: "t3-no-show", modelVersion: "t3-serve-v2" });
}

/* ---------- A) Outcome resolvers ---------- */
test("attendance: geldi→POSITIVE/ATTENDED", () => {
  const o = resolveAttendanceOutcome({ appointment: { id: 5, status: "geldi", date: "2026-08-10" } });
  assert.equal(o.status, "POSITIVE"); assert.equal(o.fact, "ATTENDED"); assert.equal(o.outcomeAt, "2026-08-10");
});
test("attendance: gelmedi→NEGATIVE/NO_SHOW", () => {
  const o = resolveAttendanceOutcome({ appointment: { id: 5, status: "gelmedi", date: "2026-08-10" } });
  assert.equal(o.status, "NEGATIVE"); assert.equal(o.fact, "NO_SHOW");
});
test("attendance: iptal→UNKNOWN (no-show DEĞİL)", () => {
  const o = resolveAttendanceOutcome({ appointment: { id: 5, status: "iptal", date: "2026-08-10" } });
  assert.equal(o.status, "UNKNOWN"); assert.equal(o.fact, null);
});
test("attendance: ulasilamadi→UNKNOWN", () => {
  assert.equal(resolveAttendanceOutcome({ appointment: { id: 5, status: "ulasilamadi", date: "2026-08-10" } }).status, "UNKNOWN");
});
test("attendance: bekliyor→IMMATURE", () => {
  assert.equal(resolveAttendanceOutcome({ appointment: { id: 5, status: "bekliyor", date: "2026-09-30" } }).status, "IMMATURE");
});
test("attendance: appointment yok→UNKNOWN/NONE", () => {
  const o = resolveAttendanceOutcome({ appointment: null });
  assert.equal(o.status, "UNKNOWN"); assert.equal(o.fact, "NONE");
});

test("booking: call SONRASI randevu→POSITIVE/BOOKED", () => {
  const o = resolveBookingOutcome({ predictionAt: PRED_AT, firstAppointmentAfter: { id: 7, date: "2026-08-05" } });
  assert.equal(o.status, "POSITIVE"); assert.equal(o.fact, "BOOKED"); assert.equal(o.outcomeAt, "2026-08-05");
});
test("booking: call ÖNCESİ randevu→UNKNOWN (context, outcome değil)", () => {
  const o = resolveBookingOutcome({ predictionAt: PRED_AT, firstAppointmentAfter: { id: 7, date: "2026-07-01" } });
  assert.equal(o.status, "UNKNOWN");
});
test("booking: randevu yok→UNKNOWN", () => {
  assert.equal(resolveBookingOutcome({ predictionAt: PRED_AT, firstAppointmentAfter: null }).status, "UNKNOWN");
});

test("operation: sonrası operasyon→POSITIVE/OPERATED (association_not_causal)", () => {
  const o = resolveOperationOutcome({ predictionAt: PRED_AT, operationAfter: { id: 9, date: "2026-08-20" } });
  assert.equal(o.status, "POSITIVE"); assert.equal(o.fact, "OPERATED");
  assert.ok(o.limitations.includes("association_not_causal"));
});
test("operation: yokluk→UNKNOWN (NEGATIVE DEĞİL, keyfi pencere yok)", () => {
  const o = resolveOperationOutcome({ predictionAt: PRED_AT, operationAfter: null });
  assert.equal(o.status, "UNKNOWN");
  assert.ok(o.limitations.includes("absence_not_negative"));
});

test("revenue: descriptive only (value var)", () => {
  const o = resolveRevenueOutcome({ value: 15000 });
  assert.equal(o.status, "POSITIVE"); assert.equal(o.value, 15000);
  assert.ok(o.limitations.includes("not_feature") && o.limitations.includes("not_causal"));
});
test("revenue: value yok→UNKNOWN", () => {
  assert.equal(resolveRevenueOutcome({ value: null }).status, "UNKNOWN");
});

/* ---------- B) Maturity ---------- */
test("maturity: geldi matured; bekliyor immature; iptal ikisi de değil", () => {
  assert.equal(isMatured(resolveAttendanceOutcome({ appointment: { id: 1, status: "geldi", date: "2026-08-01" } })), true);
  assert.equal(isImmature(resolveAttendanceOutcome({ appointment: { id: 1, status: "bekliyor", date: "2026-09-30" } })), true);
  const cancel = resolveAttendanceOutcome({ appointment: { id: 1, status: "iptal", date: "2026-08-01" } });
  assert.equal(isMatured(cancel), false); assert.equal(isImmature(cancel), false);
});

/* ---------- D) Evidence ---------- */
test("evidence: matured→VALID, leadTimeMs hesaplı", () => {
  const e = evFrom(resolveAttendanceOutcome({ appointment: { id: 5, status: "geldi", date: "2026-08-10" } }));
  assert.equal(e.quality, "VALID");
  assert.ok((e.leadTimeMs ?? 0) > 0);
  assert.equal(validateEvidence(e).ok, true);
});
test("evidence: pending→IMMATURE, leadTimeMs null", () => {
  const e = evFrom(resolveAttendanceOutcome({ appointment: { id: 5, status: "bekliyor", date: "2026-09-30" } }));
  assert.equal(e.quality, "IMMATURE"); assert.equal(e.leadTimeMs, null);
});
test("evidence: cancel→UNKNOWN", () => {
  const e = evFrom(resolveAttendanceOutcome({ appointment: { id: 5, status: "iptal", date: "2026-08-10" } }));
  assert.equal(e.quality, "UNKNOWN");
});
test("evidence: tenant 0 → INVALID", () => {
  const e = evFrom(resolveAttendanceOutcome({ appointment: { id: 5, status: "geldi", date: "2026-08-10" } }), decisionOf({ tenantId: 0 }));
  const v = validateEvidence(e);
  assert.equal(v.ok, false); assert.equal(v.quality, "INVALID");
});
test("evidence: provenance eksik → INVALID", () => {
  const e = evFrom(resolveAttendanceOutcome({ appointment: { id: 5, status: "geldi", date: "2026-08-10" } }));
  e.provenance.sourceService = null;
  assert.equal(validateEvidence(e).ok, false);
});
test("evidence: deterministik + idempotent evidenceId", () => {
  const o = resolveAttendanceOutcome({ appointment: { id: 5, status: "geldi", date: "2026-08-10" } });
  assert.equal(evFrom(o).evidenceId, evFrom(o).evidenceId);
  assert.equal(evFrom(o).evidenceId, makeEvidenceId(1, decisionOf().decisionId, "APPOINTMENT_ATTENDANCE", "2026-08-10"));
});
test("evidence: immature id 'immature' (uydurma timestamp yok)", () => {
  const e = evFrom(resolveAttendanceOutcome({ appointment: { id: 5, status: "bekliyor", date: "2026-09-30" } }));
  assert.ok(e.evidenceId.endsWith(":immature"));
});

/* ---------- E) Evidence metrics ---------- */
test("evidenceMetrics: sayımlar + dedup + outcome_by_type", () => {
  const good = evFrom(resolveAttendanceOutcome({ appointment: { id: 5, status: "geldi", date: "2026-08-10" } }));
  const pend = evFrom(resolveAttendanceOutcome({ appointment: { id: 6, status: "bekliyor", date: "2026-09-30" } }), decisionOf({ decisionId: "d2" }));
  const m = evidenceMetrics([good, good, pend]); // good iki kez → 1 duplicate
  assert.equal(m.evidence_candidates, 3);
  assert.equal(m.evidence_duplicates, 1);
  assert.equal(m.evidence_matured, 1);
  assert.equal(m.evidence_immature, 1);
  assert.equal(m.outcome_by_type.APPOINTMENT_ATTENDANCE, 2);
});

/* ---------- F) Evaluation ---------- */
test("evaluation: yetersiz → INSUFFICIENT, metrics null (0 değil)", () => {
  const recs = [evFrom(resolveAttendanceOutcome({ appointment: { id: 5, status: "gelmedi", date: "2026-08-10" } }))];
  const e = evaluateT3Evidence({ tenantId: 1, records: recs, protocolVersion: "fixed-lead-7d-v1" });
  assert.equal(e.status, "INSUFFICIENT_EVIDENCE");
  assert.equal(e.metrics, null);
  assert.equal(e.maturedCount, 1); assert.equal(e.positiveCount, 1);
  assert.ok(e.limitations.some((l) => l.includes("metrics_unavailable_not_zero")));
});
test("evaluation: eşik aşılınca EVALUATION_READY (metrics yine null; motor Python)", () => {
  const recs: EvidenceRecord[] = [];
  for (let i = 0; i < 80; i++) recs.push(evFrom(resolveAttendanceOutcome({ appointment: { id: 1000 + i, status: "geldi", date: "2026-08-10" } }), decisionOf({ decisionId: "a" + i })));
  for (let i = 0; i < 20; i++) recs.push(evFrom(resolveAttendanceOutcome({ appointment: { id: 2000 + i, status: "gelmedi", date: "2026-08-10" } }), decisionOf({ decisionId: "b" + i })));
  const e = evaluateT3Evidence({ tenantId: 1, records: recs, protocolVersion: "fixed-lead-7d-v1" });
  assert.equal(e.maturedCount, 100); assert.equal(e.positiveCount, 20);
  assert.equal(e.status, "EVALUATION_READY");
  assert.equal(e.metrics, null); // TS sahte metrik üretmez
  assert.ok(e.limitations.some((l) => l.includes("t3_evaluation.py")));
});
test("evaluation eşikleri: 100/20", () => {
  assert.equal(MIN_MATURED, 100); assert.equal(MIN_POSITIVE, 20);
});

/* ---------- INVARIANTS ---------- */
test("INV1: prediction ÖNCESİ olay outcome değil (context)", () => {
  assert.equal(resolveBookingOutcome({ predictionAt: PRED_AT, firstAppointmentAfter: { id: 1, date: "2026-07-01" } }).status, "UNKNOWN");
});
test("INV2: UNKNOWN asla NEGATIVE olmaz (iptal)", () => {
  assert.notEqual(resolveAttendanceOutcome({ appointment: { id: 1, status: "iptal", date: "2026-08-01" } }).status, "NEGATIVE");
});
test("INV3: IMMATURE gözlem olmadan MATURED olmaz", () => {
  assert.equal(isMatured(resolveAttendanceOutcome({ appointment: { id: 1, status: "bekliyor", date: "2026-09-30" } })), false);
});
test("INV4: cross-tenant kanıt evaluation'a girmez", () => {
  const t1 = evFrom(resolveAttendanceOutcome({ appointment: { id: 5, status: "gelmedi", date: "2026-08-10" } }), decisionOf({ tenantId: 1 }));
  const t2 = evFrom(resolveAttendanceOutcome({ appointment: { id: 6, status: "gelmedi", date: "2026-08-10" } }), decisionOf({ tenantId: 2, decisionId: "d2" }));
  const e = evaluateT3Evidence({ tenantId: 1, records: [t1, t2], protocolVersion: "v" });
  assert.equal(e.sampleCount, 1); assert.equal(e.positiveCount, 1);
});
test("INV5: provenance eksik → asla valid", () => {
  const e = evFrom(resolveAttendanceOutcome({ appointment: { id: 5, status: "geldi", date: "2026-08-10" } }));
  e.provenance.sourceService = null;
  assert.equal(validateEvidence(e).ok, false);
});
test("INV6: same input → same evidenceId", () => {
  const o = resolveAttendanceOutcome({ appointment: { id: 5, status: "geldi", date: "2026-08-10" } });
  assert.equal(evFrom(o).evidenceId, evFrom(o).evidenceId);
});
test("INV7: evidence'ta aksiyon alanı yok (T3 → no action)", () => {
  const e = evFrom(resolveAttendanceOutcome({ appointment: { id: 5, status: "geldi", date: "2026-08-10" } }));
  for (const k of ["action", "sms", "recall", "waitlist", "send", "mutation"]) assert.equal(Object.keys(e).includes(k), false);
});
test("INV8: revenue asla feature (limitation)", () => {
  assert.ok(resolveRevenueOutcome({ value: 100 }).limitations.includes("not_feature"));
});
test("INV9: operation association, causal DEĞİL", () => {
  assert.ok(resolveOperationOutcome({ predictionAt: PRED_AT, operationAfter: { id: 1, date: "2026-08-20" } }).limitations.includes("association_not_causal"));
});

/* ---------- STATIC ARCHITECTURE ---------- */
test("INV10/STATIC: evidence katmanı db/action/AI import etmez", () => {
  const forbidden = ["from \"drizzle", "next/", "openai", "anthropic", "transcribe", "/db\"", "/actions/",
    "recall", "waitlist", "notification", "sendSms", "sendWhatsApp", "updateAppointment"];
  for (const f of ["src/lib/ai/outcome.ts", "src/lib/ai/evidence.ts", "src/lib/ai/evaluation.ts"]) {
    const src = readFileSync(f, "utf8");
    const importLines = src.split("\n").filter((l) => /^\s*import\b/.test(l));
    for (const bad of forbidden) assert.ok(!importLines.some((l) => l.includes(bad)), `${f}: ${bad}`);
    for (const ai of ["OpenAI", "Anthropic"]) assert.ok(!src.includes(ai), `${f}: ${ai}`);
  }
});
