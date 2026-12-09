/**
 * Faz D INTEGRATION — apply/edit/dismiss/reanalyze. Throwaway PG. Canlı DB KULLANMAZ.
 * Çalıştırma: pnpm test:integration
 */
import assert from "node:assert/strict";
import { test, before, beforeEach, after } from "node:test";
import { readFileSync } from "node:fs";
import { sql } from "drizzle-orm";
import { db } from "../src/lib/db";
import { applySuggestion, dismissSuggestion, reanalyzeSuggestion } from "../src/lib/ai/call-action/apply-service";
import { runShadowGeneration } from "../src/lib/ai/call-action/worker";
import type { ProviderCall } from "../src/lib/ai/call-action/anthropic";

process.env.AI_CALL_ACTION_SHADOW_SAMPLE_PERCENT = "100";
process.env.AI_CALL_ACTION_SHADOW_MAX_AGE_HOURS = "100000";

const NOW = new Date("2026-08-03T09:00:00Z");
const SA = { id: 1, name: "superadmin_test", email: "sa@t", role: "superadmin" as const, tenantId: 1, centerId: null, doctorId: null };
const REP = { id: 3, name: "temsilci_test", email: "r@t", role: "temsilci" as const, tenantId: 1, centerId: null, doctorId: null };
const NORM_CALLBACK = { gate: "draft", actionType: "callback", date: "2026-08-06", needsDate: false, priority: 1, treatmentId: 1, playbookKey: "price_objection_followup", safeNote: "Fiyat itirazi takibi", reviewFlags: [], policyNotes: [] };
const okProvider: ProviderCall = async () => ({ toolInput: {
  summary: "s", language: "tr", treatment: { value: "hemoroid", source: "explicit_transcript", confidence: 0.9 },
  conversationStatus: { value: "dusunuyor", confidence: 0.9 }, objections: { primary: "fiyat", secondary: [], confidence: 0.9 },
  facts: { explicitAppointmentIntent: false, explicitCallbackRequest: true, requestedCallbackDate: "2026-08-06", requestedCallbackDateBasis: "explicit", wantsEarlierSlot: false, explicitRejection: false, wrongNumber: false },
  candidateAction: { type: "callback", requestedDate: "2026-08-06", priority: 1, playbookKey: null },
  confidence: { overall: 0.9, action: 0.85 }, evidence: [], reviewFlags: [],
}, inputTokens: 100, outputTokens: 50 });

