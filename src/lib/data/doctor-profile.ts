import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

/**
 * Doktor Çalışma Profili (Lab / Beta) — TAMAMEN gerçek randevu verisinden hesaplanır.
 * Hiçbir istatistik uydurulmaz. Veride OLMAYAN bir metrik (örn. gerçek randevu süresi)
 * gösterilmez; UI'da "veri yok" olarak açıkça belirtilir.
 *
 * Ölçülebilen (appointments.date/time/type/status'tan):
 *  - hacim (toplam / aktif güne ortalama), no-show / ulaşılamadı / iptal oranı
 *  - saat & gün dağılımı (yoğun/sakin), tip kırılımı, 12 haftalık trend
 * Ölçülemeyen (kolon yok): gerçek randevu süresi, bekleme süresi, gecikme.
 */

export const DOCTOR_PROFILE_WINDOW_DAYS = 180;
const TREND_WEEKS = 12;
const MIN_VOLUME = 25; // bu pencerede en az bu kadar randevusu olan doktorlar (hayalet id'leri eler)

const DOW_LABEL: Record<number, string> = {
  1: "Pzt", 2: "Sal", 3: "Çar", 4: "Per", 5: "Cum", 6: "Cmt", 0: "Paz",
};
const TYPE_LABEL: Record<string, string> = {
  randevu: "Muayene", kontrol: "Kontrol", seans: "Seans", operasyon: "Operasyon",
};

export type HourBucket = { hour: string; total: number };
export type DowBucket = { dow: number; label: string; total: number };
export type TypeBucket = { type: string; label: string; count: number };
export type WeekPoint = { weekStart: string; total: number };

export type DoctorProfile = {
  doctorId: number;
  name: string;
  isActive: boolean;
  total: number;
  resolved: number;      // geldi + gelmedi + ulasilamadi
  geldi: number;
  gelmedi: number;
  ulasilamadi: number;
  iptal: number;
  bekliyor: number;
  noShowRate: number;        // gelmedi / resolved (%)
  unreachableRate: number;   // ulasilamadi / resolved (%)
  cancelRate: number;        // iptal / total (%)
  activeDays: number;
  avgPerActiveDay: number;
  peakHour: string | null;
  quietHour: string | null;
  peakDow: string | null;
  lastApptDate: string | null;
  trendPct: number;          // son 6 hafta vs önceki 6 hafta hacim değişimi (%)
  hours: HourBucket[];
  dows: DowBucket[];
  types: TypeBucket[];
  weeks: WeekPoint[];
};

export type DoctorProfileData = {
  windowDays: number;
  generatedAt: string;
  doctors: DoctorProfile[];
  totals: { doctors: number; appointments: number; geldi: number; gelmedi: number; overallNoShowRate: number };
  unavailableMetrics: string[]; // veride olmayan, dürüstçe belirtilen metrikler
};

type Row = Record<string, unknown>;
const N = (v: unknown) => Number(v) || 0;
const rate = (num: number, den: number) => (den ? Math.round((num / den) * 1000) / 10 : 0);

