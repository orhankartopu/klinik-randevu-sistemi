import "server-only";
import { sql, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { appState } from "@/lib/db/schema";
import { WATERMARK_KEYS } from "./config";

/**
 * Aktivasyon watermark: SHADOW ilk çalıştığında "şu andan sonrası" olarak kilitlenir →
 * 35.000+ eski çağrı OTOMATİK backfill EDİLMEZ. Yoksa oluşturur, varsa okur.
 * (Bu yalnız worker çalışınca — yani deploy sonrası cron ile — yazılır.)
 */
export async function getOrInitActivationWatermark(now: Date): Promise<string> {
  const [row] = await db
    .select({ value: appState.value })
    .from(appState)
    .where(eq(appState.key, WATERMARK_KEYS.minCallCreatedAt));
  if (row?.value) return row.value;
  const iso = now.toISOString();
  // idempotent init — yarışta ilk yazan kazanır
  await db
    .insert(appState)
    .values([
      { key: WATERMARK_KEYS.minCallCreatedAt, value: iso },
      { key: WATERMARK_KEYS.startedAt, value: iso },
    ])
    .onConflictDoNothing();
  const [again] = await db
    .select({ value: appState.value })
    .from(appState)
    .where(eq(appState.key, WATERMARK_KEYS.minCallCreatedAt));
  return again?.value ?? iso;
}

/** Son 24 saatte üretilen completed sayısı + tahmini maliyet (rolling günlük cap). */
export async function getRollingCounters(): Promise<{ completed: number; costUsd: number }> {
  const res = await db.execute(sql`
    SELECT count(*) FILTER (WHERE generation_status = 'completed')::int AS completed,
           coalesce(sum(estimated_cost_usd), 0)::float8 AS cost
    FROM call_ai_suggestions
    WHERE created_at >= now() - interval '24 hours'
  `);
  const rows = (res.rows ?? []) as Array<{ completed: number; cost: number }>;
  return { completed: Number(rows[0]?.completed ?? 0), costUsd: Number(rows[0]?.cost ?? 0) };
}
