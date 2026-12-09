/**
 * Faz C + C.5 INTEGRATION — throwaway PostgreSQL. Canlı DB KULLANMAZ.
 * Çalıştırma: pnpm test:integration  (register.mjs → server-only shim, node_modules stub YOK)
 */
import assert from "node:assert/strict";
import { test, before, beforeEach, after } from "node:test";
import { readFileSync } from "node:fs";
import { sql } from "drizzle-orm";
import { db } from "../src/lib/db";
import { runShadowGeneration } from "../src/lib/ai/call-action/worker";
import { listShadowSuggestions, getSuggestionDetail } from "../src/lib/data/call-action-review";
import { ProviderError } from "../src/lib/ai/call-action/errors";
import type { ProviderCall } from "../src/lib/ai/call-action/anthropic";

// Deterministik: örnekleme %100, max-age sınırsız (özel testler override eder)
process.env.AI_CALL_ACTION_SHADOW_SAMPLE_PERCENT = "100";
process.env.AI_CALL_ACTION_SHADOW_MAX_AGE_HOURS = "100000";

const NOW = new Date("2026-08-03T09:00:00Z");
const validOut = () => ({
  summary: "Hasta hemoroid için aradı, fiyat sordu.", language: "tr",
  treatment: { value: "hemoroid", source: "explicit_transcript", confidence: 0.9 },
  conversationStatus: { value: "dusunuyor", confidence: 0.9 },
  objections: { primary: "fiyat", secondary: [], confidence: 0.9 },
  facts: { explicitAppointmentIntent: false, explicitCallbackRequest: true, requestedCallbackDate: "2026-08-06", requestedCallbackDateBasis: "explicit", wantsEarlierSlot: false, explicitRejection: false, wrongNumber: false },
  candidateAction: { type: "callback", requestedDate: "2026-08-06", priority: 1, playbookKey: null },
  confidence: { overall: 0.9, action: 0.85 }, evidence: [], reviewFlags: [],
});
const okProvider: ProviderCall = async () => ({ toolInput: validOut(), inputTokens: 800, outputTokens: 200 });
const failProvider: ProviderCall = async () => { throw new ProviderError("transient", "HTTP_503"); };
const LONG = "Merhaba hemoroid tedavisi için aradım fiyat ne kadar bilgi verir misiniz lütfen ".repeat(3);

