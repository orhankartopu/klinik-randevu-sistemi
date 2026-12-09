import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

/**
 * TV panosu verisi: Google Ads harcama/dönüşüm (ad_spend, Ads Script webhook)
 * + CRM canlı sayaçlar (bugünkü yeni hasta / randevu). Tarih tabanı İstanbul günüdür.
 * Ads verisi en iyi ihtimalle saatlik gelir (script kadansı); CRM sayaçları gerçek zamanlıdır.
 */

type Row = Record<string, unknown>;
const N = (v: unknown) => Number(v) || 0;
const rows = (res: unknown): Row[] => ((res as { rows?: Row[] }).rows ?? []);

export type TvCampaign = {
  campaign: string;
  cost: number;
  clicks: number;
  impressions: number;
  ctr: number;
  cpc: number;
  conversions: number;
  costPerConv: number;
};

export type TvRoom = {
  doctor: string;
  /** bos | muayene | kontrol | seans | operasyon */
  state: "bos" | "muayene" | "kontrol" | "seans" | "operasyon";
  since: string | null; // içerideki hastanın randevu saati (HH:MM)
  next: string | null; // sıradaki bekleyen randevu saati
  waiting: number; // şu andan sonra bekleyen randevu sayısı
};

export type TvWard = {
  id: number;
  name: string;
  status: "dolu" | "bos";
  updatedHm: string | null; // son durum değişikliği (HH:MM, İstanbul)
};

export type TvDashData = {
  now: string; // ISO
  todayIst: string; // YYYY-MM-DD (İstanbul)
  lastAdsDate: string | null; // ad_spend'deki en son gün
  lastPushAt: string | null; // webhook'un en son yazdığı an
  staleDays: number; // bugün - son veri günü
  today: { cost: number; conversions: number; clicks: number; impressions: number } | null;
  lastDay: { date: string; cost: number; conversions: number; clicks: number; impressions: number } | null;
  month: { cost: number; conversions: number; clicks: number; impressions: number };
  daily: { date: string; cost: number; conversions: number }[]; // son 30 gün (veri olan)
  campaigns: TvCampaign[]; // son 7 veri günü
  crm: {
    leadsToday: number;
    appointmentsToday: number; // TÜM tipler (randevu+kontrol+seans+operasyon), iptal hariç
    operationsToday: number;
    randevuToday: number;
    kontrolToday: number;
    seansToday: number;
  };
  /** Oda durumu: bugün randevusu olan her doktorun anlık meşguliyeti. */
  rooms: TvRoom[];
  /** Gözlem odaları krokisi: rooms tablosundan canlı dolu/boş (hemşire işler). */
  wards: TvWard[];
  /** Son yeni-hasta kaydından bu yana geçen dakika (sessiz-saat alarmı için). */
  minutesSinceLastLead: number | null;
  /** Bugünkü son olaylar (alt şerit): saat + anonim etiket (isim YOK, KVKK). */
  events: { time: string; label: string }[];
};

