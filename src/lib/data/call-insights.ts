import "server-only";
import { sql, eq, desc } from "drizzle-orm";
import { db } from "@/lib/db";
import { aiReports } from "@/lib/db/schema";

/**
 * Çağrı İçgörüleri (Lab / Beta) — AI ile analiz edilmiş çağrı özetlerinden
 * DETERMİNİSTİK toplamlar (sayımlar gerçek, uydurma yok) + on-demand AI sentezi.
 * Kaynak: call_logs.summary (ai_status='done').
 */

export type CallInsightsMetrics = {
  totalAnalyzed: number;
  outcome: { booked: number; lost: number; cancelled: number; junk: number };
  treatments: { key: string; label: string; count: number }[];
  priceSignal: { priceMentioned: number; priceDeferred: number };
  agents: { agent: string; total: number; booked: number; bookRate: number }[];
};

export type CallInsightReport = {
  overview: string;
  topObjections: string[];
  lossReasons: string[];
  demandThemes: string[];
  repObservations: string[];
  recommendations: string[];
};

export type CallInsightsView = {
  metrics: CallInsightsMetrics;
  report: (CallInsightReport & { createdAt: Date }) | null;
};

const BOOKED = `summary ~* 'randevu (oluşturuldu|planlandı|netleşti|verildi|onaylan|ayarland)'`;
const LOST = `summary ~* 'düşüne|tekrar aray|netleşmedi|randevu (alınmadı|oluşturulmadı)'`;
const CANCELLED = `summary ~* 'iptal'`;
const JUNK = `summary ~* 'bekleme müzi|anonsundan|anlaşılamad|sırada bekl|merhaba/alo'`;

const TREATMENTS: { key: string; label: string; rx: string }[] = [
  { key: "hemoroid", label: "Hemoroid / Basur", rx: "hemoroid|basur" },
  { key: "fistul", label: "Anal Fistül", rx: "fistül" },
  { key: "fissur", label: "Anal Fissür", rx: "fissür" },
  { key: "kildonmesi", label: "Kıl Dönmesi", rx: "kıl dönmesi|kildönmesi" },
  { key: "hs", label: "Hidradenitis (Köpek M.)", rx: "hidradenitis|köpek memesi" },
  { key: "apse", label: "Apse", rx: "apse" },
  { key: "genitalsigil", label: "Genital Siğil", rx: "genital siğil" },
];

const N = (v: unknown) => Number(v) || 0;

export async function getCallInsights(): Promise<CallInsightsView> {
  const doneFilter = sql.raw(`ai_status = 'done' AND summary IS NOT NULL AND summary <> ''`);

  const treatmentSel = TREATMENTS.map(
    (t) => `count(*) filter (where summary ~* '${t.rx}')::int as "${t.key}"`,
  ).join(",\n      ");

  const res = await db.execute(sql`
    select
      count(*)::int as total,
      count(*) filter (where ${sql.raw(BOOKED)})::int as booked,
      count(*) filter (where ${sql.raw(LOST)})::int as lost,
      count(*) filter (where ${sql.raw(CANCELLED)})::int as cancelled,
      count(*) filter (where ${sql.raw(JUNK)})::int as junk,
      count(*) filter (where summary ~* 'fiyat|ücret| TL|bin TL')::int as price_mentioned,
      count(*) filter (where summary ~* 'muayene sonrası (belirlen|netleş)')::int as price_deferred,
      ${sql.raw(treatmentSel)}
    from call_logs
    where ${doneFilter}`);
  const row = (res as unknown as { rows: Record<string, unknown>[] }).rows[0] ?? {};

  const agentRes = await db.execute(sql`
    select coalesce(agent_name,'(bilinmiyor)') as agent,
      count(*)::int as total,
      count(*) filter (where ${sql.raw(BOOKED)})::int as booked
    from call_logs
    where ${doneFilter} and agent_name is not null and agent_name <> ''
    group by agent_name
    having count(*) >= 5
    order by count(*) desc`);
  const agents = ((agentRes as unknown as { rows: Record<string, unknown>[] }).rows).map((r) => {
    const total = N(r.total), booked = N(r.booked);
    return { agent: String(r.agent), total, booked, bookRate: total ? Math.round((booked / total) * 100) : 0 };
  });

  const [ev] = await db
    .select({ content: aiReports.content, createdAt: aiReports.createdAt })
    .from(aiReports)
    .where(eq(aiReports.kind, "call_insights"))
    .orderBy(desc(aiReports.createdAt))
    .limit(1);

  return {
    metrics: {
      totalAnalyzed: N(row.total),
      outcome: { booked: N(row.booked), lost: N(row.lost), cancelled: N(row.cancelled), junk: N(row.junk) },
      treatments: TREATMENTS.map((t) => ({ key: t.key, label: t.label, count: N(row[t.key]) }))
        .sort((a, b) => b.count - a.count),
      priceSignal: { priceMentioned: N(row.price_mentioned), priceDeferred: N(row.price_deferred) },
      agents,
    },
    report: ev?.content ? { ...(ev.content as CallInsightReport), createdAt: ev.createdAt } : null,
  };
}

/** AI sentezi için özet örneklemi (PII maskeli). */
export async function getCallSummariesForAI(limit = 200): Promise<string[]> {
  const res = await db.execute(sql`
    select summary from call_logs
    where ai_status='done' and summary is not null and summary <> ''
    order by ai_processed_at desc nulls last
    limit ${limit}`);
  const rows = (res as unknown as { rows: { summary: string }[] }).rows;
  // KVKK: baştaki "Hasta <Ad Soyad>," gibi kişi adı kalıplarını maskele
  return rows.map((r) =>
    String(r.summary)
      .replace(/\bHasta(?:sı)?\s+[A-ZĞÜŞİÖÇ][\wğüşıöçİĞÜŞÖÇ]+(?:\s+[A-ZĞÜŞİÖÇ][\wğüşıöçİĞÜŞÖÇ]+){0,2}/g, "Hasta [X]")
      .replace(/\bArayan\s+[A-ZĞÜŞİÖÇ][\wğüşıöçİĞÜŞÖÇ]+(?:\s+[A-ZĞÜŞİÖÇ][\wğüşıöçİĞÜŞÖÇ]+){0,2}/g, "Arayan [X]"),
  );
}
