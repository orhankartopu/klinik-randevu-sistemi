/**
 * Faz "STT Readiness" INTEGRATION — throwaway PostgreSQL. Canlı DB KULLANMAZ.
 * Çalıştırma: pnpm test:integration
 */
import assert from "node:assert/strict";
import { test, before, beforeEach } from "node:test";
import { readFileSync } from "node:fs";
import { sql } from "drizzle-orm";
import { db } from "../src/lib/db";
import { getAiCallActionReadiness } from "../src/lib/ai/call-action/readiness";
import { recordWorkerStart, recordWorkerResult } from "../src/lib/ai/call-action/heartbeat";

before(async () => {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS treatments (id serial primary key, name text);
    CREATE TABLE IF NOT EXISTS patients (id serial primary key, full_name text, phone text, representative_id int, center_id int);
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
  await db.execute(sql`TRUNCATE call_ai_suggestions, call_logs, interviews, app_state RESTART IDENTITY CASCADE`);
  delete process.env.AI_CALL_ACTION_CRON_TOKEN;
  delete process.env.ANTHROPIC_API_KEY;
});

async function seedCall(over: Record<string, unknown> = {}) {
  const d = {
    transcript: null, ai_status: null, stt_error_code: null, call_result: "görüşüldü",
    duration_sec: 40, recording_url: "/api/recording/x.wav", patient_id: null,
    ageHours: 1, ...over,
  };
  await db.execute(sql`
    INSERT INTO call_logs (transcript, ai_status, stt_error_code, call_result, duration_sec, recording_url, patient_id, started_at, ai_processed_at)
    VALUES (${d.transcript as string | null}, ${d.ai_status as string | null}, ${d.stt_error_code as string | null},
            ${d.call_result as string}, ${d.duration_sec as number}, ${d.recording_url as string}, ${d.patient_id as number | null},
            now() - (${d.ageHours as number} * interval '1 hour'),
            ${d.transcript ? sql`now() - (${d.ageHours as number} * interval '1 hour')` : sql`NULL`})
  `);
}

test("hiç çağrı yok → STT 'unknown', worker 'not_scheduled', canEnableShadow=false", async () => {
  const r = await getAiCallActionReadiness();
  assert.equal(r.stt.status, "unknown");
  assert.equal(r.worker.status, "not_scheduled");
  assert.equal(r.readiness.canEnableShadow, false);
  assert.ok(r.readiness.blockers.includes("WORKER_NOT_SCHEDULED"));
});

test("MEVCUT CANLI SENARYO: çağrılar var, transkript yok, hepsi STT_INSUFFICIENT_QUOTA → STT 'blocked'", async () => {
  for (let i = 0; i < 5; i++) {
    await seedCall({ ai_status: "failed", stt_error_code: "STT_INSUFFICIENT_QUOTA", ageHours: 1 });
  }
  const r = await getAiCallActionReadiness();
  assert.equal(r.stt.status, "blocked");
  assert.equal(r.stt.transcriptsLast24h, 0);
  assert.equal(r.stt.callsLast24h, 5);
  assert.equal(r.stt.topErrorCode, "STT_INSUFFICIENT_QUOTA");
  assert.ok(r.readiness.blockers.includes("STT_NO_RECENT_TRANSCRIPTS"));
  assert.ok(r.readiness.blockers.includes("STT_INSUFFICIENT_QUOTA"));
  assert.equal(r.readiness.canEnableShadow, false);
});

test("yeterli sayıda başarılı transkript pencerede → STT 'healthy'", async () => {
  for (let i = 0; i < 5; i++) {
    await seedCall({ transcript: "gerçek gibi görünen ama sentetik test transkripti", ai_status: "done", ageHours: 0.2 });
  }
  const r = await getAiCallActionReadiness();
  assert.equal(r.stt.status, "healthy");
  assert.equal(r.stt.transcriptsLast24h, 5);
  assert.ok(!r.readiness.blockers.includes("STT_NO_RECENT_TRANSCRIPTS"));
});

