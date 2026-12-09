import { NextResponse } from "next/server";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { interviews } from "@/lib/db/schema";
import { evaluateAndStore, PERIOD_DAYS } from "@/lib/ai/rep-eval-run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Yeterli AI özeti olan tüm temsilcileri yeniden değerlendirir (token korumalı). */
export async function POST(req: Request) {
  const token = process.env.ASTERA_TOKEN;
  if (!token || req.headers.get("x-clinic-token") !== token) {
    return NextResponse.json({ ok: false, error: "Yetkisiz" }, { status: 401 });
  }

  const reps = await db
    .select({ repId: interviews.representativeId, n: sql<number>`count(*)::int` })
    .from(interviews)
    .where(and(eq(interviews.aiGenerated, true), gte(interviews.createdAt, sql`now() - (${PERIOD_DAYS} * interval '1 day')`)))
    .groupBy(interviews.representativeId)
    .having(sql`count(*) >= 3`)
    .orderBy(desc(sql`count(*)`));

  const sonuc: Array<{ repId: number; score?: number | null; error?: string }> = [];
  for (const r of reps) {
    if (r.repId == null) continue;
    try {
      const out = await evaluateAndStore(r.repId);
      sonuc.push(out.ok ? { repId: r.repId, score: out.score } : { repId: r.repId, error: out.error });
    } catch (e) {
      sonuc.push({ repId: r.repId, error: (e as Error).message });
    }
  }
  return NextResponse.json({ ok: true, islenen: sonuc.filter((x) => x.score != null).length, sonuc });
}