before(async () => {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS patients (id serial primary key, full_name text, phone text, representative_id int, center_id int);
    CREATE TABLE IF NOT EXISTS treatments (id serial primary key, name text);
    CREATE TABLE IF NOT EXISTS users (id serial primary key, name text);
    CREATE TABLE IF NOT EXISTS call_logs (
      id serial primary key, patient_id int, transcript text, summary text,
      direction text default 'inbound', call_result text, duration_sec int,
      recording_url text, started_at timestamptz, ai_status text, ai_attempts int default 0,
      ai_processed_at timestamptz, stt_error_code varchar(40)
    );
    CREATE TABLE IF NOT EXISTS app_state (key varchar(64) primary key, value text);
    CREATE TABLE IF NOT EXISTS interviews (id serial primary key, patient_id int, note text, ai_generated boolean default false);
  `);
  await db.execute(sql.raw(readFileSync("scripts/migrations/20260803_call_ai_suggestions.sql", "utf8")));
});

beforeEach(async () => {
  process.env.AI_CALL_ACTION_SHADOW_SAMPLE_PERCENT = "100";
  process.env.AI_CALL_ACTION_SHADOW_MAX_AGE_HOURS = "100000";
  await db.execute(sql`TRUNCATE call_ai_suggestions, call_logs, interviews, app_state RESTART IDENTITY CASCADE`);
  await db.execute(sql`DELETE FROM treatments`);
  await db.execute(sql`INSERT INTO treatments (id, name) VALUES (12, 'Hemoroid')`);
  await db.execute(sql`INSERT INTO patients (id, full_name, phone) VALUES (1, 'Test Hasta', '5320000000') ON CONFLICT DO NOTHING`);
  await db.execute(sql`INSERT INTO app_state (key, value) VALUES ('ai_call_action_min_call_created_at', '2000-01-01T00:00:00Z')`);
});

// started_at = now() - ageHours saat (gerçek saatle max-age testi için göreli)
async function seedCall(ageHours = 1, over: Record<string, unknown> = {}) {
  const d = { transcript: LONG, call_result: "görüşüldü", ...over };
  const r = await db.execute(sql`INSERT INTO call_logs (patient_id, transcript, direction, call_result, started_at) VALUES (1, ${d.transcript as string}, 'inbound', ${d.call_result as string}, now() - (${ageHours} * interval '1 hour')) RETURNING id`);
  return (r.rows[0] as { id: number }).id;
}
const casCount = async () => Number((await db.execute(sql`SELECT count(*)::int c FROM call_ai_suggestions`)).rows[0]!.c);

test("mode off → no-op + watermark bile oluşmaz", async () => {
  await db.execute(sql`DELETE FROM app_state`);
  await seedCall();
  const r = await runShadowGeneration({ now: NOW, provider: okProvider, mode: "off" });
  assert.equal(r.claimed, 0);
  assert.equal(await casCount(), 0);
  assert.equal(Number((await db.execute(sql`SELECT count(*)::int c FROM app_state`)).rows[0]!.c), 0); // watermark yok
});

test("mode shadow → uygun çağrı completed", async () => {
  await seedCall();
  const r = await runShadowGeneration({ now: NOW, provider: okProvider, mode: "shadow" });
  assert.equal(r.claimed, 1); assert.equal(r.completed, 1);
  const row = (await db.execute(sql`SELECT generation_status, normalized_suggested_action, applied_action, reviewed_by, applied_by FROM call_ai_suggestions LIMIT 1`)).rows[0] as Record<string, unknown>;
  assert.equal(row.generation_status, "completed");
  assert.ok(row.normalized_suggested_action);
  assert.equal(row.applied_action, null); assert.equal(row.reviewed_by, null); assert.equal(row.applied_by, null);
});

test("LEGACY İZOLASYON: call_logs.summary/ai_status ve interviews korunur", async () => {
  const id = await seedCall();
  await db.execute(sql`UPDATE call_logs SET summary='LEGACY', ai_status='done' WHERE id=${id}`);
  await runShadowGeneration({ now: NOW, provider: okProvider, mode: "shadow" });
  const cl = (await db.execute(sql`SELECT summary, ai_status FROM call_logs WHERE id=${id}`)).rows[0] as Record<string, unknown>;
  assert.equal(cl.summary, "LEGACY"); assert.equal(cl.ai_status, "done");
  assert.equal(Number((await db.execute(sql`SELECT count(*)::int c FROM interviews`)).rows[0]!.c), 0);
});

test("watermark öncesi çağrı işlenmez", async () => {
  await db.execute(sql`UPDATE app_state SET value = now()::text WHERE key='ai_call_action_min_call_created_at'`);
  await seedCall(2); // watermark(now)'dan 2 saat önce
  assert.equal((await runShadowGeneration({ now: NOW, provider: okProvider, mode: "shadow" })).claimed, 0);
});

test("C.5 max-age: pencere dışı eski çağrı işlenmez", async () => {
  process.env.AI_CALL_ACTION_SHADOW_MAX_AGE_HOURS = "12";
  await seedCall(48); // 48 saat önce → 12s penceresi dışı
  assert.equal((await runShadowGeneration({ now: NOW, provider: okProvider, mode: "shadow" })).claimed, 0);
});

test("C.5 örnekleme percent 0 → hiç işlenmez", async () => {
  process.env.AI_CALL_ACTION_SHADOW_SAMPLE_PERCENT = "0";
  await seedCall();
  assert.equal((await runShadowGeneration({ now: NOW, provider: okProvider, mode: "shadow" })).claimed, 0);
});

test("transcript yok → işlenmez", async () => {
  await db.execute(sql`INSERT INTO call_logs (patient_id, transcript, call_result, started_at) VALUES (1, NULL, 'görüşüldü', now() - interval '1 hour')`);
  assert.equal((await runShadowGeneration({ now: NOW, provider: okProvider, mode: "shadow" })).claimed, 0);
});

test("çok kısa transcript → işlenmez", async () => {
  await seedCall(1, { transcript: "kısa" });
  assert.equal((await runShadowGeneration({ now: NOW, provider: okProvider, mode: "shadow" })).claimed, 0);
});

test("DEDUP: ikinci çalıştırma tekrar claim etmez", async () => {
  await seedCall();
  await runShadowGeneration({ now: NOW, provider: okProvider, mode: "shadow" });
  const r2 = await runShadowGeneration({ now: NOW, provider: okProvider, mode: "shadow" });
  assert.equal(r2.claimed, 0); assert.equal(await casCount(), 1);
});

test("provider hatası → failed; legacy korunur; retry başarılı", async () => {
  const id = await seedCall();
  await db.execute(sql`UPDATE call_logs SET summary='LEGACY', ai_status='done' WHERE id=${id}`);
  const r1 = await runShadowGeneration({ now: NOW, provider: failProvider, mode: "shadow" });
  assert.equal(r1.failed, 1);
  const row = (await db.execute(sql`SELECT generation_status, attempts FROM call_ai_suggestions LIMIT 1`)).rows[0] as Record<string, unknown>;
  assert.equal(row.generation_status, "failed"); assert.equal(Number(row.attempts), 1);
  assert.equal(((await db.execute(sql`SELECT summary FROM call_logs WHERE id=${id}`)).rows[0] as Record<string, unknown>).summary, "LEGACY");
  const r2 = await runShadowGeneration({ now: NOW, provider: okProvider, mode: "shadow" });
  assert.equal(r2.completed, 1); assert.equal(await casCount(), 1);
});

test("C.5 watermark ATOMİK: iki paralel ilk worker tek watermark + tek suggestion", async () => {
  await db.execute(sql`DELETE FROM app_state`);
  await seedCall();
  const [a, b] = await Promise.all([
    runShadowGeneration({ now: NOW, provider: okProvider, mode: "shadow" }),
    runShadowGeneration({ now: NOW, provider: okProvider, mode: "shadow" }),
  ]);
  const wm = Number((await db.execute(sql`SELECT count(*)::int c FROM app_state WHERE key='ai_call_action_min_call_created_at'`)).rows[0]!.c);
  assert.equal(wm, 1); // tek watermark
  assert.equal(a.completed + b.completed, 1); // çağrı yalnız BİR kez işlendi
  assert.equal(await casCount(), 1); // tek suggestion (partial-unique)
});

test("worker yanıtı yalnız aggregate — hasta alanı yok", async () => {
  await seedCall();
  const r = await runShadowGeneration({ now: NOW, provider: okProvider, mode: "shadow" });
  assert.deepEqual(Object.keys(r).sort(), ["capReached","claimed","completed","failed","invalid","mode","ok","retryExhausted","skipped"]);
});

test("C.5 review veri sızıntısı yok: transcript/raw liste ve detayda YOK", async () => {
  await seedCall();
  await runShadowGeneration({ now: NOW, provider: okProvider, mode: "shadow" });
  const { rows, total } = await listShadowSuggestions({}, 1, 25);
  assert.equal(total, 1);
  const k = Object.keys(rows[0]);
  assert.ok(!k.includes("transcript"), "liste transcript sızdırmamalı");
  assert.ok(!k.includes("rawStructuredOutput"), "liste raw sızdırmamalı");
  assert.ok(!k.includes("summary"), "liste özet göstermemeli");
  const d = await getSuggestionDetail(rows[0].id as number);
  const dk = Object.keys(d!);
  assert.ok(!dk.includes("transcript"));
  assert.ok(!dk.includes("rawStructuredOutput"));
});

after(async () => { await db.execute(sql`DROP TABLE IF EXISTS call_ai_suggestions, call_logs, interviews, app_state, patients, treatments, users CASCADE`); });