export async function getDoctorProfiles(windowDays = DOCTOR_PROFILE_WINDOW_DAYS): Promise<DoctorProfileData> {
  const d = sql.raw(String(Math.max(1, Math.floor(windowDays))));

  // 1) Çekirdek doktor bazlı toplamlar
  const coreRes = await db.execute(sql`
    select a.doctor_id as doctor_id, dc.name as name, dc.is_active as is_active,
      count(*)::int total,
      count(*) filter (where a.status='geldi')::int geldi,
      count(*) filter (where a.status='gelmedi')::int gelmedi,
      count(*) filter (where a.status='ulasilamadi')::int ulasilamadi,
      count(*) filter (where a.status='iptal')::int iptal,
      count(*) filter (where a.status='bekliyor')::int bekliyor,
      count(distinct a.date)::int active_days,
      max(a.date)::text last_date
    from appointments a
    join doctors dc on dc.id = a.doctor_id
    where a.doctor_id is not null
      and a.date >= (current_date - (${d} || ' days')::interval)
      and a.date <= current_date
    group by a.doctor_id, dc.name, dc.is_active
    having count(*) >= ${sql.raw(String(MIN_VOLUME))}
    order by total desc`);
  const core = (coreRes as unknown as { rows: Row[] }).rows;
  const ids = core.map((r) => N(r.doctor_id));
  if (ids.length === 0) {
    return {
      windowDays, generatedAt: new Date().toISOString(), doctors: [],
      totals: { doctors: 0, appointments: 0, geldi: 0, gelmedi: 0, overallNoShowRate: 0 },
      unavailableMetrics: UNAVAILABLE,
    };
  }
  const idList = sql.raw(ids.join(","));

  // 2) Saat, 3) gün, 4) tip, 5) haftalık seri — hepsi doktor bazlı tek sorguda
  const [hourRes, dowRes, typeRes, weekRes] = await Promise.all([
    db.execute(sql`
      select doctor_id, left(time,2) as hh, count(*)::int total
      from appointments
      where doctor_id in (${idList})
        and date >= (current_date - (${d} || ' days')::interval) and date <= current_date
      group by doctor_id, left(time,2)`),
    db.execute(sql`
      select doctor_id, extract(dow from date)::int as dow, count(*)::int total
      from appointments
      where doctor_id in (${idList})
        and date >= (current_date - (${d} || ' days')::interval) and date <= current_date
      group by doctor_id, extract(dow from date)`),
    db.execute(sql`
      select doctor_id, type::text as type, count(*)::int count
      from appointments
      where doctor_id in (${idList})
        and date >= (current_date - (${d} || ' days')::interval) and date <= current_date
      group by doctor_id, type`),
    db.execute(sql`
      select doctor_id, date_trunc('week', date)::date::text as week_start, count(*)::int total
      from appointments
      where doctor_id in (${idList})
        and date >= (current_date - (${sql.raw(String(TREND_WEEKS * 7))} || ' days')::interval)
        and date <= current_date
      group by doctor_id, date_trunc('week', date)
      order by week_start`),
  ]);
  const hourRows = (hourRes as unknown as { rows: Row[] }).rows;
  const dowRows = (dowRes as unknown as { rows: Row[] }).rows;
  const typeRows = (typeRes as unknown as { rows: Row[] }).rows;
  const weekRows = (weekRes as unknown as { rows: Row[] }).rows;

  const byDoctor = <T,>(rows: Row[], key: number) => rows.filter((r) => N(r.doctor_id) === key);

  const doctors: DoctorProfile[] = core.map((c) => {
    const id = N(c.doctor_id);
    const total = N(c.total);
    const geldi = N(c.geldi), gelmedi = N(c.gelmedi), ulasilamadi = N(c.ulasilamadi);
    const resolved = geldi + gelmedi + ulasilamadi;
    const activeDays = N(c.active_days);

    const hours: HourBucket[] = byDoctor(hourRows, id)
      .map((r) => ({ hour: String(r.hh), total: N(r.total) }))
      .sort((a, b) => a.hour.localeCompare(b.hour));
    const peak = [...hours].sort((a, b) => b.total - a.total)[0];
    const quiet = [...hours].sort((a, b) => a.total - b.total)[0];

    const dows: DowBucket[] = byDoctor(dowRows, id)
      .map((r) => ({ dow: N(r.dow), label: DOW_LABEL[N(r.dow)] ?? "?", total: N(r.total) }))
      .sort((a, b) => (a.dow === 0 ? 7 : a.dow) - (b.dow === 0 ? 7 : b.dow));
    const peakDow = [...dows].sort((a, b) => b.total - a.total)[0];

    const types: TypeBucket[] = byDoctor(typeRows, id)
      .map((r) => ({ type: String(r.type), label: TYPE_LABEL[String(r.type)] ?? String(r.type), count: N(r.count) }))
      .sort((a, b) => b.count - a.count);

    const weeks: WeekPoint[] = byDoctor(weekRows, id)
      .map((r) => ({ weekStart: String(r.week_start), total: N(r.total) }));
    // trend: son 6 hafta toplamı vs önceki 6 hafta toplamı
    const recent = weeks.slice(-6).reduce((s, w) => s + w.total, 0);
    const prior = weeks.slice(-12, -6).reduce((s, w) => s + w.total, 0);
    const trendPct = prior > 0 ? Math.round(((recent - prior) / prior) * 1000) / 10 : 0;

    return {
      doctorId: id,
      name: String(c.name),
      isActive: Boolean(c.is_active),
      total, resolved, geldi, gelmedi, ulasilamadi,
      iptal: N(c.iptal), bekliyor: N(c.bekliyor),
      noShowRate: rate(gelmedi, resolved),
      unreachableRate: rate(ulasilamadi, resolved),
      cancelRate: rate(N(c.iptal), total),
      activeDays,
      avgPerActiveDay: activeDays ? Math.round((total / activeDays) * 10) / 10 : 0,
      peakHour: peak ? `${peak.hour}:00` : null,
      quietHour: quiet ? `${quiet.hour}:00` : null,
      peakDow: peakDow ? peakDow.label : null,
      lastApptDate: c.last_date ? String(c.last_date) : null,
      trendPct,
      hours, dows, types, weeks,
    };
  });

  const appointments = doctors.reduce((s, d0) => s + d0.total, 0);
  const geldiTot = doctors.reduce((s, d0) => s + d0.geldi, 0);
  const gelmediTot = doctors.reduce((s, d0) => s + d0.gelmedi, 0);
  const ulasTot = doctors.reduce((s, d0) => s + d0.ulasilamadi, 0);

  return {
    windowDays,
    generatedAt: new Date().toISOString(),
    doctors,
    totals: {
      doctors: doctors.length,
      appointments,
      geldi: geldiTot,
      gelmedi: gelmediTot,
      overallNoShowRate: rate(gelmediTot, geldiTot + gelmediTot + ulasTot),
    },
    unavailableMetrics: UNAVAILABLE,
  };
}

const UNAVAILABLE = [
  "Gerçek randevu süresi (ort./medyan) — sistemde randevu bitiş saati/süre kolonu yok.",
  "Ortalama hasta bekleme süresi — ölçüm verisi tutulmuyor.",
  "Doktor gecikme eğilimi — check-in/başlangıç zaman damgası yok.",
];
