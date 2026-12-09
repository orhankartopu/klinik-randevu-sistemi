/**
 * Phase 1.34B — RUNTIME EVIDENCE INGEST invariants (unit, DB'siz; mock SqlExecutor).
 * Flag/tenant/provenance/outcome/immature/matured/PII/idempotency/cap/timestamp/negative-lead.
 *   npx tsx --test tests/evidence-ingest.test.ts
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { ingestT3Evidence, isRuntimeEvidenceWriteEnabled, canaryLimit, type T3EvidenceInput } from "../src/lib/ai/evidence-ingest";
import type { SqlExecutor } from "../src/lib/ai/evidence-repository";

const NOW = "2026-09-05T06:00:00Z";
function inp(over: Partial<T3EvidenceInput> = {}): T3EvidenceInput {
  return {
    predictionId: 500, tenantId: 1, appointmentId: 282464, appointmentTenantId: 1,
    appointmentStatus: "bekliyor", appointmentDate: "2026-09-10", asOf: "2026-09-03T00:00:00Z",
    probability: 0.73, riskBand: "high", modelVersion: "t3-serve-v2", ...over,
  };
}
/** Mock: INSERT için configurable dönüş. Idempotency: gerçek evidence_id set'i ile conflict. */
function mockExec(mode: "insert" | "conflict" | "dedup" = "insert") {
  const calls: { text: string; params?: unknown[] }[] = [];
  const seen = new Set<string>();
  const exec: SqlExecutor = {
    async query(text, params) {
      calls.push({ text, params });
      if (/^INSERT/.test(text.trim())) {
        if (mode === "conflict") return { rows: [] };
        if (mode === "dedup") {
          const eid = String((params ?? [])[1]);
          if (seen.has(eid)) return { rows: [] };
          seen.add(eid);
          return { rows: [{ id: seen.size }] };
        }
        return { rows: [{ id: 1 }] };
      }
      return { rows: [] };
    },
  };
  return { exec, calls };
}

