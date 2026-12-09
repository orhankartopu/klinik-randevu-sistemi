/**
 * Phase 1.35 — EVIDENCE MATURATION invariants (unit, DB'siz).
 *   npx tsx --test tests/evidence-maturation.test.ts
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { planMaturation, matureEvidenceBatch, isMaturationWriteEnabled, maturationLimit,
  type ImmatureEvidenceRow, type CurrentAppointment } from "../src/lib/ai/evidence-maturation";
import type { SqlExecutor } from "../src/lib/ai/evidence-repository";

const DEC = "dec:1:t3:pred:694:REVIEW_REQUIRED:T3_NO_SHOW_RISK:appointment:286241:t3-serve-v2";
function row(over: Partial<ImmatureEvidenceRow> = {}): ImmatureEvidenceRow {
  return {
    id: 13, tenantId: 1, evidenceId: `ev:1:${DEC}:APPOINTMENT_ATTENDANCE:immature`,
    correlationId: "t3:pred:694", decisionId: DEC,
    signalIds: ["T3_NO_SHOW_RISK:appointment:286241:t3-serve-v2"], entityType: "appointment", entityId: 286241,
    predictionAt: "2026-09-03T00:00:00Z", sourceService: "t3-no-show", modelVersion: "t3-serve-v2", ...over,
  };
}
function appt(status: string, date: string, over: Partial<NonNullable<CurrentAppointment>> = {}): CurrentAppointment {
  return { id: 286241, tenantId: 1, status, date, ...over };
}
function mockExec(mode: "insert" | "conflict" = "insert") {
  const calls: { text: string; params?: unknown[] }[] = [];
  const exec: SqlExecutor = { async query(text, params) { calls.push({ text, params }); return /^INSERT/.test(text.trim()) ? { rows: mode === "insert" ? [{ id: 1 }] : [] } : { rows: [] }; } };
  return { exec, calls };
}

// --- classification ---
test("1. bekliyor → STILL_IMMATURE (write yok)", () => {
  const p = planMaturation(row(), appt("bekliyor", "2026-09-11"));
  assert.equal(p.outcome, "STILL_IMMATURE"); assert.equal(p.evidence, undefined);
});
test("2. geldi → MATURED / VALID / POSITIVE / ATTENDED, outcomeAt=date", () => {
  const p = planMaturation(row(), appt("geldi", "2026-09-11"));
  assert.equal(p.outcome, "MATURED");
  assert.equal(p.evidence!.quality, "VALID");
  assert.equal(p.evidence!.outcomeStatus, "POSITIVE");
  assert.equal(p.evidence!.outcomeFact, "ATTENDED");
  assert.equal(p.evidence!.outcomeAt, "2026-09-11");
});
test("3. gelmedi → MATURED / VALID / NEGATIVE / NO_SHOW", () => {
  const p = planMaturation(row(), appt("gelmedi", "2026-09-11"));
  assert.deepEqual([p.evidence!.quality, p.evidence!.outcomeStatus, p.evidence!.outcomeFact], ["VALID", "NEGATIVE", "NO_SHOW"]);
});
test("4. iptal → UNKNOWN_RESOLVED (outcomeAt null → id çakışır, distinct row yok)", () => {
  assert.equal(planMaturation(row(), appt("iptal", "2026-09-11")).outcome, "UNKNOWN_RESOLVED");
});
test("5. ulasilamadi → UNKNOWN_RESOLVED", () => {
  assert.equal(planMaturation(row(), appt("ulasilamadi", "2026-09-11")).outcome, "UNKNOWN_RESOLVED");
});
// --- identity + preservation ---
test("6. matured evidenceId ≠ immature evidenceId (§18)", () => {
  const p = planMaturation(row(), appt("geldi", "2026-09-11"));
  assert.notEqual(p.evidence!.evidenceId, row().evidenceId);
  assert.ok(p.evidence!.evidenceId.endsWith(":2026-09-11"));
});
test("7. original predictionAt / correlationId / decisionId / signalIds KORUNUR", () => {
  const p = planMaturation(row(), appt("geldi", "2026-09-11")).evidence!;
  assert.equal(p.predictionAt, "2026-09-03T00:00:00Z");
  assert.equal(p.correlationId, "t3:pred:694");
  assert.equal(p.decisionId, DEC);
  assert.deepEqual(p.signalIds, ["T3_NO_SHOW_RISK:appointment:286241:t3-serve-v2"]);
});
test("8. provenance KORUNUR (sourceService=t3-no-show, modelVersion=t3-serve-v2)", () => {
  const p = planMaturation(row(), appt("geldi", "2026-09-11")).evidence!;
  assert.equal(p.provenance.sourceService, "t3-no-show");
  assert.equal(p.provenance.modelVersion, "t3-serve-v2");
});
// --- tenant / entity / temporal ---
test("9. appointment yok → SKIPPED_MISSING_ENTITY", () => {
  assert.equal(planMaturation(row(), null).outcome, "SKIPPED_MISSING_ENTITY");
});
test("10. tenant mismatch (appt tenant=2) → TENANT_MISMATCH", () => {
  assert.equal(planMaturation(row(), appt("geldi", "2026-09-11", { tenantId: 2 })).outcome, "TENANT_MISMATCH");
});
test("11. row tenant<=0 → TENANT_MISMATCH (fail-closed)", () => {
  assert.equal(planMaturation(row({ tenantId: 0 }), appt("geldi", "2026-09-11", { tenantId: 0 })).outcome, "TENANT_MISMATCH");
});
test("12. negative lead: predictionAt > appointmentDate → NEGATIVE_LEAD", () => {
  assert.equal(planMaturation(row({ predictionAt: "2026-09-20T00:00:00Z" }), appt("geldi", "2026-09-11")).outcome, "NEGATIVE_LEAD");
});
// --- batch + idempotency ---
test("13. batch: geldi pair → matured=1 (INSERT ai_evidence + ON CONFLICT)", async () => {
  const { exec, calls } = mockExec("insert");
  const { metrics } = await matureEvidenceBatch(exec, [{ immature: row(), appointment: appt("geldi", "2026-09-11") }]);
  assert.equal(metrics.matured, 1);
  const ins = calls.find((c) => /^INSERT/.test(c.text.trim()))!;
  assert.match(ins.text, /INSERT INTO ai_evidence/);
  assert.match(ins.text, /ON CONFLICT \(tenant_id, evidence_id\) DO NOTHING/);
});
test("14. batch idempotency: conflict → duplicate=1, matured=0", async () => {
  const { exec } = mockExec("conflict");
  const { metrics } = await matureEvidenceBatch(exec, [{ immature: row(), appointment: appt("geldi", "2026-09-11") }]);
  assert.equal(metrics.matured, 0); assert.equal(metrics.duplicate, 1);
});
test("15. batch cap: 2 geldi, maxWrites=1 → matured=1, biri stillImmature (yazılmaz)", async () => {
  const { exec } = mockExec("insert");
  const { metrics } = await matureEvidenceBatch(exec, [
    { immature: row({ id: 1 }), appointment: appt("geldi", "2026-09-11") },
    { immature: row({ id: 2, decisionId: DEC + "x", evidenceId: `ev:1:${DEC}x:APPOINTMENT_ATTENDANCE:immature` }), appointment: appt("geldi", "2026-09-11") },
  ], { maxWrites: 1 });
  assert.equal(metrics.matured, 1);
});
test("16. batch bekliyor → stillImmature, INSERT yok", async () => {
  const { exec, calls } = mockExec("insert");
  const { metrics } = await matureEvidenceBatch(exec, [{ immature: row(), appointment: appt("bekliyor", "2026-09-11") }]);
  assert.equal(metrics.stillImmature, 1); assert.equal(metrics.matured, 0);
  assert.equal(calls.filter((c) => /^INSERT/.test(c.text.trim())).length, 0);
});
// --- flag ---
test("17. flag: isMaturationWriteEnabled yalnız '1'; maturationLimit parse", () => {
  const s = process.env.AI_EVIDENCE_MATURATION_WRITE, l = process.env.AI_EVIDENCE_MATURATION_LIMIT;
  try {
    delete process.env.AI_EVIDENCE_MATURATION_WRITE; assert.equal(isMaturationWriteEnabled(), false);
    process.env.AI_EVIDENCE_MATURATION_WRITE = "0"; assert.equal(isMaturationWriteEnabled(), false);
    process.env.AI_EVIDENCE_MATURATION_WRITE = "1"; assert.equal(isMaturationWriteEnabled(), true);
    process.env.AI_EVIDENCE_MATURATION_LIMIT = "5"; assert.equal(maturationLimit(), 5);
    delete process.env.AI_EVIDENCE_MATURATION_LIMIT; assert.equal(maturationLimit(), null);
  } finally {
    if (s === undefined) delete process.env.AI_EVIDENCE_MATURATION_WRITE; else process.env.AI_EVIDENCE_MATURATION_WRITE = s;
    if (l === undefined) delete process.env.AI_EVIDENCE_MATURATION_LIMIT; else process.env.AI_EVIDENCE_MATURATION_LIMIT = l;
  }
});
// --- static ---
test("18. STATIC: maturation action/LLM/STT/recall/waitlist IMPORT ETMEZ; UPDATE/DELETE yok", () => {
  const src = readFileSync(new URL("../src/lib/ai/evidence-maturation.ts", import.meta.url), "utf8");
  for (const bad of ["openai", "anthropic", "whisper", "twilio", "whatsapp", "apply-service", "applySuggestion", "\"./recalls", "\"./waitlist", "sms"]) {
    assert.ok(!new RegExp(`import[^\\n]*${bad}`, "i").test(src), `yasak import: ${bad}`);
  }
  assert.ok(!/UPDATE ai_evidence|DELETE FROM ai_evidence/i.test(src));
});
test("19. PII: matured evidence serialize phone/email/transcript içermez", () => {
  const p = planMaturation(row(), appt("gelmedi", "2026-09-11")).evidence!;
  const flat = JSON.stringify(p).toLowerCase();
  for (const bad of ["phone", "telefon", "@", "transcript", "isim", "surname"]) assert.ok(!flat.includes(bad));
});