before(async () => {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS patients (id serial primary key, center_id int);
    CREATE TABLE IF NOT EXISTS treatments (id serial primary key, name text);
    CREATE TABLE IF NOT EXISTS users (id serial primary key, name text);
    CREATE TABLE IF NOT EXISTS call_logs (
      id serial primary key, patient_id int, transcript text, summary text,
      direction text default 'inbound', call_result text, duration_sec int,
      recording_url text, started_at timestamptz, ai_status text, ai_attempts int default 0,
      ai_processed_at timestamptz, stt_error_code varchar(40)
    );
    CREATE TABLE IF NOT EXISTS app_state (key varchar(64) primary key, value text);
    CREATE TABLE IF NOT EXISTS recalls (id serial primary key, patient_id int, recall_at date, status text default 'bekliyor', note text, representative_id int, center_id int, created_at timestamptz default now());
    CREATE TABLE IF NOT EXISTS waitlist (id serial primary key, patient_id int, treatment_id int, doctor_id int, preferred_type text default 'operasyon', earliest_date date, latest_date date, priority int default 0, note text, status text default 'bekliyor', representative_id int, center_id int, created_at timestamptz default now(), called_at timestamptz);
    CREATE TABLE IF NOT EXISTS activity_logs (id serial primary key, patient_id int, user_id int, user_name text, action text, detail text, out_of_shift boolean default false, created_at timestamptz default now());
  `);
  await db.execute(sql.raw(readFileSync("scripts/migrations/20260803_call_ai_suggestions.sql", "utf8")));
});

beforeEach(async () => {
  await db.execute(sql`TRUNCATE call_ai_suggestions, call_logs, recalls, waitlist, activity_logs, app_state RESTART IDENTITY CASCADE`);
  await db.execute(sql`DELETE FROM treatments; INSERT INTO treatments (id,name) VALUES (1,'Hemoroid')`);
  await db.execute(sql`INSERT INTO users (id,name) VALUES (1,'sa'),(3,'rep') ON CONFLICT DO NOTHING`);
  await db.execute(sql`INSERT INTO patients (id) VALUES (1) ON CONFLICT DO NOTHING`);
  await db.execute(sql`INSERT INTO call_logs (id,patient_id,transcript,call_result,started_at) VALUES (1,1,'uzun transkript hemoroid fiyat tekrar ara lutfen bilgi verin detayli aciklama uzun transkript hemoroid fiyat tekrar ara lutfen bilgi verin detayli aciklama','görüşüldü',now()-interval '1 hour')`);
  await db.execute(sql`INSERT INTO app_state (key,value) VALUES ('ai_call_action_min_call_created_at','2000-01-01T00:00:00Z')`);
});

async function seedCompleted(norm: Record<string, unknown> = NORM_CALLBACK) {
  const r = await db.execute(sql`INSERT INTO call_ai_suggestions
    (call_log_id, patient_id, generation_status, review_status, gate, normalized_suggested_action, created_at)
    VALUES (1, 1, 'completed', 'pending', 'draft', ${JSON.stringify(norm)}::jsonb, now()) RETURNING id`);
  return (r.rows[0] as { id: number }).id;
}
const count = async (t: string) => Number((await db.execute(sql.raw(`SELECT count(*)::int c FROM ${t}`))).rows[0]!.c);

test("apply callback → recall oluşur, applied_action AYRI, audit yazılır", async () => {
  const id = await seedCompleted();
  const r = await applySuggestion({ suggestionId: id, session: SA, mode: "active", now: NOW });
  assert.equal(r.ok, true);
  assert.equal(await count("recalls"), 1);
  const row = (await db.execute(sql`SELECT review_status, applied_action, applied_entity_type, applied_by, normalized_suggested_action FROM call_ai_suggestions WHERE id=${id}`)).rows[0] as Record<string, unknown>;
  assert.equal(row.review_status, "applied");
  assert.equal(row.applied_entity_type, "recall");
  assert.equal(row.applied_by, 1);
  assert.ok(row.applied_action); // uygulanan AYRI alanda
  assert.ok(row.normalized_suggested_action); // AI önerisi korunur
  assert.equal(await count("activity_logs"), 1);
});

test("IDEMPOTENCY: çift apply ikinci kez reddedilir, tek recall", async () => {
  const id = await seedCompleted();
  await applySuggestion({ suggestionId: id, session: SA, mode: "active", now: NOW });
  const r2 = await applySuggestion({ suggestionId: id, session: SA, mode: "active", now: NOW });
  assert.equal(r2.ok, false);
  assert.equal(await count("recalls"), 1);
});

test("apply waitlist → waitlist kaydı", async () => {
  const id = await seedCompleted({ ...NORM_CALLBACK, actionType: "waitlist", date: null, needsDate: false });
  const r = await applySuggestion({ suggestionId: id, session: SA, mode: "active", now: NOW });
  assert.equal(r.ok, true);
  assert.equal(await count("waitlist"), 1);
});

test("edit-and-apply: düzenlenmiş tarih uygulanır, ORİJİNAL öneri korunur", async () => {
  const id = await seedCompleted();
  const r = await applySuggestion({ suggestionId: id, session: SA, mode: "active", now: NOW, edited: { date: "2026-08-10", note: "duzenlendi" } });
  assert.equal(r.ok, true);
  const row = (await db.execute(sql`SELECT review_status, edited_before_apply, applied_action, normalized_suggested_action FROM call_ai_suggestions WHERE id=${id}`)).rows[0] as Record<string, unknown>;
  assert.equal(row.review_status, "edited_applied");
  assert.equal(row.edited_before_apply, true);
  assert.equal((row.applied_action as Record<string, unknown>).date, "2026-08-10"); // uygulanan
  assert.equal((row.normalized_suggested_action as Record<string, unknown>).date, "2026-08-06"); // orijinal DEĞİŞMEDİ
  const rc = (await db.execute(sql`SELECT recall_at FROM recalls LIMIT 1`)).rows[0] as Record<string, unknown>;
  assert.ok(String(rc.recall_at).startsWith("2026-08-10"));
});

test("dismiss: sebep saklanır, operasyonel kayıt YOK", async () => {
  const id = await seedCompleted();
  const r = await dismissSuggestion({ suggestionId: id, session: SA, mode: "active", reason: "yanlis_aksiyon", note: "not" });
  assert.equal(r.ok, true);
  const row = (await db.execute(sql`SELECT review_status, dismiss_reason FROM call_ai_suggestions WHERE id=${id}`)).rows[0] as Record<string, unknown>;
  assert.equal(row.review_status, "dismissed");
  assert.equal(row.dismiss_reason, "yanlis_aksiyon");
  assert.equal(await count("recalls"), 0);
});

test("reanalyze: supersede + worker yeni SÜRÜM üretir (eski ezilmez)", async () => {
  const id = await seedCompleted();
  const r = await reanalyzeSuggestion({ suggestionId: id, session: SA, mode: "active" });
  assert.equal(r.ok, true);
  const old = (await db.execute(sql`SELECT superseded_at FROM call_ai_suggestions WHERE id=${id}`)).rows[0] as Record<string, unknown>;
  assert.ok(old.superseded_at); // eski supersede
  await runShadowGeneration({ now: NOW, provider: okProvider, mode: "shadow" });
  const rows = (await db.execute(sql`SELECT generation_version, generation_status FROM call_ai_suggestions ORDER BY generation_version`)).rows as Array<Record<string, unknown>>;
  assert.equal(rows.length, 2); // eski + yeni (eski EZİLMEDİ)
  assert.equal(Number(rows[1].generation_version), 2);
});

test("ROL guard: superadmin olmayan reddedilir, değişiklik yok", async () => {
  const id = await seedCompleted();
  const r = await applySuggestion({ suggestionId: id, session: REP, mode: "active", now: NOW });
  assert.equal(r.ok, false);
  assert.equal(await count("recalls"), 0);
});

test("MODE guard: active olmayan reddedilir", async () => {
  const id = await seedCompleted();
  for (const mode of ["off", "shadow", "review_only"] as const) {
    const r = await applySuggestion({ suggestionId: id, session: SA, mode, now: NOW });
    assert.equal(r.ok, false);
  }
  assert.equal(await count("recalls"), 0);
});

test("appointment_draft/close_review: DOĞRUDAN kayıt oluşturmaz (ön-inceleme)", async () => {
  const id = await seedCompleted({ ...NORM_CALLBACK, actionType: "appointment_draft" });
  const r = await applySuggestion({ suggestionId: id, session: SA, mode: "active", now: NOW });
  assert.equal(r.ok, true);
  assert.equal(await count("recalls"), 0);
  assert.equal(await count("waitlist"), 0);
  const row = (await db.execute(sql`SELECT review_status, applied_entity_type FROM call_ai_suggestions WHERE id=${id}`)).rows[0] as Record<string, unknown>;
  assert.equal(row.review_status, "applied");
  assert.equal(row.applied_entity_type, null);
});

test("geçmiş tarih callback → reddedilir, recall yok", async () => {
  const id = await seedCompleted({ ...NORM_CALLBACK, date: "2026-07-01" });
  const r = await applySuggestion({ suggestionId: id, session: SA, mode: "active", now: NOW });
  assert.equal(r.ok, false);
  assert.equal(await count("recalls"), 0);
});

after(async () => { await db.execute(sql`DROP TABLE IF EXISTS call_ai_suggestions, call_logs, recalls, waitlist, activity_logs, app_state, patients, treatments, users CASCADE`); });
