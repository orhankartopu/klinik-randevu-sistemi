import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

export type AdSpendSummary = {
  hasData: boolean;
  days: number; // istenen pencere
  windowDays: number; // gerçekte veri olan gün sayısı
  firstDate: string | null;
  lastDate: string | null;
  cost: number;
  clicks: number;
  impressions: number;
  conversions: number;
  leads: number; // aynı tarih aralığındaki yeni hasta
  operations: number; // aynı aralıktaki gerçekleşen operasyon
  costPerLead: number;
  costPerOp: number;
  byCampaign: { campaign: string; cost: number; conversions: number }[];
};

type Row = Record<string, unknown>;
const N = (v: unknown) => Number(v) || 0;

export async function getAdSpendSummary(days = 90): Promise<AdSpendSummary> {
  const d = sql.raw(String(days));
  const totRes = await db.execute(sql`
    select
      coalesce(sum(cost),0)::float cost,
      coalesce(sum(clicks),0)::int clicks,
      coalesce(sum(impressions),0)::int impressions,
      coalesce(sum(conversions),0)::float conversions,
      min(date)::text first_date, max(date)::text last_date,
      count(distinct date)::int wdays, count(*)::int n
    from ad_spend
    where date >= now()::date - ${d}`);
  const t = (((totRes as unknown as { rows?: Row[] }).rows) ?? [{}])[0];
  const hasData = N(t.n) > 0;
  const firstDate = (t.first_date as string) ?? null;
  const lastDate = (t.last_date as string) ?? null;

  // Reklam verisiyle AYNI tarih aralığındaki lead + operasyon (adil maliyet için)
  let leads = 0;
  let operations = 0;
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

  const campRes = await db.execute(sql`
    select campaign, sum(cost)::float cost, sum(conversions)::float conversions
    from ad_spend
    where date >= now()::date - ${d} and campaign <> '(all)'
    group by campaign order by 2 desc limit 8`);
  const campRows = ((campRes as unknown as { rows?: Row[] }).rows) ?? [];

  const cost = N(t.cost);
  return {
    hasData,
    days,
    windowDays: N(t.wdays),
    firstDate,
    lastDate,
    cost,
    clicks: N(t.clicks),
    impressions: N(t.impressions),
    conversions: N(t.conversions),
    leads,
    operations,
    costPerLead: leads ? Math.round(cost / leads) : 0,
    costPerOp: operations ? Math.round(cost / operations) : 0,
    byCampaign: campRows.map((r) => ({
      campaign: String(r.campaign ?? ""),
      cost: N(r.cost),
      conversions: N(r.conversions),
    })),
  };
}
