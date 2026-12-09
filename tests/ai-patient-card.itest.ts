/**
 * getPatientSuggestions IDOR/izolasyon INTEGRATION testi — throwaway PostgreSQL.
 * Hasta detayındaki mevcut Faz D/E kartının veri kaynağı (yeniden yazılmadı, doğrulandı).
 */
import assert from "node:assert/strict";
import { test, before, beforeEach } from "node:test";
import { readFileSync } from "node:fs";
import { sql } from "drizzle-orm";
import { db } from "../src/lib/db";
import { getPatientSuggestions } from "../src/lib/data/call-action-review";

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
  `);
  await db.execute(sql.raw(readFileSync("scripts/migrations/20260803_call_ai_suggestions.sql", "utf8")));
});

beforeEach(async () => {
  await db.execute(sql`TRUNCATE call_ai_suggestions, call_logs RESTART IDENTITY CASCADE`);
  await db.execute(sql`DELETE FROM patients`);
  await db.execute(sql`INSERT INTO patients (id, full_name) VALUES (101, 'Hasta A'), (102, 'Hasta B')`);
});

async function seedSuggestion(patientId: number, summary: string) {
  const [{ id: callId }] = (await db.execute(sql`
    INSERT INTO call_logs (patient_id, started_at) VALUES (${patientId}, now()) RETURNING id
  `)).rows as Array<{ id: number }>;
  await db.execute(sql`
    INSERT INTO call_ai_suggestions (call_log_id, patient_id, generation_status, review_status, summary)
    VALUES (${callId}, ${patientId}, 'completed', 'pending', ${summary})
  `);
}

test("bir hastanın önerileri YALNIZ o hastaya döner (başka hastaya sızmaz — IDOR koruması)", async () => {
  await seedSuggestion(101, "Hasta A özeti — gizli");
  await seedSuggestion(102, "Hasta B özeti — gizli");

  const forA = await getPatientSuggestions(101);
  assert.equal(forA.length, 1);
  assert.equal(forA[0].summary, "Hasta A özeti — gizli");

  const forB = await getPatientSuggestions(102);
  assert.equal(forB.length, 1);
  assert.equal(forB[0].summary, "Hasta B özeti — gizli");

  // Çapraz sızıntı yok: A'nın sonucunda B'nin özeti hiç geçmiyor
  assert.ok(!JSON.stringify(forA).includes("Hasta B"));
  assert.ok(!JSON.stringify(forB).includes("Hasta A"));
});

test("var olmayan/ilişkisiz hasta id'si için boş dizi döner (sahte id ile veri sızdırılamaz)", async () => {
  await seedSuggestion(101, "gizli özet");
  const forGhost = await getPatientSuggestions(999999);
  assert.deepEqual(forGhost, []);
});

test("superseded (eski versiyon) öneriler dönmez — yalnız güncel", async () => {
  await seedSuggestion(101, "eski");
  await db.execute(sql`UPDATE call_ai_suggestions SET superseded_at = now() WHERE patient_id = 101`);
  const rows = await getPatientSuggestions(101);
  assert.equal(rows.length, 0);
});
