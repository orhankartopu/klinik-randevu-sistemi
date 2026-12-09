/**
 * Readiness için SAF karar mantığı — DB'ye/env'e/"server-only"a bağımlı DEĞİL,
 * bu yüzden düz `pnpm test` (node:test, DB gerektirmez) ile unit test edilebilir.
 * DB erişimi gerektiren toplama (aggregate) sorguları `readiness.ts`'te.
 */
import { READINESS } from "./config";

export type SttStatus = "blocked" | "degraded" | "healthy" | "unknown";
export type WorkerStatus = "not_scheduled" | "ready" | "running" | "blocked";

export type SttAgg = {
  calls_24h: number;
  transcripts_24h: number;
  last_transcript_at: string | null;
  transcripts_window: number;
  attempts_window: number; // ai_status IS NOT NULL (STT denendi) — pencere içinde
  top_error_code: string | null;
};

export function deriveSttStatus(agg: SttAgg): SttStatus {
  if (agg.calls_24h === 0) return "unknown";
  if (agg.attempts_window === 0 && agg.transcripts_window === 0) {
    // Pencerede hiç deneme/başarı yok ama günlük çağrı var → muhtemelen tamamen durmuş.
    return agg.transcripts_24h === 0 ? "blocked" : "degraded";
  }
  const rate = agg.attempts_window > 0 ? agg.transcripts_window / agg.attempts_window : 0;
  if (agg.transcripts_window >= READINESS.minTranscriptCount && rate * 100 >= READINESS.minSttSuccessRatePercent) {
    return "healthy";
  }
  if (agg.transcripts_window === 0) return "blocked";
  return "degraded";
}

export type HeartbeatLike = { lastStartedAt: string | null; lastCompletedAt: string | null; lastStatus: string | null };

/** `nowMs` enjekte edilebilir (deterministik test). */
export function deriveWorkerStatus(hb: HeartbeatLike, nowMs: number = Date.now()): { status: WorkerStatus } {
  if (!hb.lastStartedAt) return { status: "not_scheduled" };
  if (hb.lastStatus === "failed") return { status: "blocked" };
  const startedMs = Date.parse(hb.lastStartedAt);
  const completedMs = hb.lastCompletedAt ? Date.parse(hb.lastCompletedAt) : null;
  const stillRunning = completedMs == null || completedMs < startedMs;
  if (stillRunning) {
    // Başladı ama bitmedi — makul süreden (worker maxDuration'ın ~2 katı) fazla açıksa
    // muhtemelen çökmüş/kesilmiş sayılır; kısa süredir açıksa gerçekten çalışıyordur.
    const ageMin = (nowMs - startedMs) / 60000;
    return { status: ageMin > 10 ? "blocked" : "running" };
  }
  return { status: "ready" };
}

export type BlockerInputs = {
  sttStatus: SttStatus;
  transcriptsWindow: number;
  attemptsWindow: number;
  topErrorCode: string | null;
  workerStatus: WorkerStatus;
  cronTokenPresent: boolean;
  suggestionsTableExists: boolean;
  providerConfigPresent: boolean;
  dailyCallCap: number;
  dailyCostCapUsd: number;
  retentionGateApproved: boolean;
};

/** canEnableShadow blocker listesi. Sıra deterministik (test/UI için sabit). */
export function computeBlockers(i: BlockerInputs): string[] {
  const blockers: string[] = [];
  if (i.transcriptsWindow < READINESS.minTranscriptCount) blockers.push("STT_NO_RECENT_TRANSCRIPTS");
  else if (i.attemptsWindow > 0 && (i.transcriptsWindow / i.attemptsWindow) * 100 < READINESS.minSttSuccessRatePercent) {
    blockers.push("STT_SUCCESS_RATE_LOW");
  }
  if (i.workerStatus === "not_scheduled") blockers.push("WORKER_NOT_SCHEDULED");
  if (i.workerStatus === "blocked") blockers.push("WORKER_BLOCKED");
  if (!i.cronTokenPresent) blockers.push("CRON_TOKEN_MISSING");
  if (!i.suggestionsTableExists) blockers.push("SUGGESTIONS_TABLE_MISSING");
  if (!i.providerConfigPresent) blockers.push("PROVIDER_CONFIG_MISSING");
  if (!(i.dailyCallCap > 0 && i.dailyCostCapUsd > 0)) blockers.push("DAILY_LIMITS_INVALID");
  if (!i.retentionGateApproved) blockers.push("RETENTION_GATE_NOT_DOCUMENTED");
  if (i.topErrorCode === "STT_INSUFFICIENT_QUOTA") blockers.push("STT_INSUFFICIENT_QUOTA");
  if (i.topErrorCode === "STT_AUTH_ERROR") blockers.push("STT_AUTH_ERROR");
  return blockers;
}
