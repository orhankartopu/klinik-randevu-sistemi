import "server-only";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { botLeads } from "@/lib/db/schema";
import { tenantWhere } from "@/lib/tenant";
import type { SessionUser } from "@/lib/auth";
import type { BotOutcome } from "@/lib/db/schema";

export type BotKayitRow = {
  id: number;
  lang: string | null;
  sourcePage: string | null;
  complaint: string | null;
  duration: string | null;
  section: string | null;
  city: string | null;
  country: string | null;
  ip: string | null;
  outcome: BotOutcome;
  outcomeAt: Date | null;
  createdAt: Date;
};

export type BotKayitStats = {
  toplam: number;
  dolduruldu: number;
  aradi: number;
  whatsapp: number;
};

const OUTCOMES = ["dolduruldu", "aradi", "whatsapp"] as const;

/**
 * Bot kayıtlarını (son 500) ve sonuç bazlı sayıları döndürür.
 * Tablo isim/telefon tutmaz; tenant filtresi yine de uygulanır.
 * `lang` verilirse yalnız o dildeki kayıtlar döner (panel dil menüsü).
 */
export async function getBotKayitlari(
  session: SessionUser,
  f: { outcome?: string; lang?: string; allowedLangs?: string[] | null } = {},
): Promise<{ rows: BotKayitRow[]; stats: BotKayitStats }> {
  const base = [];
  const ts = tenantWhere(botLeads, session);
  if (ts) base.push(ts);
  // Dil erişimi: allowedLangs bir dizi ise (admin değil), yalnızca o dillerin
  // kayıtları görünür — hem liste hem özet sayıları buna göre sınırlanır.
  // null = kısıt yok (admin/superadmin). Boş [] savunması: hiçbir kayıt dönmesin.
  if (Array.isArray(f.allowedLangs)) {
    base.push(f.allowedLangs.length ? inArray(botLeads.lang, f.allowedLangs) : sql`false`);
  }
  // Seçili tek dil filtresi (üst menü) — izin verilen diller içinden olmalı.
  if (f.lang) base.push(eq(botLeads.lang, f.lang));

  const listConds = [...base];
  if (f.outcome && (OUTCOMES as readonly string[]).includes(f.outcome)) {
    listConds.push(eq(botLeads.outcome, f.outcome as BotOutcome));
  }

  const [rows, counts] = await Promise.all([
    db
      .select({
        id: botLeads.id,
        lang: botLeads.lang,
        sourcePage: botLeads.sourcePage,
        complaint: botLeads.complaint,
        duration: botLeads.duration,
        section: botLeads.section,
        city: botLeads.city,
        country: botLeads.country,
        ip: botLeads.ip,
        outcome: botLeads.outcome,
        outcomeAt: botLeads.outcomeAt,
        createdAt: botLeads.createdAt,
      })
      .from(botLeads)
      .where(listConds.length ? and(...listConds) : undefined)
      .orderBy(desc(botLeads.createdAt))
      .limit(500),
    db
      .select({ outcome: botLeads.outcome, n: sql<number>`count(*)::int` })
      .from(botLeads)
      .where(base.length ? and(...base) : undefined)
      .groupBy(botLeads.outcome),
  ]);

  const stats: BotKayitStats = { toplam: 0, dolduruldu: 0, aradi: 0, whatsapp: 0 };
  for (const c of counts) {
    stats.toplam += c.n;
    if (c.outcome === "dolduruldu") stats.dolduruldu = c.n;
    else if (c.outcome === "aradi") stats.aradi = c.n;
    else if (c.outcome === "whatsapp") stats.whatsapp = c.n;
  }

  return { rows, stats };
}

/* ------------------------------------------------------------------ */
/*  Analiz (dashboard) — aynı dil/tenant kapsamıyla toplulaştırır.      */
/* ------------------------------------------------------------------ */

export type BotAnalytics = {
  byDay: { day: string; n: number }[];
  byCondition: { key: string; n: number }[];
  byCountry: { code: string; n: number }[];
  byLang: { lang: string; n: number }[];
  source: { reklam: number; organik: number; sosyal: number; direkt: number; diger: number; bilinmiyor: number };
  topPages: { page: string; n: number; wa: number; aradi: number }[];
};

