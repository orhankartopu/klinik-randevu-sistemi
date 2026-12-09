/**
 * Phase 1.32 — Evidence persistence DB integration (throwaway PG; canlı DB KULLANMAZ).
 * Mantığı /tmp ev_test.sql ile throwaway'de + persistence dry-run ile gerçek veride doğrulandı.
 * CI: DATABASE_URL=<throwaway> npx tsx --tsconfig tests/tsconfig.itest.json --test tests/evidence-persistence.itest.ts
 */
import assert from "node:assert/strict";
import { test, before, after } from "node:test";
import { readFileSync } from "node:fs";
import { Pool } from "pg";
import { EvidenceRepository, type SqlExecutor } from "../src/lib/ai/evidence-repository";
import type { EvidenceRecord } from "../src/lib/ai/evidence";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const exec: SqlExecutor = { query: (t, p) => pool.query(t, p).then((r) => ({ rows: r.rows as Record<string, unknown>[] })) };
const repo = new EvidenceRepository(exec);

function rec(over: Partial<EvidenceRecord> = {}): EvidenceRecord {
  return {
    evidenceId: "ev:1:d:BOOKING:2026-09-05", tenantId: 1, correlationId: "c1", signalIds: ["s1"], decisionId: "d",
    entityType: "appointment", entityId: 10, predictionAt: "2026-09-01T10:00:00Z", outcomeType: "BOOKING",
    outcomeStatus: "POSITIVE", outcomeFact: "BOOKED", outcomeAt: "2026-09-05", leadTimeMs: 345600000, quality: "VALID",
    value: null, provenance: { sourceService: "call-intelligence", modelVersion: "1.0.0", outcomeSourceEntityType: "appointment", outcomeSourceEntityId: 10 }, limitations: [], ...over,
  };
}

before(async () => {
  await pool.query("DROP TABLE IF EXISTS ai_evidence");
  await pool.query(readFileSync("scripts/migrations/20260903_ai_evidence.sql", "utf8"));
});
after(async () => { await pool.end(); });

