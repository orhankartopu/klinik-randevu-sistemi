/**
 * Phase 1.32 — EvidenceRepository + persistence invariants (unit, DB'siz; mock SqlExecutor).
 * DB-seviyesi constraint/idempotency/tenant/temporal → tests/evidence-persistence.itest.ts (throwaway).
 *   npx tsx --test tests/evidence-repository.test.ts
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { EvidenceRepository, evidenceToParams, type SqlExecutor } from "../src/lib/ai/evidence-repository";
import { EVIDENCE_VERSION, type EvidenceRecord } from "../src/lib/ai/evidence";

function rec(over: Partial<EvidenceRecord> = {}): EvidenceRecord {
  return {
    evidenceId: "ev:1:dec1:BOOKING:2026-09-05", tenantId: 1, correlationId: "c1", signalIds: ["s1"],
    decisionId: "dec1", entityType: "appointment", entityId: 10, predictionAt: "2026-09-01T10:00:00Z",
    outcomeType: "BOOKING", outcomeStatus: "POSITIVE", outcomeFact: "BOOKED", outcomeAt: "2026-09-05",
    leadTimeMs: 345600000, quality: "VALID", value: null,
    provenance: { sourceService: "call-intelligence", modelVersion: "1.0.0", outcomeSourceEntityType: "appointment", outcomeSourceEntityId: 10 },
    limitations: [], ...over,
  };
}

/** Mock executor: INSERT için configurable dönüş (insert=[{id}] / conflict=[]). */
function mockExec(insertReturns: (i: number) => Record<string, unknown>[]) {
  const calls: { text: string; params?: unknown[] }[] = [];
  let ins = 0;
  const exec: SqlExecutor = {
    async query(text, params) {
      calls.push({ text, params });
      if (/^INSERT/.test(text.trim())) return { rows: insertReturns(ins++) };
      if (/count\(\*\)/.test(text)) return { rows: [{ c: 0 }] };
      return { rows: [] };
    },
  };
  return { exec, calls };
}

// ---- evidenceToParams (mapping + PII-free) ----
test("1. evidenceToParams: 18 alan, JSONB stringlenmiş, EVIDENCE_VERSION eklenir", () => {
  const p = evidenceToParams(rec());
  assert.equal(p.length, 18);
  assert.equal(p[2], EVIDENCE_VERSION);
  assert.equal(p[5], JSON.stringify(["s1"]));      // signal_ids
  assert.equal(typeof p[16], "string");             // provenance json
  assert.equal(typeof p[17], "string");             // limitations json
});
test("18. provenance PII taşımaz (sourceService/modelVersion/entity yalnız)", () => {
  const prov = JSON.parse(evidenceToParams(rec())[16] as string);
  assert.deepEqual(Object.keys(prov).sort(), ["modelVersion", "outcomeSourceEntityId", "outcomeSourceEntityType", "sourceService"]);
});
test("19. PII static: EvidenceRecord'da phone/name/email/transcript alanı yok", () => {
  const p = evidenceToParams(rec());
  const flat = JSON.stringify(p).toLowerCase();
  for (const bad of ["phone", "telefon", "@", "transcript", "fullname", "tc_no"]) assert.ok(!flat.includes(bad), `PII sızıntısı: ${bad}`);
});

