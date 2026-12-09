import "server-only";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { interviews, users, repEvaluations } from "@/lib/db/schema";

export type RepEvalContent = {
  overview: string;
  personality?: string;
  workingStyle?: string;
  persuasion?: string;
  scoreIletisim?: number;
  scoreBilgi?: number;
  scoreIkna?: number;
  strengths: string[];
  weaknesses: string[];
  coaching: string[];
};

export type RepEvalRow = {
  repId: number;
  repName: string | null;
  callCount: number;
  score: number | null;
  content: RepEvalContent | null;
  evaluatedAt: Date | null;
};

const PERIOD = 60;

/** Son 2 ayda AI özeti olan temsilciler + görüşme sayısı + son değerlendirme. */
export async function getRepsForEval(days = PERIOD): Promise<RepEvalRow[]> {
  const counts = await db
    .select({
      repId: interviews.representativeId,
      repName: users.name,
      n: sql<number>`count(*)::int`,
    })
    .from(interviews)
    .leftJoin(users, eq(users.id, interviews.representativeId))
    .where(
      and(
        eq(interviews.aiGenerated, true),
        gte(interviews.createdAt, sql`now() - (${days} * interval '1 day')`),
      ),
    )
    .groupBy(interviews.representativeId, users.name)
    .orderBy(desc(sql`count(*)`));

  const out: RepEvalRow[] = [];
  for (const c of counts) {
    if (c.repId == null) continue;
    const [ev] = await db
      .select()
      .from(repEvaluations)
      .where(eq(repEvaluations.repId, c.repId))
      .orderBy(desc(repEvaluations.createdAt))
      .limit(1);
    out.push({
      repId: c.repId,
      repName: c.repName,
      callCount: c.n,
      score: ev?.score ?? null,
      content: (ev?.content as RepEvalContent | undefined) ?? null,
      evaluatedAt: ev?.createdAt ?? null,
    });
  }
  return out;
}

/** Tek temsilci karnesi: ad, görüşme sayısı, son değerlendirme. */
export async function getRepEval(repId: number, days = PERIOD): Promise<RepEvalRow | null> {
  const [u] = await db.select({ name: users.name }).from(users).where(eq(users.id, repId));
  if (!u) return null;
  const [{ n } = { n: 0 }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(interviews)
    .where(
      and(
        eq(interviews.representativeId, repId),
        eq(interviews.aiGenerated, true),
        gte(interviews.createdAt, sql`now() - (${days} * interval '1 day')`),
      ),
    );
  const [ev] = await db
    .select()
    .from(repEvaluations)
    .where(eq(repEvaluations.repId, repId))
    .orderBy(desc(repEvaluations.createdAt))
    .limit(1);
  return {
    repId,
    repName: u.name,
    callCount: n,
    score: ev?.score ?? null,
    content: (ev?.content as RepEvalContent | undefined) ?? null,
    evaluatedAt: ev?.createdAt ?? null,
  };
}