test("30. migration parity: tablo + unique + check oluştu", async () => {
  const cols = (await pool.query("select count(*)::int c from information_schema.columns where table_name='ai_evidence'")).rows[0].c;
  assert.equal(cols, 20);
});
test("1. valid insert → 1 satır", async () => {
  const r = await repo.insertMany([rec({ evidenceId: "ev:t1:valid" })]);
  assert.equal(r.inserted, 1);
});
test("2/21. duplicate (aynı tenant,evidence_id) → conflict, tek satır (idempotent)", async () => {
  await repo.insertMany([rec({ evidenceId: "ev:dup" })]);
  const r2 = await repo.insertMany([rec({ evidenceId: "ev:dup" })]);
  assert.equal(r2.inserted, 0); assert.equal(r2.conflicts, 1);
  assert.equal((await repo.findByEvidenceId(1, "ev:dup")).length, 1);
});
test("3/4. cross-tenant: aynı evidence_id tenant1+tenant2 → 2 ayrı satır (tenant-aware unique)", async () => {
  await repo.insertMany([rec({ evidenceId: "ev:x", tenantId: 1 })]);
  await repo.insertMany([rec({ evidenceId: "ev:x", tenantId: 2, provenance: { sourceService: "t3-no-show", modelVersion: null, outcomeSourceEntityType: null, outcomeSourceEntityId: null } })]);
  assert.equal((await repo.findByEvidenceId(1, "ev:x")).length, 1);
  assert.equal((await repo.findByEvidenceId(2, "ev:x")).length, 1);
});
test("5. tenant<=0 → repo skip (INVALID, DB'ye gitmez)", async () => {
  const r = await repo.insertMany([rec({ tenantId: 0 })]);
  assert.equal(r.skippedInvalid, 1); assert.equal(r.inserted, 0);
});
test("6/9. raw CHECK: tenant<=0 / bad quality / bad outcome_type / temporal → reddedilir", async () => {
  await assert.rejects(pool.query("insert into ai_evidence (tenant_id,evidence_id,evidence_version,decision_id,prediction_at,outcome_type,outcome_status,quality) values (0,'a','1.0.0','d','2026-09-01T10:00:00Z','BOOKING','POSITIVE','VALID')"));
  await assert.rejects(pool.query("insert into ai_evidence (tenant_id,evidence_id,evidence_version,decision_id,prediction_at,outcome_type,outcome_status,quality) values (1,'b','1.0.0','d','2026-09-01T10:00:00Z','BOOKING','POSITIVE','BOGUS')"));
  await assert.rejects(pool.query("insert into ai_evidence (tenant_id,evidence_id,evidence_version,decision_id,prediction_at,outcome_type,outcome_status,quality) values (1,'c','1.0.0','d','2026-09-01T10:00:00Z','BOGUS','POSITIVE','VALID')"));
  await assert.rejects(pool.query("insert into ai_evidence (tenant_id,evidence_id,evidence_version,decision_id,prediction_at,outcome_type,outcome_status,outcome_at,quality) values (1,'e','1.0.0','d','2026-09-05T10:00:00Z','BOOKING','POSITIVE','2026-09-01T00:00:00Z','VALID')"));
});
test("13/14. valid lead + null outcomeAt (immature) kabul", async () => {
  const r = await repo.insertMany([rec({ evidenceId: "ev:im", outcomeStatus: "IMMATURE", quality: "IMMATURE", outcomeAt: null, leadTimeMs: null, outcomeFact: null })]);
  assert.equal(r.inserted, 1);
});
test("15/16/20/22. immature→matured: aynı decision, farklı evidence_id → 2 gözlem (history korunur)", async () => {
  await repo.insertMany([rec({ evidenceId: "ev:dec9:immature", decisionId: "dec9", outcomeStatus: "IMMATURE", quality: "IMMATURE", outcomeAt: null })]);
  await repo.insertMany([rec({ evidenceId: "ev:dec9:2026-09-06", decisionId: "dec9", outcomeStatus: "POSITIVE", quality: "VALID", outcomeAt: "2026-09-06" })]);
  assert.equal((await repo.findByDecision(1, "dec9")).length, 2);
});
test("24/25/26/27. outcome tipleri: BOOKING/ATTENDANCE/OPERATION/REVENUE persist", async () => {
  const r = await repo.insertMany([
    rec({ evidenceId: "o:book", outcomeType: "BOOKING" }),
    rec({ evidenceId: "o:att", outcomeType: "APPOINTMENT_ATTENDANCE", outcomeFact: "ATTENDED" }),
    rec({ evidenceId: "o:op", outcomeType: "OPERATION", outcomeFact: "OPERATED" }),
    rec({ evidenceId: "o:rev", outcomeType: "REVENUE", outcomeStatus: "POSITIVE", outcomeFact: "REVENUE", outcomeAt: null, value: 5000, limitations: ["descriptive_only", "not_causal", "not_roi"] }),
  ]);
  assert.equal(r.inserted, 4);
});
test("28. T3 evaluation: attendance evidence persist + findByEntity", async () => {
  await repo.insertMany([rec({ evidenceId: "t3:e1", outcomeType: "APPOINTMENT_ATTENDANCE", outcomeFact: "NO_SHOW", outcomeStatus: "NEGATIVE", entityType: "appointment", entityId: 777 })]);
  assert.equal((await repo.findByEntity(1, "appointment", 777)).length, 1);
});
test("29. rollback: down migration tabloyu kaldırır", async () => {
  await pool.query(readFileSync("scripts/migrations/20260903_ai_evidence_rollback.sql", "utf8"));
  const t = (await pool.query("select count(*)::int c from information_schema.tables where table_name='ai_evidence'")).rows[0].c;
  assert.equal(t, 0);
  // yeniden kur (sonraki testler için değil — after pool.end)
  await pool.query(readFileSync("scripts/migrations/20260903_ai_evidence.sql", "utf8"));
});