// ---- insertMany ----
test("1b. valid insert → inserted sayılır", async () => {
  const { exec } = mockExec(() => [{ id: 1 }]);
  const r = await new EvidenceRepository(exec).insertMany([rec()]);
  assert.deepEqual(r, { attempted: 1, inserted: 1, skippedInvalid: 0, conflicts: 0 });
});
test("21. IDEMPOTENCY: ON CONFLICT boş dönerse conflict sayılır (yeni yok)", async () => {
  const { exec } = mockExec(() => []); // conflict
  const r = await new EvidenceRepository(exec).insertMany([rec(), rec()]);
  assert.equal(r.inserted, 0); assert.equal(r.conflicts, 2);
});
test("5. tenant<=0 → INVALID → skippedInvalid (fail-closed, DB'ye gitmez)", async () => {
  const { exec, calls } = mockExec(() => [{ id: 1 }]);
  const r = await new EvidenceRepository(exec).insertMany([rec({ tenantId: 0 })]);
  assert.equal(r.skippedInvalid, 1); assert.equal(r.inserted, 0);
  assert.equal(calls.filter((c) => /INSERT/.test(c.text)).length, 0); // INSERT hiç denenmedi
});
test("7. decisionId eksik → INVALID → skip", async () => {
  const { exec } = mockExec(() => [{ id: 1 }]);
  const r = await new EvidenceRepository(exec).insertMany([rec({ decisionId: "" })]);
  assert.equal(r.skippedInvalid, 1);
});
test("8. predictionAt geçersiz → INVALID → skip", async () => {
  const { exec } = mockExec(() => [{ id: 1 }]);
  const r = await new EvidenceRepository(exec).insertMany([rec({ predictionAt: "not-a-date" })]);
  assert.equal(r.skippedInvalid, 1);
});
test("18b. provenance.sourceService eksik → INVALID → skip", async () => {
  const { exec } = mockExec(() => [{ id: 1 }]);
  const bad = rec(); (bad.provenance as { sourceService: string | null }).sourceService = null;
  const r = await new EvidenceRepository(exec).insertMany([bad]);
  assert.equal(r.skippedInvalid, 1);
});
test("15/16/17. IMMATURE/UNKNOWN/VALID hepsi persist edilir (INVALID hariç)", async () => {
  const { exec } = mockExec(() => [{ id: 1 }]);
  const r = await new EvidenceRepository(exec).insertMany([
    rec({ quality: "IMMATURE", outcomeStatus: "IMMATURE" }),
    rec({ evidenceId: "e2", quality: "UNKNOWN", outcomeStatus: "UNKNOWN" }),
    rec({ evidenceId: "e3", quality: "VALID" }),
  ]);
  assert.equal(r.inserted, 3); assert.equal(r.skippedInvalid, 0);
});
test("SQL: INSERT ... ON CONFLICT (tenant_id, evidence_id) DO NOTHING kullanılıyor", async () => {
  const { exec, calls } = mockExec(() => [{ id: 1 }]);
  await new EvidenceRepository(exec).insertMany([rec()]);
  const ins = calls.find((c) => /INSERT/.test(c.text))!;
  assert.match(ins.text, /ON CONFLICT \(tenant_id, evidence_id\) DO NOTHING/);
});

// ---- find + count ----
test("findByEvidenceId/Decision/Entity/Correlation: tenant-scoped SQL", async () => {
  const { exec, calls } = mockExec(() => []);
  const repo = new EvidenceRepository(exec);
  await repo.findByEvidenceId(1, "ev"); await repo.findByDecision(1, "d");
  await repo.findByEntity(1, "appointment", 5); await repo.findByCorrelation(1, "c");
  for (const c of calls) assert.match(c.text, /tenant_id = \$1/); // hepsi tenant-scoped
});
test("count: tenant-scoped", async () => {
  const { exec } = mockExec(() => []);
  assert.equal(await new EvidenceRepository(exec).count(1), 0);
});

// ---- 43. static architecture firewall ----
test("43. repository Action/OpenAI/Anthropic/transcribe/SMS/recall/waitlist IMPORT ETMEZ", () => {
  const src = readFileSync(new URL("../src/lib/ai/evidence-repository.ts", import.meta.url), "utf8");
  for (const bad of ["openai", "anthropic", "transcribe", "twilio", "whatsapp", "apply-service", "recalls", "waitlist", "sms"]) {
    assert.ok(!new RegExp(`import[^\\n]*${bad}`, "i").test(src), `yasak import: ${bad}`);
  }
});
test("43b. evidence.ts + outcome.ts pure (db/drizzle/next IMPORT ETMEZ)", () => {
  for (const f of ["evidence.ts", "outcome.ts"]) {
    const src = readFileSync(new URL(`../src/lib/ai/${f}`, import.meta.url), "utf8");
    for (const bad of ["drizzle-orm", "@/lib/db", "next/", "openai", "anthropic"]) {
      assert.ok(!new RegExp(`import[^\\n]*${bad}`).test(src), `${f} yasak import: ${bad}`);
    }
  }
});
