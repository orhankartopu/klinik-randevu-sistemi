import "server-only";
import { desc, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { aiReports } from "@/lib/db/schema";
import type { AdIntel as AdIntelReport } from "@/lib/ai/ad-intel";

export const AD_DAYS = 90;

export type AdCampaign = {
  campaign: string;
  cost: number;
  impressions: number;
  clicks: number;
  ctr: number; // %
  cpc: number; // ₺/tık
  conversions: number;
  costPerConv: number; // ₺/dönüşüm (0 = dönüşüm yok)
  share: number; // harcama payı %
};

export type AdIntelData = {
  hasData: boolean;
  days: number;
  windowDays: number;
  firstDate: string | null;
  lastDate: string | null;
  cost: number;
  impressions: number;
  clicks: number;
  conversions: number;
  ctr: number;
  cpc: number;
  leads: number;
  operations: number;
  costPerLead: number;
  costPerOp: number;
  daily: { date: string; cost: number }[];
  campaigns: AdCampaign[];
  report: (AdIntelReport & { createdAt: Date }) | null;
};

type Row = Record<string, unknown>;
const N = (v: unknown) => Number(v) || 0;
const r1 = (a: number, b: number) => (b ? Math.round((a / b) * 10) / 10 : 0);
const pct1 = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);

export async function getAdIntelData(days = AD_DAYS): Promise<AdIntelData> {
  const d = sql.raw(String(days));

  const totRes = await db.execute(sql`
    select coalesce(sum(cost),0)::float cost, coalesce(sum(impressions),0)::int imp,
      coalesce(sum(clicks),0)::int clicks, coalesce(sum(conversions),0)::float conv,
      min(date)::text first_date, max(date)::text last_date, count(distinct date)::int wdays, count(*)::int n
    from ad_spend where date >= now()::date - ${d}`);
  const t = (((totRes as unknown as { rows?: Row[] }).rows) ?? [{}])[0];
  const hasData = N(t.n) > 0;
  const firstDate = (t.first_date as string) ?? null;
  const lastDate = (t.last_date as string) ?? null;
  const cost = N(t.cost);

  let leads = 0, operations = 0;
  if (hasData && firstDate && lastDate) {
    const f = sql.raw(`'${firstDate}'`);
    const l = sql.raw(`'${lastDate}'`);
    const mRes = await db.execute(sql`
      select
        (select count(*)::int from patients where created_at::date between ${f} and ${l}) leads,
        (select count(*)::int from appointments where type='operasyon' and status='geldi' and date between ${f} and ${l}) ops`);
    const m = (((mRes as unknown as { rows?: Row[] }).rows) ?? [{}])[0];
    leads = N(m.leads);
    operations = N(m.ops);
  }

  const dayRes = await db.execute(sql`
    select date::text d, sum(cost)::float cost from ad_spend
    where date >= now()::date - ${d} group by date order by date`);
  const daily = (((dayRes as unknown as { rows?: Row[] }).rows) ?? []).map((x) => ({
    date: String(x.d ?? ""), cost: N(x.cost),
  }));

  const cmpRes = await db.execute(sql`
    select campaign, sum(cost)::float cost, sum(impressions)::int imp, sum(clicks)::int clicks,
      sum(conversions)::float conv
    from ad_spend where date >= now()::date - ${d} and campaign <> '(all)'
    group by campaign order by 2 desc limit 40`);
  const campaigns: AdCampaign[] = (((cmpRes as unknown as { rows?: Row[] }).rows) ?? []).map((x) => {
    const c = N(x.cost), imp = N(x.imp), clk = N(x.clicks), cv = N(x.conv);
    return {
      campaign: String(x.campaign ?? ""),
      cost: c, impressions: imp, clicks: clk, conversions: cv,
      ctr: pct1(clk, imp),
      cpc: r1(c, clk),
      costPerConv: cv ? Math.round(c / cv) : 0,
      share: pct1(c, cost),
    };
  });

  const [ev] = await db
    .select().from(aiReports).where(eq(aiReports.kind, "ad")).orderBy(desc(aiReports.createdAt)).limit(1);

  return {
    hasData, days, windowDays: N(t.wdays), firstDate, lastDate,
    cost, impressions: N(t.imp), clicks: N(t.clicks), conversions: N(t.conv),
    ctr: pct1(N(t.clicks), N(t.imp)), cpc: r1(cost, N(t.clicks)),
    leads, operations,
    costPerLead: leads ? Math.round(cost / leads) : 0,
    costPerOp: operations ? Math.round(cost / operations) : 0,
    daily, campaigns,
    report: ev?.content ? { ...(ev.content as AdIntelReport), createdAt: ev.createdAt } : null,
  };
}

/** AI (20 yıllık sağlık reklamcısı) için zengin metin. */
export function adToText(a: AdIntelData): string {
  const camp = a.campaigns
    .map((c) => `  ${c.campaign}: harcama ${Math.round(c.cost)}₺ (%${c.share}), gösterim ${c.impressions}, tık ${c.clicks}, CTR %${c.ctr}, tık-maliyet ${c.cpc}₺, dönüşüm ${c.conversions}${c.costPerConv ? `, dönüşüm-maliyeti ${c.costPerConv}₺` : " (dönüşüm YOK)"}`)
    .join("\n");
  return (
    `DÖNEM: ${a.firstDate} → ${a.lastDate} (${a.windowDays} gün)\n` +
    `TOPLAM: harcama ${Math.round(a.cost)}₺ · gösterim ${a.impressions} · tık ${a.clicks} · CTR %${a.ctr} · ort. tık-maliyet ${a.cpc}₺ · Ads-dönüşüm ${Math.round(a.conversions)}\n` +
    `CRM eşleşmesi (aynı dönem): ${a.leads} yeni hasta (lead) → lead başı ${a.costPerLead}₺ · ${a.operations} gerçekleşen operasyon → operasyon başı ${a.costPerOp}₺\n` +
    `NOT: operasyon lead'den haftalar sonra oluşur; kısa pencerede operasyon-maliyeti şişik görünür (lead-maliyeti daha güvenilir).\n\n` +
    `KAMPANYA KIRILIMI (harcamaya göre):\n${camp}`
  );
}

export async function getAdIntelReport(days = AD_DAYS) {
  return getAdIntelData(days);
}
