import "server-only";
import { sql, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { appState } from "@/lib/db/schema";
import { READINESS, WORKER, RETENTION_GATE_APPROVED_AT_KEY, CRON_TOKEN_ENV } from "./config";
import type { FeatureMode } from "./config";
import { getAiCallActionMode } from "./mode";
import { getWorkerHeartbeat } from "./heartbeat";
import { getRollingCounters } from "./state";
import { deriveSttStatus, deriveWorkerStatus, computeBlockers } from "./readiness-logic";
import type { SttStatus, WorkerStatus, SttAgg } from "./readiness-logic";

export { deriveSttStatus, deriveWorkerStatus, computeBlockers };
export type { SttStatus, WorkerStatus, BlockerInputs, HeartbeatLike } from "./readiness-logic";

/**
 * AI Faz 1 Readiness — YALNIZ aggregate/teknik durum. Hasta verisi, transcript,
 * callLogId listesi, telefon/e-posta/isim İÇERMEZ (bkz. görev bölüm 4). Yalnız
 * süperadmin çağırmalı (guard çağıran tarafta — sayfa/route seviyesinde).
 * (Saf karar mantığı `readiness-logic.ts`'te — DB'siz unit test için ayrıldı.)
 */
export type AiCallActionReadiness = {
  mode: FeatureMode;
  stt: {
    status: SttStatus;
    lastSuccessfulTranscriptAt: string | null;
    callsLast24h: number;
    transcriptsLast24h: number;
    successRate: number; // 0..1
    topErrorCode: string | null;
  };
  worker: {
    status: WorkerStatus;
    lastRunAt: string | null;
    lastCompletedAt: string | null;
  };
  suggestions: {
    createdLast24h: number;
    completedLast24h: number;
    invalidLast24h: number;
    failedLast24h: number;
    lastSuggestionAt: string | null;
  };
  limits: {
    dailyCallCap: number;
    dailyCostCapUsd: number;
  };
  usageToday: {
    /** Rolling 24s — getRollingCounters() ile aynı tanım (worker'ın kendi cap kontrolü). */
    completed: number;
    costUsd: number;
  };
  readiness: {
    canEnableShadow: boolean;
    blockers: string[];
  };
};

async function getSttAggregate(windowMinutes: number): Promise<SttAgg> {
  const res = await db.execute(sql`
    WITH day AS (
      SELECT
        count(*)::int AS calls_24h,
        count(*) FILTER (WHERE transcript IS NOT NULL)::int AS transcripts_24h,
        max(ai_processed_at) FILTER (WHERE transcript IS NOT NULL) AS last_transcript_at
      FROM call_logs
      WHERE started_at >= now() - interval '24 hours'
    ),
    win AS (
      SELECT
        count(*) FILTER (WHERE transcript IS NOT NULL)::int AS transcripts_window,
        count(*) FILTER (WHERE ai_status IS NOT NULL)::int AS attempts_window
      FROM call_logs
      WHERE started_at >= now() - (${windowMinutes} * interval '1 minute')
    ),
    top_err AS (
      SELECT stt_error_code
      FROM call_logs
      WHERE stt_error_code IS NOT NULL AND started_at >= now() - interval '24 hours'
      GROUP BY stt_error_code
      ORDER BY count(*) DESC
      LIMIT 1
    )
    SELECT day.calls_24h, day.transcripts_24h, day.last_transcript_at,
           win.transcripts_window, win.attempts_window,
           (SELECT stt_error_code FROM top_err) AS top_error_code
    FROM day, win
  `);
  const row = (res.rows?.[0] ?? {}) as Partial<SttAgg>;
  return {
    calls_24h: Number(row.calls_24h ?? 0),
    transcripts_24h: Number(row.transcripts_24h ?? 0),
    last_transcript_at: (row.last_transcript_at as unknown as string) ?? null,
    transcripts_window: Number(row.transcripts_window ?? 0),
    attempts_window: Number(row.attempts_window ?? 0),
    top_error_code: row.top_error_code ?? null,
  };
}

type SuggestionAgg = { created: number; completed: number; invalid: number; failed: number; lastAt: string | null };

async function getSuggestionAggregate(): Promise<SuggestionAgg> {
  try {
    const res = await db.execute(sql`
      SELECT
        count(*)::int AS created,
        count(*) FILTER (WHERE generation_status = 'completed')::int AS completed,
        count(*) FILTER (WHERE generation_status = 'invalid_output')::int AS invalid,
        count(*) FILTER (WHERE generation_status IN ('failed','retry_exhausted'))::int AS failed,
        (SELECT max(created_at) FROM call_ai_suggestions) AS last_at
      FROM call_ai_suggestions
      WHERE created_at >= now() - interval '24 hours'
    `);
    const row = (res.rows?.[0] ?? {}) as { created?: number; completed?: number; invalid?: number; failed?: number; last_at?: string | null };
    return {
      created: Number(row.created ?? 0), completed: Number(row.completed ?? 0),
      invalid: Number(row.invalid ?? 0), failed: Number(row.failed ?? 0),
      lastAt: row.last_at ?? null,
    };
  } catch {
    // Tablo yoksa (migration henüz uygulanmadıysa) sessizce sıfır dön — çağıran
    // taraf ayrıca "SUGGESTIONS_TABLE_MISSING" blocker'ını başka bir kontrolle üretir.
    return { created: 0, completed: 0, invalid: 0, failed: 0, lastAt: null };
  }
}

async function suggestionsTableExists(): Promise<boolean> {
  try {
    await db.execute(sql`SELECT 1 FROM call_ai_suggestions LIMIT 0`);
    return true;
  } catch {
    return false;
  }
}

async function retentionGateApproved(): Promise<boolean> {
  const [row] = await db.select({ value: appState.value }).from(appState).where(eq(appState.key, RETENTION_GATE_APPROVED_AT_KEY));
  return !!row?.value;
}

/** getRollingCounters() call_ai_suggestions'i varsayar (worker'ın normal öncülü) —
 *  ama readiness tablo YOKKEN bile çalışabilmeli (tam olarak bunu teşhis eder). */
async function safeRollingCounters(): Promise<{ completed: number; costUsd: number }> {
  try {
    return await getRollingCounters();
  } catch {
    return { completed: 0, costUsd: 0 };
  }
}

export async function getAiCallActionReadiness(): Promise<AiCallActionReadiness> {
  const windowMinutes = READINESS.windowMinutes;
  const [mode, sttAgg, sugAgg, heartbeat, tableExists, retentionOk, usage] = await Promise.all([
    getAiCallActionMode(),
    getSttAggregate(windowMinutes),
    getSuggestionAggregate(),
    getWorkerHeartbeat(),
    suggestionsTableExists(),
    retentionGateApproved(),
    safeRollingCounters(),
  ]);

  const successRate = sttAgg.calls_24h > 0 ? sttAgg.transcripts_24h / sttAgg.calls_24h : 0;
  const sttStatus = deriveSttStatus(sttAgg);
  const worker = deriveWorkerStatus(heartbeat);

  const blockers = computeBlockers({
    sttStatus, transcriptsWindow: sttAgg.transcripts_window, attemptsWindow: sttAgg.attempts_window,
    topErrorCode: sttAgg.top_error_code, workerStatus: worker.status,
    cronTokenPresent: !!process.env[CRON_TOKEN_ENV], suggestionsTableExists: tableExists,
    providerConfigPresent: !!process.env.ANTHROPIC_API_KEY,
    dailyCallCap: WORKER.dailyCallCap, dailyCostCapUsd: WORKER.dailyCostCapUsd,
    retentionGateApproved: retentionOk,
  });

  return {
    mode,
    stt: {
      status: sttStatus,
      lastSuccessfulTranscriptAt: sttAgg.last_transcript_at,
      callsLast24h: sttAgg.calls_24h,
      transcriptsLast24h: sttAgg.transcripts_24h,
      successRate: Math.round(successRate * 1000) / 1000,
      topErrorCode: sttAgg.top_error_code,
    },
    worker: {
      status: worker.status,
      lastRunAt: heartbeat.lastStartedAt,
      lastCompletedAt: heartbeat.lastCompletedAt,
    },
    suggestions: {
      createdLast24h: sugAgg.created,
      completedLast24h: sugAgg.completed,
      invalidLast24h: sugAgg.invalid,
      failedLast24h: sugAgg.failed,
      lastSuggestionAt: sugAgg.lastAt,
    },
    limits: {
      dailyCallCap: WORKER.dailyCallCap,
      dailyCostCapUsd: WORKER.dailyCostCapUsd,
    },
    usageToday: {
      completed: usage.completed,
      costUsd: usage.costUsd,
    },
    readiness: {
      canEnableShadow: blockers.length === 0,
      blockers,
    },
  };
}
