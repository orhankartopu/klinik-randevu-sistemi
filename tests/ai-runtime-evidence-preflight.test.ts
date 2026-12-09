/**
 * Phase 1.34A — RUNTIME EVIDENCE PREFLIGHT invariants (unit, DB'siz, salt pure-domain + statik).
 * Production runtime evidence write ÖNCESİ T3 → signal → decision → outcome → evidence zincirinin
 * identity/tenant/provenance/idempotency/safety koşullarını sabitler. HİÇBİR DB WRITE YOK.
 *   npx tsx --test tests/ai-runtime-evidence-preflight.test.ts
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { t3ToSignal, validateSignal, type UnifiedSignal } from "../src/lib/ai/signal";
import { decide } from "../src/lib/ai/decision-core";
import { resolveAttendanceOutcome } from "../src/lib/ai/outcome";
import { buildEvidence, makeEvidenceId, validateEvidence, EVIDENCE_VERSION, type EvidenceRecord } from "../src/lib/ai/evidence";
import type { T3Prediction } from "../src/lib/ml/inference/t3-model";

const PRED_AT = "2026-09-01T00:00:00Z";
const NOW = "2026-09-03T06:00:00Z";

function t3sig(over: Partial<{ tenantId: number; appointmentId: number; predId: number; prob: number; band: string; model: string | null }> = {}): UnifiedSignal {
  const o = { tenantId: 1, appointmentId: 282464, predId: 500, prob: 0.73, band: "high", model: "t3-serve-v2", ...over };
  return t3ToSignal(
    { probability: o.prob, riskBand: o.band as T3Prediction["riskBand"] } as T3Prediction,
    { tenantId: o.tenantId, appointmentId: o.appointmentId, correlationId: `t3:pred:${o.predId}`, modelVersion: o.model, availableAt: PRED_AT },
  );
}
function evidenceFor(status: string, apptDate: string | null, over = {}): EvidenceRecord {
  const sig = t3sig(over);
  const d = decide({ tenantId: sig.tenantId, signals: [sig], now: NOW });
  const outcome = resolveAttendanceOutcome({ appointment: { id: sig.entityId, status, date: apptDate ?? "" } });
  return buildEvidence({ decision: d, predictionAt: PRED_AT, outcome, sourceService: "t3-no-show", modelVersion: sig.modelVersion });
}

// 1. identity deterministic
test("1. evidenceId deterministic: aynı girdi → aynı id (buildEvidence + makeEvidenceId)", () => {
  const a = evidenceFor("geldi", "2026-09-05");
  const b = evidenceFor("geldi", "2026-09-05");
  assert.equal(a.evidenceId, b.evidenceId);
  const direct = makeEvidenceId(a.tenantId, a.decisionId, a.outcomeType, a.outcomeAt);
  assert.equal(a.evidenceId, direct);
});
// 2. collision: farklı prediction → farklı id
test("2. collision-free: farklı pred_id (correlation) → farklı evidenceId", () => {
  const a = evidenceFor("geldi", "2026-09-05", { predId: 500 });
  const b = evidenceFor("geldi", "2026-09-05", { predId: 501 });
  assert.notEqual(a.evidenceId, b.evidenceId);
});
// 3. tenant carried + fail-closed
test("3. tenant: evidence tenantId taşınır; tenant<=0 → validateEvidence INVALID", () => {
  const a = evidenceFor("geldi", "2026-09-05", { tenantId: 1 });
  assert.equal(a.tenantId, 1);
  const bad = { ...a, tenantId: 0 };
  assert.equal(validateEvidence(bad).ok, false);
});
// 4. cross-tenant signal decide'da reddedilir
test("4. cross-tenant: signal.tenant≠decision.tenant → NO_ACTION (fail-closed)", () => {
  const sig = t3sig({ tenantId: 2 });
  const d = decide({ tenantId: 1, signals: [sig], now: NOW });
  assert.equal(d.decisionType, "NO_ACTION");
  assert.ok(d.policyStatus.includes("REJECTED_TENANT"));
});
// 5. signal shape
test("5. t3ToSignal: value=probability, confidence=null, safety=SHADOW_EVIDENCE_ONLY", () => {
  const s = t3sig({ prob: 0.73 });
  assert.equal(s.value, 0.73);
  assert.equal(s.confidence, null);
  assert.equal(s.safety, "SHADOW_EVIDENCE_ONLY");
  assert.equal(s.sourceService, "t3-no-show");
});
// 6. signal validation fail-closed
test("6. validateSignal fail-closed: tenant<=0 reddedilir", () => {
  assert.equal(validateSignal(t3sig({ tenantId: 0 })).ok, false);
});
// 7. decision review-only, no action
test("7. decision: geçerli T3 → REVIEW_REQUIRED, reviewRequired=true, actionable alanı YOK", () => {
  const sig = t3sig();
  const d = decide({ tenantId: 1, signals: [sig], now: NOW });
  assert.equal(d.decisionType, "REVIEW_REQUIRED");
  assert.equal(d.reviewRequired, true);
  assert.equal("actionable" in d, false); // DecisionResult'ta actionable yok
});
// 8. outcome attendance semantics
test("8. resolveAttendanceOutcome: geldi/gelmedi/bekliyor/iptal/ulasilamadi semantiği", () => {
  const mk = (st: string) => resolveAttendanceOutcome({ appointment: { id: 1, status: st, date: "2026-09-05" } });
  assert.deepEqual([mk("geldi").status, mk("geldi").fact], ["POSITIVE", "ATTENDED"]);
  assert.deepEqual([mk("gelmedi").status, mk("gelmedi").fact], ["NEGATIVE", "NO_SHOW"]);
  assert.equal(mk("bekliyor").status, "IMMATURE");
  assert.equal(mk("iptal").status, "UNKNOWN");
  assert.equal(mk("ulasilamadi").status, "UNKNOWN");
});
// 9. UNKNOWN/IMMATURE ≠ NEGATIVE
test("9. iptal/ulasilamadi/bekliyor asla NEGATIVE değil", () => {
  for (const st of ["iptal", "ulasilamadi", "bekliyor"]) {
    assert.notEqual(resolveAttendanceOutcome({ appointment: { id: 1, status: st, date: "2026-09-05" } }).status, "NEGATIVE");
  }
});
// 10. provenance no PII
test("10. provenance: sourceService/modelVersion taşınır, PII yok", () => {
  const e = evidenceFor("geldi", "2026-09-05");
  assert.equal(e.provenance.sourceService, "t3-no-show");
  assert.equal(e.provenance.modelVersion, "t3-serve-v2");
  assert.deepEqual(Object.keys(e.provenance).sort(), ["modelVersion", "outcomeSourceEntityId", "outcomeSourceEntityType", "sourceService"]);
});
// 11. PII scan
test("11. PII: serialize edilmiş evidence phone/email/transcript/isim içermez", () => {
  const flat = JSON.stringify(evidenceFor("gelmedi", "2026-09-05")).toLowerCase();
  for (const bad of ["phone", "telefon", "@", "transcript", "tc_no", "isim", "surname", "address", "adres"]) {
    assert.ok(!flat.includes(bad), `PII sızıntısı: ${bad}`);
  }
});
// 12. immature identity suffix
test("12. immature: outcomeAt null → evidenceId ':immature' ile biter", () => {
  const e = evidenceFor("bekliyor", null);
  assert.equal(e.outcomeAt, null);
  assert.ok(e.evidenceId.endsWith(":immature"));
  assert.equal(e.quality, "IMMATURE");
});
// 13. immature vs matured farklı id (append-only)
test("13. immature→matured: aynı decision, farklı outcomeAt → farklı evidenceId (history korunur)", () => {
  const decId = "dec:1:t3:pred:500:REVIEW_REQUIRED:T3_NO_SHOW_RISK:appointment:1:t3-serve-v2";
  const idIm = makeEvidenceId(1, decId, "APPOINTMENT_ATTENDANCE", null);
  const idMat = makeEvidenceId(1, decId, "APPOINTMENT_ATTENDANCE", "2026-09-05");
  assert.notEqual(idIm, idMat);
  assert.ok(idIm.endsWith(":immature"));
});
// 14. lead time: negatif yok, null-safe
test("14. leadTimeMs: outcomeAt null → null; outcomeAt>predictionAt → pozitif", () => {
  assert.equal(evidenceFor("bekliyor", null).leadTimeMs, null);
  const e = evidenceFor("geldi", "2026-09-05");
  assert.ok(e.leadTimeMs !== null && e.leadTimeMs > 0);
});
// 15. evaluation parity: positive = NO_SHOW (Python eventual_outcome=1 ile aynı)
test("15. matured fact ∈ {ATTENDED,NO_SHOW}; positive T3 = NO_SHOW (forward monitor parity)", () => {
  assert.equal(evidenceFor("geldi", "2026-09-05").outcomeFact, "ATTENDED");
  assert.equal(evidenceFor("gelmedi", "2026-09-05").outcomeFact, "NO_SHOW");
});
// 16. no LLM/action imports in chain (static)
test("16. STATIC: chain dosyaları openai/anthropic/stt/action/recall/waitlist IMPORT ETMEZ", () => {
  const files = ["signal.ts", "signal-policy.ts", "decision-core.ts", "outcome.ts", "evidence.ts", "evidence-repository.ts"];
  for (const f of files) {
    const src = readFileSync(new URL(`../src/lib/ai/${f}`, import.meta.url), "utf8");
    for (const bad of ["openai", "anthropic", "whisper", "twilio", "whatsapp", "apply-service", "\"./recalls", "\"./waitlist"]) {
      assert.ok(!new RegExp(`import[^\\n]*${bad}`, "i").test(src), `${f} yasak import: ${bad}`);
    }
  }
});
// 17. repository yalnız ai_evidence yazar, UPDATE/DELETE yok (static)
test("17. STATIC: repository yalnız 'INSERT INTO ai_evidence ... ON CONFLICT (tenant_id, evidence_id)'; UPDATE/DELETE yok", () => {
  const src = readFileSync(new URL("../src/lib/ai/evidence-repository.ts", import.meta.url), "utf8");
  assert.match(src, /INSERT INTO ai_evidence/);
  assert.match(src, /ON CONFLICT \(tenant_id, evidence_id\) DO NOTHING/);
  assert.ok(!/UPDATE ai_evidence|DELETE FROM ai_evidence|INSERT INTO (?!ai_evidence)/.test(src), "repository başka tabloya yazmamalı / update-delete olmamalı");
});
// 18. evidence_version sabiti taşınır (contract)
test("18. EVIDENCE_VERSION sabit ve valid evidence VALID/IMMATURE/UNKNOWN quality üretir", () => {
  assert.equal(typeof EVIDENCE_VERSION, "string");
  assert.equal(evidenceFor("geldi", "2026-09-05").quality, "VALID");
  assert.equal(evidenceFor("bekliyor", null).quality, "IMMATURE");
  assert.equal(evidenceFor("iptal", null).quality, "UNKNOWN");
});