// A. adapter + B. repository
test("1. valid bekliyor → inserted=1, INSERT ai_evidence + ON CONFLICT kullanılır", async () => {
  const { exec, calls } = mockExec("insert");
  const m = await ingestT3Evidence(exec, [inp()], { now: NOW });
  assert.equal(m.inserted, 1);
  const ins = calls.find((c) => /^INSERT/.test(c.text.trim()))!;
  assert.match(ins.text, /INSERT INTO ai_evidence/);
  assert.match(ins.text, /ON CONFLICT \(tenant_id, evidence_id\) DO NOTHING/);
});
// O. timestamp + A. identity
test("2. predictionAt=asOf; correlationId=t3:pred:<id>; evidenceId deterministik", async () => {
  const { calls } = mockExec("insert");
  const { exec } = mockExec("insert");
  const c2 = mockExec("insert");
  await ingestT3Evidence(c2.exec, [inp({ predictionId: 777 })], { now: NOW });
  const p = c2.calls.find((c) => /^INSERT/.test(c.text.trim()))!.params!;
  assert.equal(p[3], "t3:pred:777");          // correlation_id
  assert.equal(p[8], "2026-09-03T00:00:00Z"); // prediction_at = asOf
  assert.ok(String(p[1]).includes("t3:pred:777")); // evidence_id decision embed
});
// C + M. idempotency / retry
test("3. idempotency: conflict → duplicate=1, inserted=0", async () => {
  const { exec } = mockExec("conflict");
  const m = await ingestT3Evidence(exec, [inp()], { now: NOW });
  assert.equal(m.inserted, 0); assert.equal(m.duplicate, 1);
});
test("4. retry: aynı input iki kez (dedup mock) → 1 insert + 1 duplicate", async () => {
  const { exec } = mockExec("dedup");
  const a = await ingestT3Evidence(exec, [inp()], { now: NOW });
  const b = await ingestT3Evidence(exec, [inp()], { now: NOW });
  assert.equal(a.inserted, 1); assert.equal(b.inserted, 0); assert.equal(b.duplicate, 1);
});
// D. tenant
test("5. cross-tenant: appointmentTenantId≠tenantId → tenantMismatch, INSERT yok", async () => {
  const { exec, calls } = mockExec("insert");
  const m = await ingestT3Evidence(exec, [inp({ appointmentTenantId: 2 })], { now: NOW });
  assert.equal(m.tenantMismatch, 1); assert.equal(m.inserted, 0);
  assert.equal(calls.filter((c) => /^INSERT/.test(c.text.trim())).length, 0);
});
test("6. tenantId<=0 → tenantMismatch (fail-closed), INSERT yok", async () => {
  const { exec } = mockExec("insert");
  const m = await ingestT3Evidence(exec, [inp({ tenantId: 0 })], { now: NOW });
  assert.equal(m.tenantMismatch, 1); assert.equal(m.inserted, 0);
});
test("7. missing entity: appointmentTenantId=null → missingEntity, UNKNOWN evidence YAZILMAZ", async () => {
  const { exec, calls } = mockExec("insert");
  const m = await ingestT3Evidence(exec, [inp({ appointmentTenantId: null, appointmentStatus: null, appointmentDate: null })], { now: NOW });
  assert.equal(m.missingEntity, 1); assert.equal(m.inserted, 0);
  assert.equal(calls.filter((c) => /^INSERT/.test(c.text.trim())).length, 0);
});
// N. cap
test("8. cap (canary): 3 input, maxWrites=2 → attempted=2", async () => {
  const { exec } = mockExec("insert");
  const m = await ingestT3Evidence(exec, [inp({ predictionId: 1 }), inp({ predictionId: 2 }), inp({ predictionId: 3 })], { now: NOW, maxWrites: 2 });
  assert.equal(m.attempted, 2); assert.equal(m.inserted, 2);
});
// E. provenance
test("9. provenance: sourceService=t3-no-show, modelVersion gerçek (params JSON)", async () => {
  const { exec, calls } = mockExec("insert");
  await ingestT3Evidence(exec, [inp({ modelVersion: "t3-serve-v2" })], { now: NOW });
  const prov = JSON.parse(String(calls.find((c) => /^INSERT/.test(c.text.trim()))!.params![16]));
  assert.equal(prov.sourceService, "t3-no-show");
  assert.equal(prov.modelVersion, "t3-serve-v2");
});
// I. PII
test("10. PII: INSERT params phone/email/transcript/isim içermez", async () => {
  const { exec, calls } = mockExec("insert");
  await ingestT3Evidence(exec, [inp()], { now: NOW });
  const flat = JSON.stringify(calls.find((c) => /^INSERT/.test(c.text.trim()))!.params).toLowerCase();
  for (const bad of ["phone", "telefon", "@", "transcript", "isim", "surname", "address", "adres", "email"]) {
    assert.ok(!flat.includes(bad), `PII sızıntısı: ${bad}`);
  }
});
// F/G/H. outcome mapping
test("11. outcome: bekliyor→IMMATURE (outcome_at null), geldi→VALID/ATTENDED, gelmedi→VALID/NO_SHOW", async () => {
  const grab = async (status: string, date: string) => {
    const { exec, calls } = mockExec("insert");
    await ingestT3Evidence(exec, [inp({ appointmentStatus: status, appointmentDate: date })], { now: NOW });
    const p = calls.find((c) => /^INSERT/.test(c.text.trim()))!.params!;
    return { status: p[10], fact: p[11], outcomeAt: p[12], quality: p[14] };
  };
  const im = await grab("bekliyor", "2026-09-10");
  assert.equal(im.quality, "IMMATURE"); assert.equal(im.outcomeAt, null);
  const pos = await grab("geldi", "2026-09-10");
  assert.deepEqual([pos.quality, pos.status, pos.fact], ["VALID", "POSITIVE", "ATTENDED"]);
  const neg = await grab("gelmedi", "2026-09-10");
  assert.deepEqual([neg.quality, neg.status, neg.fact], ["VALID", "NEGATIVE", "NO_SHOW"]);
});
test("12. iptal/ulasilamadi → UNKNOWN (NO_SHOW map edilmez) ama yazılır (append)", async () => {
  const { exec, calls } = mockExec("insert");
  const m = await ingestT3Evidence(exec, [inp({ appointmentStatus: "iptal", appointmentDate: "2026-09-10" })], { now: NOW });
  assert.equal(m.inserted, 1);
  assert.equal(calls.find((c) => /^INSERT/.test(c.text.trim()))!.params![14], "UNKNOWN");
});
// O. negative lead
test("13. negative lead: asOf > appointmentDate → negativeLead, INSERT yok, silent-correction YOK", async () => {
  const { exec, calls } = mockExec("insert");
  const m = await ingestT3Evidence(exec, [inp({ asOf: "2026-09-20T00:00:00Z", appointmentStatus: "geldi", appointmentDate: "2026-09-10" })], { now: NOW });
  assert.equal(m.negativeLead, 1); assert.equal(m.inserted, 0);
  assert.equal(calls.filter((c) => /^INSERT/.test(c.text.trim())).length, 0);
});
// K/L. flag
test("14. flag: SADECE '1' açar (fail-safe)", () => {
  const save = process.env.AI_EVIDENCE_RUNTIME_WRITE;
  try {
    delete process.env.AI_EVIDENCE_RUNTIME_WRITE; assert.equal(isRuntimeEvidenceWriteEnabled(), false);
    process.env.AI_EVIDENCE_RUNTIME_WRITE = "0"; assert.equal(isRuntimeEvidenceWriteEnabled(), false);
    process.env.AI_EVIDENCE_RUNTIME_WRITE = "true"; assert.equal(isRuntimeEvidenceWriteEnabled(), false);
    process.env.AI_EVIDENCE_RUNTIME_WRITE = "yes"; assert.equal(isRuntimeEvidenceWriteEnabled(), false);
    process.env.AI_EVIDENCE_RUNTIME_WRITE = "1"; assert.equal(isRuntimeEvidenceWriteEnabled(), true);
  } finally { if (save === undefined) delete process.env.AI_EVIDENCE_RUNTIME_WRITE; else process.env.AI_EVIDENCE_RUNTIME_WRITE = save; }
});
test("15. canaryLimit: '5'→5, unset→null, '0'→null, 'abc'→null", () => {
  const save = process.env.AI_EVIDENCE_CANARY_LIMIT;
  try {
    process.env.AI_EVIDENCE_CANARY_LIMIT = "5"; assert.equal(canaryLimit(), 5);
    delete process.env.AI_EVIDENCE_CANARY_LIMIT; assert.equal(canaryLimit(), null);
    process.env.AI_EVIDENCE_CANARY_LIMIT = "0"; assert.equal(canaryLimit(), null);
    process.env.AI_EVIDENCE_CANARY_LIMIT = "abc"; assert.equal(canaryLimit(), null);
  } finally { if (save === undefined) delete process.env.AI_EVIDENCE_CANARY_LIMIT; else process.env.AI_EVIDENCE_CANARY_LIMIT = save; }
});
// J. action/LLM isolation (static)
test("16. STATIC: evidence-ingest action/LLM/STT/recall/waitlist IMPORT ETMEZ", () => {
  const src = readFileSync(new URL("../src/lib/ai/evidence-ingest.ts", import.meta.url), "utf8");
  for (const bad of ["openai", "anthropic", "whisper", "twilio", "whatsapp", "apply-service", "applySuggestion", "\"./recalls", "\"./waitlist", "sms"]) {
    assert.ok(!new RegExp(`import[^\\n]*${bad}`, "i").test(src), `yasak import: ${bad}`);
  }
});
test("17. STATIC: ingest yalnız evidence-repository üzerinden yazar; UPDATE/DELETE yok", () => {
  const src = readFileSync(new URL("../src/lib/ai/evidence-ingest.ts", import.meta.url), "utf8");
  assert.ok(!/UPDATE |DELETE FROM/i.test(src), "ingest UPDATE/DELETE içermemeli");
  assert.match(src, /EvidenceRepository/);
});
// value/limitations sanity
test("18. value=null (revenue değil), signal_ids doldurulur, error=0", async () => {
  const { exec, calls } = mockExec("insert");
  const m = await ingestT3Evidence(exec, [inp()], { now: NOW });
  assert.equal(m.error, 0);
  const p = calls.find((c) => /^INSERT/.test(c.text.trim()))!.params!;
  assert.equal(p[15], null);                       // value
  assert.ok(String(p[5]).includes("T3_NO_SHOW_RISK")); // signal_ids
});
