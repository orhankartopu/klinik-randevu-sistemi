import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { appState } from "@/lib/db/schema";
import { AI_CALL_ACTION_MODE_KEY, DEFAULT_FEATURE_MODE, FEATURE_MODES } from "./config";
import type { FeatureMode } from "./config";

/**
 * Feature mode'u app_state'ten okur (runtime değiştirilebilir), yoksa env, yoksa off.
 * Yalnız bu YENİ Faz 1 katmanını kontrol eder; mevcut transkripsiyon/özet hattına dokunmaz.
 */
export async function getAiCallActionMode(): Promise<FeatureMode> {
  try {
    const [row] = await db
      .select({ value: appState.value })
      .from(appState)
      .where(eq(appState.key, AI_CALL_ACTION_MODE_KEY));
    const v = (row?.value ?? process.env.AI_CALL_ACTION_MODE ?? DEFAULT_FEATURE_MODE) as string;
    return (FEATURE_MODES as readonly string[]).includes(v) ? (v as FeatureMode) : DEFAULT_FEATURE_MODE;
  } catch {
    return DEFAULT_FEATURE_MODE;
  }
}

export const modeAllows = {
  /** shadow+ : arka planda üretim yapılabilir */
  generate: (m: FeatureMode) => m === "shadow" || m === "review_only" || m === "active",
  /** review_only+ : hasta detayında süperadmine kart gösterilir */
  showCard: (m: FeatureMode) => m === "review_only" || m === "active",
  /** active : veri değiştiren işlemler (uygula/düzelt/yok say/yeniden analiz) */
  mutate: (m: FeatureMode) => m === "active",
} as const;
