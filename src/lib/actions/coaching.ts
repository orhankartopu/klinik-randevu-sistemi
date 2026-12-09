"use server";

import { revalidatePath } from "next/cache";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { repCoaching, repEvaluations, interviews, users } from "@/lib/db/schema";
import { requireAdmin } from "@/lib/auth";
import { makeCoachingGoal, measureCoaching } from "@/lib/ai/coaching";

async function repSummaries(repId: number, days: number, limit: number) {
  const rows = await db
    .select({ note: interviews.note })
    .from(interviews)
    .where(
      and(
        eq(interviews.representativeId, repId),
        eq(interviews.aiGenerated, true),
        gte(interviews.createdAt, sql`now() - (${days} * interval '1 day')`),
      ),
    )
    .orderBy(desc(interviews.createdAt))
    .limit(limit);
  return rows.map((r) => (r.note ?? "").replace(/^🤖\s*/, "").trim()).filter(Boolean);
}

/** Temsilcinin son karnesindeki zayıf yönlerden bir haftalık koçluk hedefi belirler. */
export async function setCoachingGoal(repId: number) {
  const session = await requireAdmin();
  const [rep] = await db.select({ name: users.name }).from(users).where(eq(users.id, repId));
  if (!rep) return { error: "Temsilci bulunamadı." };

  const [ev] = await db
    .select()
    .from(repEvaluations)
    .where(eq(repEvaluations.repId, repId))
    .orderBy(desc(repEvaluations.createdAt))
    .limit(1);
  const content = (ev?.content ?? {}) as { weaknesses?: string[]; coaching?: string[] };
  if (!content.weaknesses?.length && !content.coaching?.length) {
    return { error: "Önce bu temsilcinin karnesini (AI değerlendirme) çıkarın." };
  }

  let g;
  try {
    g = await makeCoachingGoal(rep.name, content.weaknesses ?? [], content.coaching ?? []);
  } catch (e) {
    return { error: `AI hatası: ${(e as Error).message}` };
  }

  await db.insert(repCoaching).values({
    repId,
    tenantId: session.tenantId,
    goal: g.goal,
    focusArea: g.focusArea,
    baseNote: g.baseNote,
    status: "active",
  });
  revalidatePath(`/yonetim/temsilci-degerlendirme/${repId}`);
  return { success: true, ...g };
}

/** Aktif hedefe göre temsilcinin son görüşmelerinden gelişimi ölçer. */
export async function measureCoachingProgress(repId: number) {
  await requireAdmin();
  const [c] = await db
    .select()
    .from(repCoaching)
    .where(eq(repCoaching.repId, repId))
    .orderBy(desc(repCoaching.createdAt))
    .limit(1);
  if (!c) return { error: "Aktif koçluk hedefi yok." };

  const [rep] = await db.select({ name: users.name }).from(users).where(eq(users.id, repId));
  const sums = await repSummaries(repId, 14, 60); // son 2 hafta
  if (sums.length < 3) return { error: "Ölçüm için yeterli yeni görüşme yok (son 2 hafta)." };

  let m;
  try {
    m = await measureCoaching(rep?.name ?? "", c.goal, c.focusArea ?? "", sums);
  } catch (e) {
    return { error: `AI hatası: ${(e as Error).message}` };
  }

  await db
    .update(repCoaching)
    .set({ status: "measured", lastScore: m.score, lastNote: m.note, measuredAt: sql`timezone('Europe/Istanbul', now())` })
    .where(eq(repCoaching.id, c.id));
  revalidatePath(`/yonetim/temsilci-degerlendirme/${repId}`);
  return { success: true, ...m };
}