test("worker heartbeat hiç yazılmadıysa 'not_scheduled'; runShadowGeneration sonrası güncellenir", async () => {
  const before1 = await getAiCallActionReadiness();
  assert.equal(before1.worker.status, "not_scheduled");
  assert.equal(before1.worker.lastRunAt, null);

  const now = new Date();
  await recordWorkerStart(now);
  await recordWorkerResult(now, { status: "completed", claimed: 3, completed: 2, failed: 1 });

  const after = await getAiCallActionReadiness();
  assert.notEqual(after.worker.lastRunAt, null);
  assert.equal(after.worker.status, "ready");
});

test("worker son turda 'failed' → readiness worker 'blocked' + WORKER_BLOCKED", async () => {
  const now = new Date();
  await recordWorkerStart(now);
  await recordWorkerResult(now, { status: "failed", claimed: 0, completed: 0, failed: 0 });
  const r = await getAiCallActionReadiness();
  assert.equal(r.worker.status, "blocked");
  assert.ok(r.readiness.blockers.includes("WORKER_BLOCKED"));
});

test("CRON_TOKEN/PROVIDER_CONFIG eksikse ilgili blocker'lar üretilir", async () => {
  const r = await getAiCallActionReadiness();
  assert.ok(r.readiness.blockers.includes("CRON_TOKEN_MISSING"));
  assert.ok(r.readiness.blockers.includes("PROVIDER_CONFIG_MISSING"));
});

test("retention gate onaylanmadıysa (mevcut gerçek durum) blocker listede", async () => {
  const r = await getAiCallActionReadiness();
  assert.ok(r.readiness.blockers.includes("RETENTION_GATE_NOT_DOCUMENTED"));
});

test("readiness çıktısı YALNIZ aggregate — hasta verisi/transcript/callLogId İÇERMEZ", async () => {
  await seedCall({ patient_id: 42, transcript: "Ahmet Yılmaz aradı, telefon 05551234567", ai_status: "done", ageHours: 0.1 });
  const r = await getAiCallActionReadiness();
  const json = JSON.stringify(r);
  assert.doesNotMatch(json, /Ahmet|Yılmaz|05551234567/);
  assert.ok(!("transcript" in JSON.parse(json)));
  assert.ok(!("callLogId" in JSON.parse(json)));
  assert.ok(!("patientId" in JSON.parse(json)));
});

test("SENTINEL sızıntı taraması: readiness çıktısında sentinel PII yok", async () => {
  const SENTINEL_NAME = "SENTINEL_HASTA_STT_2026";
  const SENTINEL_PHONE = "0555 202 60 81";
  const SENTINEL_EMAIL = "stt-sentinel@example.test";
  const SENTINEL_ID = "11111111110";
  const SENTINEL_ADDR = "SENTINEL ADRES STT";
  await seedCall({
    transcript: `${SENTINEL_NAME} aradı. Telefon: ${SENTINEL_PHONE}. E-posta: ${SENTINEL_EMAIL}. TC: ${SENTINEL_ID}. Adres: ${SENTINEL_ADDR}.`,
    ai_status: "done", ageHours: 0.1,
  });
  const r = await getAiCallActionReadiness();
  const json = JSON.stringify(r);
  for (const s of [SENTINEL_NAME, SENTINEL_PHONE, SENTINEL_EMAIL, SENTINEL_ID, SENTINEL_ADDR]) {
    assert.ok(!json.includes(s), `sentinel deger sizdi: ${s}`);
  }
});

test("call_ai_suggestions tablosu yokken bile readiness çökmez (SUGGESTIONS_TABLE_MISSING)", async () => {
  await db.execute(sql`DROP TABLE call_ai_suggestions CASCADE`);
  const r = await getAiCallActionReadiness();
  assert.ok(r.readiness.blockers.includes("SUGGESTIONS_TABLE_MISSING"));
  assert.equal(r.suggestions.createdLast24h, 0);
  // Sonraki testler icin tabloyu geri kur
  await db.execute(sql.raw(readFileSync("scripts/migrations/20260803_call_ai_suggestions.sql", "utf8")));
});
