import { and, desc, eq, gte, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { interviews, users, repEvaluations } from "@/lib/db/schema";
import { evaluateRep } from "@/lib/ai/rep-eval";

export const PERIOD_DAYS = 60;

type Stat = {
  id: number; name: string; hasta: number; gorusme: number;
  randevu: number; gelen: number; operasyon: number;
};

/** Tüm temsilcilerin son PERIOD_DAYS objektif metrikleri. */
async function teamStats(): Promise<Stat[]> {
  const res = await db.execute(sql`
    with h as (select representative_id rid, count(*) c from patients
        where created_at::date between (now()::date - ${sql.raw(String(PERIOD_DAYS))}) and now()::date group by 1),
    ap as (select p.representative_id rid,
        count(*) filter (where a.type='randevu') randevu,
        count(*) filter (where a.type='randevu' and a.status='geldi') gelen,
        count(*) filter (where a.type='operasyon') operasyon
        from appointments a join patients p on p.id=a.patient_id
        where a.date between (now()::date - ${sql.raw(String(PERIOD_DAYS))}) and now()::date group by 1),
    iv as (select representative_id rid, count(*) c from interviews
        where created_at::date between (now()::date - ${sql.raw(String(PERIOD_DAYS))}) and now()::date group by 1)
    select u.id::int, u.name,
      coalesce(h.c,0)::int hasta, coalesce(iv.c,0)::int gorusme,
      coalesce(ap.randevu,0)::int randevu, coalesce(ap.gelen,0)::int gelen,
      coalesce(ap.operasyon,0)::int operasyon
    from users u left join h on h.rid=u.id left join ap on ap.rid=u.id left join iv on iv.rid=u.id
    where u.role='temsilci' and lower(u.name) <> 'avrupa cerrahi'
  `);
  return (((res as unknown as { rows?: Stat[] }).rows) ?? []) as Stat[];
}

const NUM = (v: unknown) => Number(v) || 0;
const active = (stats: Stat[]) =>
  stats.filter((s) => NUM(s.hasta) + NUM(s.gorusme) + NUM(s.randevu) + NUM(s.operasyon) > 0);

function median(arr: number[]): number {
  const s = [...arr].sort((a, b) => a - b);
  if (!s.length) return 0;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

/**
 * Genel karne puanı (1-10): objektif ekip-içi KPI'dan türetilir — AI'ın mutlak
 * 1-10 puanı hep 6-7'ye çöktüğü için sayı objektif metrikten gelir.
 * KPI = 0.4·operasyon + 0.2·hasta + 0.2·randevu + 0.2·geliş (takım-max normalize).
 */
function objectiveScore10(repId: number, stats: Stat[]): number | null {
  const reps = active(stats);
  const me = reps.find((s) => NUM(s.id) === repId);
  if (!me) return null;
  const maxOp = Math.max(1, ...reps.map((s) => NUM(s.operasyon)));
  const maxHasta = Math.max(1, ...reps.map((s) => NUM(s.hasta)));
  const maxRand = Math.max(1, ...reps.map((s) => NUM(s.randevu)));
  const gelis = NUM(me.randevu) > 0 ? NUM(me.gelen) / NUM(me.randevu) : 0;
  const kpi =
    100 *
    (0.4 * (NUM(me.operasyon) / maxOp) +
      0.2 * (NUM(me.hasta) / maxHasta) +
      0.2 * (NUM(me.randevu) / maxRand) +
      0.2 * gelis);
  return Math.max(1, Math.min(10, Math.round(kpi / 10)));
}

function buildObjectiveContext(repId: number, stats: Stat[]): string {
  const reps = active(stats);
  const me = reps.find((s) => NUM(s.id) === repId);
  if (!me) return "";
  const n = reps.length;
  const rankBy = (key: keyof Stat) =>
    reps.slice().sort((a, b) => NUM(b[key]) - NUM(a[key])).findIndex((s) => NUM(s.id) === repId) + 1;
  const gelis = NUM(me.randevu) > 0 ? Math.round((100 * NUM(me.gelen)) / NUM(me.randevu)) : 0;
  return (
    `Ekip objektif duruşu (son ${PERIOD_DAYS} gün, ${n} temsilci) — Bu temsilci: ` +
    `operasyon ${me.operasyon} (sıra ${rankBy("operasyon")}/${n}), gelen ${me.gelen}, randevu ${me.randevu}, ` +
    `geliş %${gelis}, hasta ${me.hasta} (sıra ${rankBy("hasta")}/${n}), görüşme ${me.gorusme}. ` +
    `Ekip medyanı: operasyon ${median(reps.map((r) => NUM(r.operasyon)))}, hasta ${median(reps.map((r) => NUM(r.hasta)))}.`
  );
}

/** Bir temsilciyi değerlendirip rep_evaluations'a yazar. Auth ÇAĞIRAN tarafında. */
export async function evaluateAndStore(repId: number) {
  const [rep] = await db.select({ name: users.name, tenantId: users.tenantId }).from(users).where(eq(users.id, repId));
  if (!rep) return { ok: false as const, error: "Temsilci bulunamadı." };

  const notes = await db
    .select({ note: interviews.note })
    .from(interviews)
    .where(
      and(
        eq(interviews.representativeId, repId),
        eq(interviews.aiGenerated, true),
        gte(interviews.createdAt, sql`now() - (${PERIOD_DAYS} * interval '1 day')`),
      ),
    )
    .orderBy(desc(interviews.createdAt))
    .limit(180);

  const summaries = notes.map((n) => (n.note ?? "").replace(/^🤖\s*/, "").trim()).filter(Boolean);
  if (summaries.length < 3) return { ok: false as const, error: `Yeterli AI özeti yok (${summaries.length}).` };

  let stats: Stat[] = [];
  try {
    stats = await teamStats();
  } catch {
    /* objektif metrik alınamazsa AI puanına düşülür */
  }
  const objectiveContext = stats.length ? buildObjectiveContext(repId, stats) : "";

  const r = await evaluateRep(rep.name, summaries, "son 2 ay", objectiveContext);

  // Genel puan objektif KPI'dan; alınamazsa AI puanı yedek.
  const obj10 = stats.length ? objectiveScore10(repId, stats) : null;
  const finalScore = obj10 ?? (r.score || null);

  await db.insert(repEvaluations).values({
    repId,
    tenantId: rep.tenantId,
    periodDays: PERIOD_DAYS,
    callCount: summaries.length,
    score: finalScore,
    content: {
      overview: r.overview, personality: r.personality, workingStyle: r.workingStyle, persuasion: r.persuasion,
      scoreIletisim: r.scoreIletisim, scoreBilgi: r.scoreBilgi, scoreIkna: r.scoreIkna,
      aiScore: r.score, objectiveScore: obj10,
      strengths: r.strengths, weaknesses: r.weaknesses, coaching: r.coaching,
    },
  });

  return { ok: true as const, callCount: summaries.length, ...r, score: finalScore };
}
