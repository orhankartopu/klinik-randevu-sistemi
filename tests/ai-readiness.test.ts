import assert from "node:assert/strict";
import { test } from "node:test";
import { deriveSttStatus, deriveWorkerStatus, computeBlockers } from "../src/lib/ai/call-action/readiness-logic";
import type { BlockerInputs } from "../src/lib/ai/call-action/readiness-logic";

const baseBlockerInputs: BlockerInputs = {
  sttStatus: "healthy", transcriptsWindow: 5, attemptsWindow: 5, topErrorCode: null,
  workerStatus: "ready", cronTokenPresent: true, suggestionsTableExists: true,
  providerConfigPresent: true, dailyCallCap: 20, dailyCostCapUsd: 2, retentionGateApproved: true,
};

// ── deriveSttStatus ──────────────────────────────────────────────────────
test("gün içinde hiç çağrı yoksa STT durumu 'unknown'", () => {
  const s = deriveSttStatus({ calls_24h: 0, transcripts_24h: 0, last_transcript_at: null, transcripts_window: 0, attempts_window: 0, top_error_code: null });
  assert.equal(s, "unknown");
});

test("çağrı var ama pencerede hiç deneme/transkript yok → 'blocked' (mevcut senaryo: STT kredisi bitti)", () => {
  const s = deriveSttStatus({ calls_24h: 259, transcripts_24h: 0, last_transcript_at: null, transcripts_window: 0, attempts_window: 0, top_error_code: "STT_INSUFFICIENT_QUOTA" });
  assert.equal(s, "blocked");
});

test("eşik üstü başarı oranı ve yeterli sayı → 'healthy'", () => {
  const s = deriveSttStatus({ calls_24h: 100, transcripts_24h: 40, last_transcript_at: "2026-08-06T08:00:00Z", transcripts_window: 10, attempts_window: 10, top_error_code: null });
  assert.equal(s, "healthy");
});

test("bazı transkript var ama eşiğin altında → 'degraded'", () => {
  const s = deriveSttStatus({ calls_24h: 100, transcripts_24h: 40, last_transcript_at: "2026-08-06T08:00:00Z", transcripts_window: 1, attempts_window: 10, top_error_code: null });
  assert.equal(s, "degraded");
});

// ── deriveWorkerStatus ───────────────────────────────────────────────────
test("heartbeat hiç yoksa (cron hiç çalışmamış) → 'not_scheduled'", () => {
  const s = deriveWorkerStatus({ lastStartedAt: null, lastCompletedAt: null, lastStatus: null });
  assert.equal(s.status, "not_scheduled");
});

test("son durum 'failed' → 'blocked'", () => {
  const s = deriveWorkerStatus({ lastStartedAt: "2026-08-06T08:00:00Z", lastCompletedAt: "2026-08-06T08:01:00Z", lastStatus: "failed" });
  assert.equal(s.status, "blocked");
});

test("kısa süre önce başladı, henüz bitmedi → 'running'", () => {
  const now = Date.parse("2026-08-06T08:05:00Z");
  const s = deriveWorkerStatus({ lastStartedAt: "2026-08-06T08:03:00Z", lastCompletedAt: "2026-08-06T07:00:00Z", lastStatus: "completed" }, now);
  assert.equal(s.status, "running");
});

test("çok uzun süre önce başladı, hiç bitmedi → 'blocked' (muhtemelen çökmüş)", () => {
  const now = Date.parse("2026-08-06T09:00:00Z");
  const s = deriveWorkerStatus({ lastStartedAt: "2026-08-06T08:00:00Z", lastCompletedAt: null, lastStatus: "running" }, now);
  assert.equal(s.status, "blocked");
});

test("normal tamamlanmış son çalışma → 'ready'", () => {
  const now = Date.parse("2026-08-06T09:00:00Z");
  const s = deriveWorkerStatus({ lastStartedAt: "2026-08-06T08:00:00Z", lastCompletedAt: "2026-08-06T08:01:00Z", lastStatus: "completed" }, now);
  assert.equal(s.status, "ready");
});

// ── computeBlockers / canEnableShadow ────────────────────────────────────
test("her koşul sağlanınca blocker YOK (canEnableShadow=true)", () => {
  assert.deepEqual(computeBlockers(baseBlockerInputs), []);
});

test("yetersiz pencere-içi transkript → STT_NO_RECENT_TRANSCRIPTS", () => {
  const b = computeBlockers({ ...baseBlockerInputs, transcriptsWindow: 1, attemptsWindow: 1 });
  assert.ok(b.includes("STT_NO_RECENT_TRANSCRIPTS"));
});

test("worker hiç kurulmamış → WORKER_NOT_SCHEDULED", () => {
  const b = computeBlockers({ ...baseBlockerInputs, workerStatus: "not_scheduled" });
  assert.ok(b.includes("WORKER_NOT_SCHEDULED"));
});

test("cron token yok → CRON_TOKEN_MISSING", () => {
  const b = computeBlockers({ ...baseBlockerInputs, cronTokenPresent: false });
  assert.ok(b.includes("CRON_TOKEN_MISSING"));
});

test("retention gate onaylanmamış → RETENTION_GATE_NOT_DOCUMENTED (mevcut gerçek durum)", () => {
  const b = computeBlockers({ ...baseBlockerInputs, retentionGateApproved: false });
  assert.ok(b.includes("RETENTION_GATE_NOT_DOCUMENTED"));
});

test("en sık hata STT_INSUFFICIENT_QUOTA ise ayrıca o kod da blocker listesinde görünür", () => {
  const b = computeBlockers({ ...baseBlockerInputs, transcriptsWindow: 0, attemptsWindow: 0, topErrorCode: "STT_INSUFFICIENT_QUOTA" });
  assert.ok(b.includes("STT_INSUFFICIENT_QUOTA"));
  assert.ok(b.includes("STT_NO_RECENT_TRANSCRIPTS"));
});

test("mevcut canlı senaryo (259 çağrı, 0 transkript, kota bitmiş, cron hiç kurulmamış) → canEnableShadow=false ve doğru blocker seti", () => {
  const b = computeBlockers({
    sttStatus: "blocked", transcriptsWindow: 0, attemptsWindow: 0, topErrorCode: "STT_INSUFFICIENT_QUOTA",
    workerStatus: "not_scheduled", cronTokenPresent: true, suggestionsTableExists: true,
    providerConfigPresent: true, dailyCallCap: 20, dailyCostCapUsd: 2, retentionGateApproved: false,
  });
  assert.deepEqual(new Set(b), new Set([
    "STT_NO_RECENT_TRANSCRIPTS", "WORKER_NOT_SCHEDULED", "RETENTION_GATE_NOT_DOCUMENTED", "STT_INSUFFICIENT_QUOTA",
  ]));
});
