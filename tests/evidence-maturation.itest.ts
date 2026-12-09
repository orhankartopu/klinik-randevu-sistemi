/**
 * Phase 1.35 — EVIDENCE MATURATION DB integration (throwaway PG; canlı DB KULLANMAZ).
 *   DATABASE_URL=<throwaway> npx tsx --tsconfig tests/tsconfig.itest.json --test tests/evidence-maturation.itest.ts
 */
import assert from "node:assert/strict";
import { test, before, after } from "node:test";
import { readFileSync } from "node:fs";
import { Pool } from "pg";
import { ingestT3Evidence, type T3EvidenceInput } from "../src/lib/ai/evidence-ingest";
import { matureEvidenceBatch, planMaturation, type ImmatureEvidenceRow, type CurrentAppointment } from "../src/lib/ai/evidence-maturation";
import type { SqlExecutor } from "../src/lib/ai/evidence-repository";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const exec: SqlExecutor = { query: (t, p) => pool.query(t, p).then((r) => ({ rows: r.rows as Record<string, unknown>[] })) };
const NOW = "2026-09-05T06:00:00Z";

function inpBekliyor(predId: number, apptId: number): T3EvidenceInput {
  return { predictionId: predId, tenantId: 1, appointmentId: apptId, appointmentTenantId: 1,
    appointmentStatus: "bekliyor", appointmentDate: "2026-09-11", asOf: "2026-09-03T00:00:00Z",
    probability: 0.7, riskBand: "high", modelVersion: "t3-serve-v2" };
}
async function count(): Promise<number> { return Number((await pool.query("select count(*)::int c from ai_evidence")).rows[0].c); }
/** DB'deki IMMATURE row → ImmatureEvidenceRow (runner ile aynı map). */
async function readImmature(predId: number): Promise<ImmatureEvidenceRow> {
  const r = (await pool.query(
    `select e.id, e.tenant_id, e.evidence_id, e.correlation_id, e.decision_id, e.signal_ids, e.entity_type, e.entity_id,
            e.prediction_at, e.provenance->>'sourceService' src, e.provenance->>'modelVersion' mv
     from ai_evidence e where e.correlation_id=$1 and e.quality='IMMATURE'`, [`t3:pred:${predId}`])).rows[0];
  return { id: Number(r.id), tenantId: Number(r.tenant_id), evidenceId: String(r.evidence_id),
    correlationId: r.correlation_id, decisionId: String(r.decision_id), signalIds: r.signal_ids as string[],
    entityType: r.entity_type, entityId: Number(r.entity_id), predictionAt: new Date(r.prediction_at).toISOString(),
    sourceService: r.src, modelVersion: r.mv };
}
const appt = (status: string, date = "2026-09-11", tenantId = 1, id = 286241): CurrentAppointment => ({ id, tenantId, status, date });

before(async () => {
  await pool.query("DROP TABLE IF EXISTS ai_evidence");
  await pool.query(readFileSync("scripts/migrations/20260903_ai_evidence.sql", "utf8"));
});
after(async () => { await pool.end(); });

