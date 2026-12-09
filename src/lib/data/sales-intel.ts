import "server-only";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { callLogs, aiReports, interviews } from "@/lib/db/schema";
import type { SalesIntel } from "@/lib/ai/sales-intel";

export const SALES_DAYS = 30;

export type SalesIntelView = {
  metrics: { gorusuldu: number; ulasilamadi: number; ulasRate: number };
  report: (SalesIntel & { createdAt: Date }) | null;
};

export async function getSalesIntel(days = SALES_DAYS): Promise<SalesIntelView> {
  const [m] = await db
    .select({
      g: sql<number>`count(*) filter (where ${callLogs.callResult} = 'görüşüldü')::int`,
      u: sql<number>`count(*) filter (where ${callLogs.callResult} = 'ulaşılamadı')::int`,
    })
    .from(callLogs)
    .where(gte(callLogs.startedAt, sql`now() - (${days} * interval '1 day')`));

  const gorusuldu = m?.g ?? 0;
  const ulasilamadi = m?.u ?? 0;
  const total = gorusuldu + ulasilamadi;

  const [ev] = await db
    .select()
    .from(aiReports)
    .where(eq(aiReports.kind, "sales"))
    .orderBy(desc(aiReports.createdAt))
    .limit(1);

  return {
    metrics: {
      gorusuldu,
      ulasilamadi,
      ulasRate: total ? Math.round((ulasilamadi / total) * 100) : 0,
    },
    report: ev?.content ? { ...(ev.content as SalesIntel), createdAt: ev.createdAt } : null,
  };
}

/** AI analizi için görüşme özetleri (aiGenerated interview notları). */
export async function getSalesSummaries(days = SALES_DAYS, limit = 250) {
  const rows = await db
    .select({ note: interviews.note })
    .from(interviews)
    .where(
      and(
        eq(interviews.aiGenerated, true),
        gte(interviews.createdAt, sql`now() - (${days} * interval '1 day')`),
      ),
    )
    .orderBy(desc(interviews.createdAt))
    .limit(limit);
  return rows.map((r) => (r.note ?? "").replace(/^🤖\s*/, "").trim()).filter(Boolean);
}
