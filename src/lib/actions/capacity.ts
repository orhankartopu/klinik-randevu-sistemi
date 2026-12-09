"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { aiReports } from "@/lib/db/schema";
import { requireAdmin } from "@/lib/auth";
import { analyzeCapacity } from "@/lib/ai/capacity";
import { getCapacityMetrics, capacityToText, CAPACITY_DAYS } from "@/lib/data/capacity";

/** Son dönem kapasite optimizasyon raporunu AI ile üretir (superadmin — erken erişim). */
export async function runCapacityAnalysis() {
  const session = await requireAdmin();
  if (session.role !== "superadmin") {
    return { error: "Bu özellik yalnızca süper admin panelinde." };
  }

  const metrics = await getCapacityMetrics(CAPACITY_DAYS);
  if (metrics.totalAppts < 20) {
    return { error: `Analiz için yeterli randevu yok (${metrics.totalAppts}).` };
  }

  let result;
  try {
    result = await analyzeCapacity(capacityToText(metrics));
  } catch (e) {
    return { error: `AI hatası: ${(e as Error).message}` };
  }

  await db.insert(aiReports).values({
    kind: "capacity",
    periodDays: CAPACITY_DAYS,
    content: result,
  });

  revalidatePath("/yonetim/kapasite");
  return { success: true, ...result };
}
