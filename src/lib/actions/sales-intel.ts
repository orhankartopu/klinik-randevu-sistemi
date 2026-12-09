"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { aiReports } from "@/lib/db/schema";
import { requireAdmin } from "@/lib/auth";
import { analyzeSales } from "@/lib/ai/sales-intel";
import { getSalesSummaries, SALES_DAYS } from "@/lib/data/sales-intel";
import { sql } from "drizzle-orm";
import { callLogs } from "@/lib/db/schema";

/** Son dönem satış zekâsı raporunu AI ile üretir (superadmin). */
export async function runSalesAnalysis() {
  const session = await requireAdmin();
  if (session.role !== "superadmin" && session.role !== "admin") {
    return { error: "Bu özellik yalnızca süper admin panelinde." };
  }

  const summaries = await getSalesSummaries(SALES_DAYS, 250);
  if (summaries.length < 10) {
    return { error: `Analiz için yeterli görüşme özeti yok (${summaries.length}).` };
  }

  const [m] = await db
    .select({
      g: sql<number>`count(*) filter (where ${callLogs.callResult} = 'görüşüldü')::int`,
      u: sql<number>`count(*) filter (where ${callLogs.callResult} = 'ulaşılamadı')::int`,
    })
    .from(callLogs)
    .where(sql`${callLogs.startedAt} >= now() - (${SALES_DAYS} * interval '1 day')`);

  let result;
  try {
    result = await analyzeSales(summaries, {
      gorusuldu: m?.g ?? 0,
      ulasilamadi: m?.u ?? 0,
      period: "son 30 gün",
    });
  } catch (e) {
    return { error: `AI hatası: ${(e as Error).message}` };
  }

  await db.insert(aiReports).values({
    tenantId: session.tenantId,
    kind: "sales",
    periodDays: SALES_DAYS,
    content: result,
  });

  revalidatePath("/yonetim/satis-zekasi");
  return { success: true, ...result };
}
