"use server";

import { revalidatePath } from "next/cache";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { appState } from "@/lib/db/schema";
import { requireAdmin } from "@/lib/auth";
import { logActivity } from "@/lib/log";
import { AI_CALL_ACTION_MODE_KEY, FEATURE_MODES, type FeatureMode } from "@/lib/ai/call-action/config";

/**
 * Çağrı→Aksiyon otomasyon modunu değiştirir (yalnız süperadmin).
 * off = kapalı (cron çalışsa bile no-op) · shadow = sessiz üretim ·
 * review_only = kartta göster · active = tek-tık uygula.
 * Cron sürekli çalışır; bu toggle "sistemi aç/kapat" görevini görür.
 */
export async function setCallActionMode(mode: string) {
  const session = await requireAdmin();
  if (!(FEATURE_MODES as readonly string[]).includes(mode)) {
    return { error: "Geçersiz mod." };
  }
  const m = mode as FeatureMode;
  await db
    .insert(appState)
    .values({ key: AI_CALL_ACTION_MODE_KEY, value: m })
    .onConflictDoUpdate({ target: appState.key, set: { value: m } });
  await logActivity(session, null, "ai_call_action_mode", `Çağrı→Aksiyon modu: ${m}`);
  revalidatePath("/yonetim/ai-cagri-aksiyon");
  return { success: true, mode: m };
}