export async function getTvDashData(): Promise<TvDashData> {
  const istToday = sql.raw(`(now() at time zone 'Europe/Istanbul')::date`);

  const metaRes = await db.execute(sql`
    select max(date)::text last_date, max(updated_at)::text last_push,
      ${istToday}::text today from ad_spend`);
  const meta = rows(metaRes)[0] ?? {};
  const todayIst = String(meta.today ?? new Date().toISOString().slice(0, 10));
  const lastAdsDate = (meta.last_date as string) ?? null;
  const lastPushAt = (meta.last_push as string) ?? null;
  const staleDays = lastAdsDate
    ? Math.max(0, Math.round((Date.parse(todayIst) - Date.parse(lastAdsDate)) / 86400000))
    : 9999;

  const sumWindow = async (where: ReturnType<typeof sql>) => {
    const r = rows(
      await db.execute(sql`
        select coalesce(sum(cost),0)::float cost, coalesce(sum(conversions),0)::float conv,
          coalesce(sum(clicks),0)::int clicks, coalesce(sum(impressions),0)::int imp, count(*)::int n
        from ad_spend where ${where}`),
    )[0] ?? {};
    return {
      cost: N(r.cost), conversions: N(r.conv), clicks: N(r.clicks), impressions: N(r.imp), n: N(r.n),
    };
  };

  const t = await sumWindow(sql`date = ${istToday}`);
  const today = t.n ? { cost: t.cost, conversions: t.conversions, clicks: t.clicks, impressions: t.impressions } : null;

  let lastDay: TvDashData["lastDay"] = null;
  if (lastAdsDate) {
    const d = sql.raw(`'${lastAdsDate}'::date`);
    const s = await sumWindow(sql`date = ${d}`);
    lastDay = { date: lastAdsDate, cost: s.cost, conversions: s.conversions, clicks: s.clicks, impressions: s.impressions };
  }

  const m = await sumWindow(sql`date >= date_trunc('month', ${istToday})::date`);
  const month = { cost: m.cost, conversions: m.conversions, clicks: m.clicks, impressions: m.impressions };

  const dailyRes = await db.execute(sql`
    select date::text d, sum(cost)::float cost, sum(conversions)::float conv
    from ad_spend group by date order by date desc limit 30`);
  const daily = rows(dailyRes)
    .map((x) => ({ date: String(x.d ?? ""), cost: N(x.cost), conversions: N(x.conv) }))
    .reverse();

  let campaigns: TvCampaign[] = [];
  if (lastAdsDate) {
    const d = sql.raw(`'${lastAdsDate}'::date`);
    const cRes = await db.execute(sql`
      select campaign, sum(cost)::float cost, sum(clicks)::int clicks,
        sum(impressions)::int imp, sum(conversions)::float conv
      from ad_spend where date > ${d} - 7 and campaign <> '(all)'
      group by campaign order by 2 desc limit 12`);
    campaigns = rows(cRes).map((x) => {
      const cost = N(x.cost), clicks = N(x.clicks), imp = N(x.imp), conv = N(x.conv);
      return {
        campaign: String(x.campaign ?? ""),
        cost, clicks, impressions: imp, conversions: conv,
        ctr: imp ? Math.round((clicks / imp) * 1000) / 10 : 0,
        cpc: clicks ? Math.round((cost / clicks) * 10) / 10 : 0,
        costPerConv: conv ? Math.round(cost / conv) : 0,
      };
    });
  }

  const crmRes = await db.execute(sql`
    select
      (select count(*)::int from patients
        where created_at::date = ${istToday}) leads,
      (select count(*)::int from appointments
        where date = ${istToday} and status <> 'iptal') appts,
      (select count(*)::int from appointments
        where date = ${istToday} and type = 'operasyon' and status <> 'iptal') ops,
      (select count(*)::int from appointments
        where date = ${istToday} and type = 'randevu' and status <> 'iptal') rnd,
      (select count(*)::int from appointments
        where date = ${istToday} and type = 'kontrol' and status <> 'iptal') knt,
      (select count(*)::int from appointments
        where date = ${istToday} and type = 'seans' and status <> 'iptal') sns`);
  const c = rows(crmRes)[0] ?? {};

  // Oda durumu: bugünün randevularını doktor bazında çekip anlık meşguliyeti
  // TS tarafında hesapla. "İçeride" = status 'geldi' ve randevu saati şimdiden
  // en çok 25 dk önce (operasyonda 60 dk — daha uzun sürer). Slotlar 10 dk'lık,
  // time kolonu 'HH:MM' varchar'dır (leksik sıralama saatle aynıdır).
  const roomRes = await db.execute(sql`
    select d.name dname, a.time t, a.type::text ty, a.status::text st
    from appointments a join doctors d on d.id = a.doctor_id
    where a.date = ${istToday} and a.status <> 'iptal'
    order by d.name, a.time`);
  const nowRes = await db.execute(sql`
    select to_char(now() at time zone 'Europe/Istanbul', 'HH24:MI') hm`);
  const nowHm = String(rows(nowRes)[0]?.hm ?? "00:00");
  const toMin = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
  const nowMin = toMin(nowHm);
  const cleanDoctor = (n: string) => n.replace(/^\s*(op\.?\s*)?(dr\.?\s*)/i, "").trim();
  const byDoctor = new Map<string, { t: string; ty: string; st: string }[]>();
  for (const r of rows(roomRes)) {
    const k = String(r.dname ?? "");
    if (!byDoctor.has(k)) byDoctor.set(k, []);
    byDoctor.get(k)!.push({ t: String(r.t ?? ""), ty: String(r.ty ?? ""), st: String(r.st ?? "") });
  }
  const roomsList: TvRoom[] = [];
  for (const [dname, appts] of byDoctor) {
    let current: { t: string; ty: string } | null = null;
    let next: string | null = null;
    let waiting = 0;
    for (const a of appts) {
      const tm = toMin(a.t);
      const win = a.ty === "operasyon" ? 60 : 25;
      if (a.st === "geldi" && tm <= nowMin && nowMin - tm < win) {
        if (!current || toMin(current.t) < tm) current = { t: a.t, ty: a.ty };
      }
      if (tm > nowMin && a.st === "bekliyor") {
        waiting++;
        if (!next) next = a.t;
      }
    }
    const mapState = (ty: string): TvRoom["state"] =>
      ty === "operasyon" ? "operasyon" : ty === "kontrol" ? "kontrol" : ty === "seans" ? "seans" : "muayene";
    roomsList.push({
      doctor: cleanDoctor(dname),
      state: current ? mapState(current.ty) : "bos",
      since: current?.t ?? null,
      next,
      waiting,
    });
  }
  // Meşgul olan önce, sonra bekleyeni çok olan; en fazla 6 doktor.
  roomsList.sort((a, b) => (a.state === "bos" ? 1 : 0) - (b.state === "bos" ? 1 : 0) || b.waiting - a.waiting);
  const roomsOut = roomsList.slice(0, 6);

  // Gözlem odaları: rooms tablosu (hemşire panelinden dolu/boş işlenir,
  // updated_at TR-naive'dir).
  const wardRes = await db.execute(sql`
    select id, name, status, to_char(updated_at, 'HH24:MI') hm from rooms order by id`);
  const wards: TvWard[] = rows(wardRes).map((r) => ({
    id: N(r.id),
    name: String(r.name ?? ""),
    status: String(r.status ?? "bos") === "dolu" ? "dolu" : "bos",
    updatedHm: (r.hm as string) ?? null,
  }));

  // created_at TR-naive saklanır (insert'ler timezone('Europe/Istanbul', now()))
  // → farkı da TR-şimdi ile al.
  const lastLeadRes = await db.execute(sql`
    select round(extract(epoch from ((now() at time zone 'Europe/Istanbul') - max(created_at))) / 60)::int mins
    from patients`);
  const mins = rows(lastLeadRes)[0]?.mins;
  const minutesSinceLastLead = mins == null ? null : N(mins);

  const evRes = await db.execute(sql`
    select to_char(created_at, 'HH24:MI') t, label from (
      select created_at, 'Yeni hasta' || coalesce(' · ' || initcap(city), '') label
      from patients where created_at::date = ${istToday}
      union all
      select created_at,
        case type
          when 'operasyon' then 'Operasyon planlandı'
          when 'kontrol' then 'Kontrol randevusu'
          when 'seans' then 'Seans randevusu'
          else 'Muayene randevusu'
        end
      from appointments where created_at::date = ${istToday} and status <> 'iptal'
    ) e order by created_at desc limit 10`);
  const events = rows(evRes).map((x) => ({ time: String(x.t ?? ""), label: String(x.label ?? "") }));

  return {
    now: new Date().toISOString(),
    todayIst, lastAdsDate, lastPushAt, staleDays,
    today, lastDay, month, daily, campaigns,
    crm: {
      leadsToday: N(c.leads), appointmentsToday: N(c.appts), operationsToday: N(c.ops),
      randevuToday: N(c.rnd), kontrolToday: N(c.knt), seansToday: N(c.sns),
    },
    rooms: roomsOut,
    wards,
    minutesSinceLastLead,
    events,
  };
}
