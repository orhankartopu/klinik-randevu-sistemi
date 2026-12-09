import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

/**
 * Motivasyon koçu — temsilciye LİDER gibi teşvik.
 * Prim YOK; teşvik operasyon/gelen sayıları üzerinden ("20 var, hadi 30 yapalım").
 * Sayı tanımları rep-performance.ts ile aynı: operasyon=type'operasyon'&geldi, gelen=randevu&geldi.
 */

export type RepStats = {
  opBugun: number; opAy: number;
  gelenBugun: number; gelenAy: number;
  gelmediAy: number; ulasilamadiAy: number;
};

export async function getRepStats(repId: number): Promise<RepStats> {
  const r = await db.execute(sql`
    select
      count(*) filter (where a.type='operasyon' and a.status='geldi' and a.date=current_date)::int as op_bugun,
      count(*) filter (where a.type='operasyon' and a.status='geldi' and date_trunc('month',a.date)=date_trunc('month',current_date))::int as op_ay,
      count(*) filter (where a.type='randevu' and a.status='geldi' and a.date=current_date)::int as gelen_bugun,
      count(*) filter (where a.type='randevu' and a.status='geldi' and date_trunc('month',a.date)=date_trunc('month',current_date))::int as gelen_ay,
      count(*) filter (where a.status='gelmedi' and date_trunc('month',a.date)=date_trunc('month',current_date))::int as gelmedi_ay,
      count(*) filter (where a.status='ulasilamadi' and date_trunc('month',a.date)=date_trunc('month',current_date))::int as ulasilamadi_ay
    from appointments a
    join patients p on p.id = a.patient_id
    where coalesce(a.booked_by_id, a.representative_id, p.representative_id) = ${repId}
  `);
  const row = ((r as unknown as { rows?: Record<string, unknown>[] }).rows ?? [])[0] ?? {};
  const N = (v: unknown) => Number(v) || 0;
  return {
    opBugun: N(row.op_bugun), opAy: N(row.op_ay),
    gelenBugun: N(row.gelen_bugun), gelenAy: N(row.gelen_ay),
    gelmediAy: N(row.gelmedi_ay), ulasilamadiAy: N(row.ulasilamadi_ay),
  };
}

async function getRepName(repId: number): Promise<string> {
  const r = await db.execute(sql`select name from users where id = ${repId} limit 1`);
  return String(((r as unknown as { rows?: Record<string, unknown>[] }).rows ?? [])[0]?.name ?? "Temsilci");
}

const LIDER_SYSTEM =
  "Sen enerjik, motive edici bir çağrı merkezi EKİP LİDERİsin. Bir temsilcinin güncel performans " +
  "sayıları verilecek. Ona LİDER gibi kısa, kişisel, teşvik edici bir mesaj yaz:\n" +
  "- İsmiyle hitap et; sıcak, enerjik, takım arkadaşı tonu (baskıcı DEĞİL).\n" +
  "- Mevcut sayıları takdir et, sonra GERÇEKÇİ ama iddialı bir STRETCH hedef koy (ör. 'bugün 20 operasyon, hadi 30 yapalım').\n" +
  "- 1-2 SOMUT taktik ver: ulaşılamayanları tekrar ara, gelmeyenleri geri kazan, randevuları operasyona çevir.\n" +
  "- Türkçe, 3-5 cümle, canlı. Para/prim YOK; teşvik sayı ve başarı üzerinden.";

function fallback(name: string, s: RepStats): string {
  const hedef = Math.max(s.opBugun + 2, Math.ceil(s.opBugun * 1.4) || 2);
  return `${name}, bugün ${s.opBugun} operasyon, bu ay ${s.opAy}. Hadi bugünü ${hedef}'e çıkaralım! ` +
    (s.ulasilamadiAy ? `Bu ay ${s.ulasilamadiAy} ulaşılamayan var — onları tekrar ara, fırsat orada.` : `Randevuları operasyona çevirmeye odaklan.`);
}

export async function generateMotivation(repId: number): Promise<{ message: string; stats: RepStats; repName: string }> {
  const [stats, repName] = await Promise.all([getRepStats(repId), getRepName(repId)]);
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key || process.env.MOTIVATION_BRAIN !== "claude") return { message: fallback(repName, stats), stats, repName };

  const user =
    `Temsilci: ${repName}\n` +
    `Bugün operasyon: ${stats.opBugun} · bu ay operasyon: ${stats.opAy}\n` +
    `Bugün gelen randevu: ${stats.gelenBugun} · bu ay gelen: ${stats.gelenAy}\n` +
    `Bu ay gelmeyen: ${stats.gelmediAy} · ulaşılamayan: ${stats.ulasilamadiAy}`;
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "anthropic-version": "2023-06-01", "x-api-key": key },
      body: JSON.stringify({
        model: "claude-sonnet-5",
        max_tokens: 400,
        thinking: { type: "disabled" },
        system: LIDER_SYSTEM,
        messages: [{ role: "user", content: user }],
      }),
    });
    if (!res.ok) return { message: fallback(repName, stats), stats, repName };
    const j = (await res.json()) as { content?: Array<{ type: string; text?: string }> };
    const text = (j.content ?? []).find((b) => b.type === "text")?.text;
    return { message: (text && text.trim()) || fallback(repName, stats), stats, repName };
  } catch {
    return { message: fallback(repName, stats), stats, repName };
  }
}