test("1. lifecycle: bekliyor immature → still bekliyor → STILL_IMMATURE, count sabit", async () => {
  await pool.query("TRUNCATE ai_evidence");
  await ingestT3Evidence(exec, [inpBekliyor(1001, 286241)], { now: NOW });
  assert.equal(await count(), 1);
  const im = await readImmature(1001);
  const { metrics } = await matureEvidenceBatch(exec, [{ immature: im, appointment: appt("bekliyor") }]);
  assert.equal(metrics.stillImmature, 1); assert.equal(metrics.matured, 0);
  assert.equal(await count(), 1);
});
test("2. bekliyor → geldi: MATURED, count=2 (immature + VALID), id farklı", async () => {
  await pool.query("TRUNCATE ai_evidence");
  await ingestT3Evidence(exec, [inpBekliyor(1002, 286241)], { now: NOW });
  const im = await readImmature(1002);
  const { metrics, results } = await matureEvidenceBatch(exec, [{ immature: im, appointment: appt("geldi") }]);
  assert.equal(metrics.matured, 1);
  assert.equal(await count(), 2);
  assert.notEqual(results[0].newEvidenceId, im.evidenceId);
  const q = (await pool.query("select quality from ai_evidence order by quality")).rows.map((r) => r.quality);
  assert.deepEqual(q, ["IMMATURE", "VALID"]);
});
test("3. immature history KORUNUR (eski row aynen durur; UPDATE/DELETE yok)", async () => {
  await pool.query("TRUNCATE ai_evidence");
  await ingestT3Evidence(exec, [inpBekliyor(1003, 286241)], { now: NOW });
  const before = (await pool.query("select * from ai_evidence")).rows[0];
  const im = await readImmature(1003);
  await matureEvidenceBatch(exec, [{ immature: im, appointment: appt("geldi") }]);
  const after = (await pool.query("select * from ai_evidence where quality='IMMATURE'")).rows;
  assert.equal(after.length, 1);
  assert.equal(after[0].evidence_id, before.evidence_id);
  assert.equal(after[0].outcome_at, null);
});
test("4. bekliyor → gelmedi: VALID / NEGATIVE / NO_SHOW", async () => {
  await pool.query("TRUNCATE ai_evidence");
  await ingestT3Evidence(exec, [inpBekliyor(1004, 286241)], { now: NOW });
  await matureEvidenceBatch(exec, [{ immature: await readImmature(1004), appointment: appt("gelmedi") }]);
  const m = (await pool.query("select outcome_status, outcome_fact from ai_evidence where quality='VALID'")).rows[0];
  assert.deepEqual([m.outcome_status, m.outcome_fact], ["NEGATIVE", "NO_SHOW"]);
});
test("5. bekliyor → iptal: UNKNOWN_RESOLVED, yeni row YOK (count sabit)", async () => {
  await pool.query("TRUNCATE ai_evidence");
  await ingestT3Evidence(exec, [inpBekliyor(1005, 286241)], { now: NOW });
  const { metrics } = await matureEvidenceBatch(exec, [{ immature: await readImmature(1005), appointment: appt("iptal") }]);
  assert.equal(metrics.unknownResolved, 1); assert.equal(metrics.matured, 0);
  assert.equal(await count(), 1);
});
test("6. idempotency: geldi maturation iki kez → 1 matured row", async () => {
  await pool.query("TRUNCATE ai_evidence");
  await ingestT3Evidence(exec, [inpBekliyor(1006, 286241)], { now: NOW });
  const im = await readImmature(1006);
  const a = await matureEvidenceBatch(exec, [{ immature: im, appointment: appt("geldi") }]);
  const b = await matureEvidenceBatch(exec, [{ immature: im, appointment: appt("geldi") }]);
  assert.equal(a.metrics.matured, 1); assert.equal(b.metrics.matured, 0); assert.equal(b.metrics.duplicate, 1);
  assert.equal(await count(), 2);
});
test("7. replay: aynı batch 3 kez → en fazla 1 matured", async () => {
  await pool.query("TRUNCATE ai_evidence");
  await ingestT3Evidence(exec, [inpBekliyor(1007, 286241)], { now: NOW });
  const im = await readImmature(1007);
  for (let i = 0; i < 3; i++) await matureEvidenceBatch(exec, [{ immature: im, appointment: appt("geldi") }]);
  assert.equal(Number((await pool.query("select count(*)::int c from ai_evidence where quality='VALID'")).rows[0].c), 1);
});
test("8. tenant mismatch (appt tenant=2) → no write", async () => {
  await pool.query("TRUNCATE ai_evidence");
  await ingestT3Evidence(exec, [inpBekliyor(1008, 286241)], { now: NOW });
  const { metrics } = await matureEvidenceBatch(exec, [{ immature: await readImmature(1008), appointment: appt("geldi", "2026-09-11", 2) }]);
  assert.equal(metrics.tenantMismatch, 1); assert.equal(await count(), 1);
});
test("9. missing entity → no write", async () => {
  await pool.query("TRUNCATE ai_evidence");
  await ingestT3Evidence(exec, [inpBekliyor(1009, 286241)], { now: NOW });
  const { metrics } = await matureEvidenceBatch(exec, [{ immature: await readImmature(1009), appointment: null }]);
  assert.equal(metrics.missingEntity, 1); assert.equal(await count(), 1);
});
test("10. temporal: predictionAt > appt date → NEGATIVE_LEAD, no write", async () => {
  await pool.query("TRUNCATE ai_evidence");
  await ingestT3Evidence(exec, [inpBekliyor(1010, 286241)], { now: NOW });
  const im = await readImmature(1010); im.predictionAt = "2026-09-20T00:00:00Z";
  const { metrics } = await matureEvidenceBatch(exec, [{ immature: im, appointment: appt("geldi", "2026-09-11") }]);
  assert.equal(metrics.negativeLead, 1); assert.equal(await count(), 1);
});
test("11. provenance/model/signal/decision KORUNUR (matured DB row)", async () => {
  await pool.query("TRUNCATE ai_evidence");
  await ingestT3Evidence(exec, [inpBekliyor(1011, 286241)], { now: NOW });
  const im = await readImmature(1011);
  await matureEvidenceBatch(exec, [{ immature: im, appointment: appt("geldi") }]);
  const m = (await pool.query("select correlation_id, decision_id, signal_ids, provenance, prediction_at from ai_evidence where quality='VALID'")).rows[0];
  assert.equal(m.correlation_id, im.correlationId);
  assert.equal(m.decision_id, im.decisionId);
  assert.deepEqual(m.signal_ids, im.signalIds);
  assert.equal(m.provenance.modelVersion, "t3-serve-v2");
  assert.equal(m.provenance.sourceService, "t3-no-show");
  assert.equal(new Date(m.prediction_at).toISOString(), im.predictionAt);
});
test("12. matured PII-free", async () => {
  await pool.query("TRUNCATE ai_evidence");
  await ingestT3Evidence(exec, [inpBekliyor(1012, 286241)], { now: NOW });
  await matureEvidenceBatch(exec, [{ immature: await readImmature(1012), appointment: appt("gelmedi") }]);
  const flat = JSON.stringify((await pool.query("select * from ai_evidence where quality='VALID'")).rows).toLowerCase();
  for (const bad of ["phone", "telefon", "transcript", "isim", "surname"]) assert.ok(!flat.includes(bad));
});
test("13. cap: 2 geldi maxWrites=1 → 1 matured row", async () => {
  await pool.query("TRUNCATE ai_evidence");
  await ingestT3Evidence(exec, [inpBekliyor(1301, 286241), inpBekliyor(1302, 283684)], { now: NOW });
  const im1 = await readImmature(1301), im2 = await readImmature(1302);
  const { metrics } = await matureEvidenceBatch(exec, [
    { immature: im1, appointment: appt("geldi", "2026-09-11", 1, 286241) },
    { immature: im2, appointment: appt("geldi", "2026-09-11", 1, 283684) },
  ], { maxWrites: 1 });
  assert.equal(metrics.matured, 1);
  assert.equal(Number((await pool.query("select count(*)::int c from ai_evidence where quality='VALID'")).rows[0].c), 1);
});
test("14. reconciliation: matured correlation == immature correlation", async () => {
  await pool.query("TRUNCATE ai_evidence");
  await ingestT3Evidence(exec, [inpBekliyor(1014, 286241)], { now: NOW });
  const im = await readImmature(1014);
  const { results } = await matureEvidenceBatch(exec, [{ immature: im, appointment: appt("geldi") }]);
  const matured = (await pool.query("select correlation_id from ai_evidence where quality='VALID'")).rows[0];
  assert.equal(matured.correlation_id, im.correlationId);
  assert.equal(results[0].outcome, "MATURED");
});
test("15. no other table: yalnız ai_evidence (throwaway tek tablo)", async () => {
  const tabs = (await pool.query("select table_name from information_schema.tables where table_schema='public'")).rows.map((r) => r.table_name);
  assert.deepEqual(tabs, ["ai_evidence"]);
});
