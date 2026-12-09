import "server-only";
import { inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { appState } from "@/lib/db/schema";
import { WORKER_HEARTBEAT_KEYS } from "./config";

/**
 * AI worker heartbeat — PII/hasta içeriği İÇERMEZ (yalnız zaman damgası + sayaç).
 * `app_state` üzerinde saklanır (mevcut basit anahtar-değer deseni, `state.ts` watermark'ıyla
 * aynı tabloyu paylaşır). Readiness servisi bunu okuyarak worker'ın gerçekten çalışıp
 * çalışmadığını (cron kurulu mu, son çalışma ne zaman) gösterir.
 */
export type WorkerHeartbeatStatus = "running" | "completed" | "failed";
export type WorkerHeartbeat = {
  lastStartedAt: string | null;
  lastCompletedAt: string | null;
  lastStatus: WorkerHeartbeatStatus | null;
  lastClaimed: number | null;
  lastCompletedCount: number | null;
  lastFailedCount: number | null;
};

async function upsert(key: string, value: string): Promise<void> {
  await db.insert(appState).values({ key, value }).onConflictDoUpdate({ target: appState.key, set: { value } });
}

/** Worker turu başlarken çağrılır (claim'den ÖNCE). */
export async function recordWorkerStart(now: Date): Promise<void> {
  await upsert(WORKER_HEARTBEAT_KEYS.lastStartedAt, now.toISOString());
  await upsert(WORKER_HEARTBEAT_KEYS.lastStatus, "running");
}

/** Worker turu bitince (başarılı ya da hatalı) çağrılır. */
export async function recordWorkerResult(
  now: Date,
  result: { status: WorkerHeartbeatStatus; claimed: number; completed: number; failed: number },
): Promise<void> {
  await Promise.all([
    upsert(WORKER_HEARTBEAT_KEYS.lastCompletedAt, now.toISOString()),
    upsert(WORKER_HEARTBEAT_KEYS.lastStatus, result.status),
    upsert(WORKER_HEARTBEAT_KEYS.lastClaimed, String(result.claimed)),
    upsert(WORKER_HEARTBEAT_KEYS.lastCompletedCount, String(result.completed)),
    upsert(WORKER_HEARTBEAT_KEYS.lastFailedCount, String(result.failed)),
  ]);
}

/** Salt-okunur — readiness servisi ve süperadmin Health kartı için. */
export async function getWorkerHeartbeat(): Promise<WorkerHeartbeat> {
  const keys = Object.values(WORKER_HEARTBEAT_KEYS);
  const rows = await db.select({ key: appState.key, value: appState.value }).from(appState).where(inArray(appState.key, keys));
  const kv = new Map(rows.map((r) => [r.key, r.value]));
  const num = (k: string) => {
    const v = kv.get(k);
    return v != null && v !== "" ? Number(v) : null;
  };
  const status = kv.get(WORKER_HEARTBEAT_KEYS.lastStatus);
  return {
    lastStartedAt: kv.get(WORKER_HEARTBEAT_KEYS.lastStartedAt) ?? null,
    lastCompletedAt: kv.get(WORKER_HEARTBEAT_KEYS.lastCompletedAt) ?? null,
    lastStatus: status === "running" || status === "completed" || status === "failed" ? status : null,
    lastClaimed: num(WORKER_HEARTBEAT_KEYS.lastClaimed),
    lastCompletedCount: num(WORKER_HEARTBEAT_KEYS.lastCompletedCount),
    lastFailedCount: num(WORKER_HEARTBEAT_KEYS.lastFailedCount),
  };
}
