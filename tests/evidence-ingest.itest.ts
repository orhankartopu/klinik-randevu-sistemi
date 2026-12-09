/**
 * Phase 1.34B — RUNTIME EVIDENCE INGEST DB integration (throwaway PG; canlı DB KULLANMAZ).
 *   DATABASE_URL=<throwaway> npx tsx --tsconfig tests/tsconfig.itest.json --test tests/evidence-ingest.itest.ts
 */
import assert from "node:assert/strict";
import { test, before, after } from "node:test";
import { readFileSync } from "node:fs";
import { Pool } from "pg";
import { ingestT3Evidence, type T3EvidenceInput } from "../src/lib/ai/evidence-ingest";
import type { SqlExecutor } from "../src/lib/ai/evidence-repository";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const exec: SqlExecutor = { query: (t, p) => pool.query(t, p).then((r) => ({ rows: r.rows as Record<string, unknown>[] })) };
const NOW = "2026-09-05T06:00:00Z";
function inp(over: Partial<T3EvidenceInput> = {}): T3EvidenceInput {
  return {
    predictionId: 500, tenantId: 1, appointmentId: 282464, appointmentTenantId: 1,
    appointmentStatus: "bekliyor", appointmentDate: "2026-09-10", asOf: "2026-09-03T00:00:00Z",
    probability: 0.73, riskBand: "high", modelVersion: "t3-serve-v2", ...over,
  };
}
async function count(): Promise<number> {
  return Number((await pool.query("select count(*)::int c from ai_evidence")).rows[0].c);
}

before(async () => {
  await pool.query("DROP TABLE IF EXISTS ai_evidence");
  await pool.query(readFileSync("scripts/migrations/20260903_ai_evidence.sql", "utf8"));
});
after(async () => { await pool.end(); });

test("1. real insert: bekliyor → 1 IMMATURE row", async () => {
  await pool.query("TRUNCATE ai_evidence");
  const m = await ingestT3Evidence(exec, [inp({ predictionId: 1001 })], { now: NOW });
  assert.equal(m.inserted, 1);
  assert.equal(await count(), 1);
  const r = (await pool.query("select quality, outcome_status, outcome_at from ai_evidence")).rows[0];
  assert.equal(r.quality, "IMMATURE"); assert.equal(r.outcome_at, null);
});
test("2. idempotency: aynı input iki ingest → 1 row (2. duplicate)", async () => {
  await pool.query("TRUNCATE ai_evidence");
  const a = await ingestT3Evidence(exec, [inp({ predictionId: 1002 })], { now: NOW });
  const b = await ingestT3Evidence(exec, [inp({ predictionId: 1002 })], { now: NOW });
  assert.equal(a.inserted, 1); assert.equal(b.inserted, 0); assert.equal(b.duplicate, 1);
  assert.equal(await count(), 1);
});
test("3. cross-tenant: appointmentTenantId=2 → 0 row", async () => {
  await pool.query("TRUNCATE ai_evidence");
  const m = await ingestT3Evidence(exec, [inp({ predictionId: 1003, appointmentTenantId: 2 })], { now: NOW });
  assert.equal(m.tenantMismatch, 1); assert.equal(await count(), 0);
});
test("4. immature→matured: aynı prediction bekliyor sonra geldi → 2 ayrı row (history korunur)", async () => {
  await pool.query("TRUNCATE ai_evidence");
  await ingestT3Evidence(exec, [inp({ predictionId: 1004, appointmentStatus: "bekliyor", appointmentDate: "2026-09-10" })], { now: NOW });
  await ingestT3Evidence(exec, [inp({ predictionId: 1004, appointmentStatus: "geldi", appointmentDate: "2026-09-10" })], { now: NOW });
  assert.equal(await count(), 2);
  const q = (await pool.query("select quality from ai_evidence order by quality")).rows.map((r) => r.quality);
  assert.deepEqual(q, ["IMMATURE", "VALID"]);
});
test("5. cap: 3 input maxWrites=2 → 2 row", async () => {
  await pool.query("TRUNCATE ai_evidence");
  const m = await ingestT3Evidence(exec, [inp({ predictionId: 1 }), inp({ predictionId: 2 }), inp({ predictionId: 3 })], { now: NOW, maxWrites: 2 });
  assert.equal(m.inserted, 2); assert.equal(await count(), 2);
});
test("6. geldi/gelmedi persist: VALID + doğru fact", async () => {
  await pool.query("TRUNCATE ai_evidence");
  await ingestT3Evidence(exec, [
    inp({ predictionId: 2001, appointmentStatus: "geldi", appointmentDate: "2026-09-10" }),
    inp({ predictionId: 2002, appointmentStatus: "gelmedi", appointmentDate: "2026-09-10" }),
  ], { now: NOW });
  const rows = (await pool.query("select outcome_fact from ai_evidence order by outcome_fact")).rows.map((r) => r.outcome_fact);
  assert.deepEqual(rows, ["ATTENDED", "NO_SHOW"]);
});
test("7. row PII-free: provenance yalnız 4 teknik alan", async () => {
  await pool.query("TRUNCATE ai_evidence");
  await ingestT3Evidence(exec, [inp({ predictionId: 3001 })], { now: NOW });
  const prov = (await pool.query("select provenance from ai_evidence")).rows[0].provenance;
  assert.deepEqual(Object.keys(prov).sort(), ["modelVersion", "outcomeSourceEntityId", "outcomeSourceEntityType", "sourceService"]);
  const flat = JSON.stringify((await pool.query("select * from ai_evidence")).rows).toLowerCase();
  for (const bad of ["phone", "telefon", "transcript", "isim", "surname"]) assert.ok(!flat.includes(bad));
});
test("8. missing entity → 0 row", async () => {
  await pool.query("TRUNCATE ai_evidence");
  const m = await ingestT3Evidence(exec, [inp({ predictionId: 4001, appointmentTenantId: null, appointmentStatus: null, appointmentDate: null })], { now: NOW });
  assert.equal(m.missingEntity, 1); assert.equal(await count(), 0);
});
test("9. negative lead → 0 row", async () => {
  await pool.query("TRUNCATE ai_evidence");
  const m = await ingestT3Evidence(exec, [inp({ predictionId: 5001, asOf: "2026-09-20T00:00:00Z", appointmentStatus: "geldi", appointmentDate: "2026-09-10" })], { now: NOW });
  assert.equal(m.negativeLead, 1); assert.equal(await count(), 0);
});
test("10. reconciliation: inserted metric == db count; correlationId=t3:pred:<id>", async () => {
  await pool.query("TRUNCATE ai_evidence");
  const m = await ingestT3Evidence(exec, [inp({ predictionId: 6001 }), inp({ predictionId: 6002 })], { now: NOW });
  assert.equal(m.inserted, await count());
  const corr = (await pool.query("select correlation_id from ai_evidence order by correlation_id")).rows.map((r) => r.correlation_id);
  assert.deepEqual(corr, ["t3:pred:6001", "t3:pred:6002"]);
});
test("11. no other table: yalnız ai_evidence yazıldı (throwaway'de tek tablo)", async () => {
  const tabs = (await pool.query("select table_name from information_schema.tables where table_schema='public'")).rows.map((r) => r.table_name);
  assert.deepEqual(tabs, ["ai_evidence"]);
});