export async function getBotAnalytics(
  session: SessionUser,
  f: { lang?: string; allowedLangs?: string[] | null } = {},
): Promise<BotAnalytics> {
  const conds = [];
  const ts = tenantWhere(botLeads, session);
  if (ts) conds.push(ts);
  if (Array.isArray(f.allowedLangs)) {
    conds.push(f.allowedLangs.length ? inArray(botLeads.lang, f.allowedLangs) : sql`false`);
  }
  if (f.lang) conds.push(eq(botLeads.lang, f.lang));
  const where = conds.length ? and(...conds) : undefined;

  // Reklam / organik / sosyal / direkt sınıflandırması (ham sinyallerden türetilir).
  const srcCase = sql<string>`case
    when ${botLeads.gclid} is null and ${botLeads.utmMedium} is null and ${botLeads.utmSource} is null and ${botLeads.referrer} is null then 'bilinmiyor'
    when coalesce(${botLeads.gclid}, '') <> '' or ${botLeads.utmMedium} ~* 'cpc|ppc|paid' then 'reklam'
    when ${botLeads.utmMedium} ~* 'social' or ${botLeads.utmSource} ~* 'facebook|instagram|meta|tiktok|fb' then 'sosyal'
    when ${botLeads.referrer} ~* 'google|bing|yandex|yahoo|duckduckgo|search' then 'organik'
    when coalesce(${botLeads.referrer}, '') = '' then 'direkt'
    else 'diger' end`;

  const [byDay, byCondition, byCountry, byLang, bySource, topPages] = await Promise.all([
    db
      .select({ day: sql<string>`to_char(${botLeads.createdAt}, 'YYYY-MM-DD')`, n: sql<number>`count(*)::int` })
      .from(botLeads)
      .where(and(...conds, sql`${botLeads.createdAt} > now() - interval '14 days'`))
      .groupBy(sql`1`)
      .orderBy(sql`1`),
    db
      .select({ key: botLeads.conditionKey, n: sql<number>`count(*)::int` })
      .from(botLeads)
      .where(where)
      .groupBy(botLeads.conditionKey)
      .orderBy(sql`2 desc`)
      .limit(12),
    db
      .select({ code: botLeads.country, n: sql<number>`count(*)::int` })
      .from(botLeads)
      .where(where)
      .groupBy(botLeads.country)
      .orderBy(sql`2 desc`)
      .limit(12),
    db
      .select({ lang: botLeads.lang, n: sql<number>`count(*)::int` })
      .from(botLeads)
      .where(where)
      .groupBy(botLeads.lang)
      .orderBy(sql`2 desc`),
    db.select({ src: srcCase, n: sql<number>`count(*)::int` }).from(botLeads).where(where).groupBy(srcCase),
    db
      .select({
        page: botLeads.sourcePage,
        n: sql<number>`count(*)::int`,
        wa: sql<number>`count(*) filter (where ${botLeads.outcome}::text = 'whatsapp')::int`,
        aradi: sql<number>`count(*) filter (where ${botLeads.outcome}::text = 'aradi')::int`,
      })
      .from(botLeads)
      .where(where)
      .groupBy(botLeads.sourcePage)
      .orderBy(sql`2 desc`)
      .limit(10),
  ]);

  const source = { reklam: 0, organik: 0, sosyal: 0, direkt: 0, diger: 0, bilinmiyor: 0 };
  for (const r of bySource) {
    const k = r.src as keyof typeof source;
    if (k in source) source[k] = r.n;
  }

  return {
    byDay: byDay.map((r) => ({ day: r.day, n: r.n })),
    byCondition: byCondition.filter((r) => r.key).map((r) => ({ key: r.key as string, n: r.n })),
    byCountry: byCountry.filter((r) => r.code).map((r) => ({ code: r.code as string, n: r.n })),
    byLang: byLang.filter((r) => r.lang).map((r) => ({ lang: r.lang as string, n: r.n })),
    source,
    topPages: topPages
      .filter((r) => r.page)
      .map((r) => ({ page: r.page as string, n: r.n, wa: r.wa, aradi: r.aradi })),
  };
}
