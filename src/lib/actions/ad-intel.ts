"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { aiReports } from "@/lib/db/schema";
import { requireAdmin } from "@/lib/auth";
import { analyzeAds } from "@/lib/ai/ad-intel";
import { getAdIntelData, adToText, AD_DAYS } from "@/lib/data/ad-intel";

/** Reklam performans analizini AI (20 yıllık sağlık reklamcısı) ile üretir (superadmin). */
export async function runAdAnalysis() {
  const session = await requireAdmin();
  if (session.role !== "superadmin" && session.role !== "admin") {
    return { error: "Bu özellik yalnızca süper admin panelinde." };
  }

  const data = await getAdIntelData(AD_DAYS);
  if (!data.hasData) {
    return { error: "Henüz reklam verisi yok (Google Ads Script'in çalışmasını bekleyin)." };
  }

  let result;
  try {
    result = await analyzeAds(adToText(data));
  } catch (e) {
    return { error: `AI hatası: ${(e as Error).message}` };
  }

  await db.insert(aiReports).values({ kind: "ad", periodDays: AD_DAYS, content: result, tenantId: session.tenantId });
  revalidatePath("/yonetim/reklam");
  return { success: true, ...result };
}
