"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { aiReports } from "@/lib/db/schema";
import { requireAdmin } from "@/lib/auth";
import { analyzeCallInsights } from "@/lib/ai/call-insights";
import { getCallSummariesForAI, getCallInsights } from "@/lib/data/call-insights";

/** Çağrı özetlerinden AI içgörü raporunu üretir + saklar (superadmin). */
export async function runCallInsights() {
  const session = await requireAdmin();
  if (session.role !== "superadmin" && session.role !== "admin") {
    return { error: "Bu özellik yalnızca süper admin panelinde." };
  }

  const [summaries, view] = await Promise.all([getCallSummariesForAI(200), getCallInsights()]);
  if (summaries.length < 10) {
    return { error: `Analiz için yeterli çağrı özeti yok (${summaries.length}).` };
  }

  let result;
  try {
    result = await analyzeCallInsights(summaries, {
      total: view.metrics.totalAnalyzed,
      booked: view.metrics.outcome.booked,
      lost: view.metrics.outcome.lost,
    });
  } catch (e) {
    return { error: `AI hatası: ${(e as Error).message}` };
  }

  await db.insert(aiReports).values({ kind: "call_insights", periodDays: 0, content: result, tenantId: session.tenantId });
  revalidatePath("/yonetim/cagri-icgoruleri");
  return { success: true };
}
