import "server-only";
import { desc, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { aiReports } from "@/lib/db/schema";
import type { CapacityIntel } from "@/lib/ai/capacity";

export const CAPACITY_DAYS = 60;

export type HourStat = { hour: string; total: number; geldi: number; kacti: number; noShowRate: number };
export type DowStat = { dow: number; label: string; total: number };
export type DoctorStat = { name: string; total: number; kacti: number; noShowRate: number };
export type TypeStat = { type: string; count: number };

export type CapacityMetrics = {
  days: number;
  totalAppts: number;
  overallNoShowRate: number;
  foreign: { turk: number; yabanci: number; foreignPct: number };
  hours: HourStat[];
  dows: DowStat[];
  doctors: DoctorStat[];
  types: TypeStat[];
  peakHour: string;
  quietHour: string;
  peakDow: string;
  lightDow: string;
};

export type CapacityView = {
  metrics: CapacityMetrics;
  report: (CapacityIntel & { createdAt: Date }) | null;
};

const DOW_LABEL: Record<number, string> = {
  1: "Pzt", 2: "Sal", 3: "Çar", 4: "Per", 5: "Cum", 6: "Cmt", 0: "Paz",
};

type Row = Record<string, unknown>;
const N = (v: unknown) => Number(v) || 0;
const rate = (kacti: number, total: number) => (total ? Math.round((kacti / total) * 100) : 0);

export async function getCapacityMetrics(days = CAPACITY_DAYS): Promise<CapacityMetrics> {
  const d = sql.raw(String(days));

  // Saat dağılımı (tüm tipler slot işgal eder; no-show randevu kalitesi)
  const hoursRes = await db.execute(sql`
    select left(time,2) as hh, count(*)::int total,
      count(*) filter (where status='geldi')::int geldi,
      count(*) filter (where status in ('gelmedi','ulasilamadi'))::int kacti
    from appointments
    where date >= now()::date - ${d} and status <> 'iptal'
    group by 1 order by 1`);
  const hours: HourStat[] = (((hoursRes as unknown as { rows?: Row[] }).rows) ?? []).map((r) => ({
    hour: String(r.hh ?? ""),
    total: N(r.total), geldi: N(r.geldi), kacti: N(r.kacti),
    noShowRate: rate(N(r.kacti), N(r.total)),
  }));

  const dowRes = await db.execute(sql`
    select extract(dow from date)::int dow, count(*)::int total
    from appointments where date >= now()::date - ${d} and status <> 'iptal'
    group by 1 order by 1`);
  const dows: DowStat[] = (((dowRes as unknown as { rows?: Row[] }).rows) ?? []).map((r) => ({
    dow: N(r.dow), label: DOW_LABEL[N(r.dow)] ?? String(r.dow), total: N(r.total),
  }));

  const docRes = await db.execute(sql`
    select coalesce(doc.name,'—') name, count(*)::int total,
      count(*) filter (where a.status in ('gelmedi','ulasilamadi'))::int kacti
    from appointments a left join doctors doc on doc.id=a.doctor_id
    where a.date >= now()::date - ${d} and a.status <> 'iptal'
    group by 1 order by 2 desc limit 12`);
  const doctors: DoctorStat[] = (((docRes as unknown as { rows?: Row[] }).rows) ?? []).map((r) => ({
    name: String(r.name ?? "—"), total: N(r.total), kacti: N(r.kacti),
    noShowRate: rate(N(r.kacti), N(r.total)),
  }));

  const typeRes = await db.execute(sql`
    select type, count(*)::int count from appointments
    where date >= now()::date - ${d} and status <> 'iptal' group by 1 order by 2 desc`);
  const types: TypeStat[] = (((typeRes as unknown as { rows?: Row[] }).rows) ?? []).map((r) => ({
    type: String(r.type ?? ""), count: N(r.count),
  }));

  const forRes = await db.execute(sql`
    select p.patient_type pt, count(*)::int count
    from appointments a join patients p on p.id=a.patient_id
    where a.date >= now()::date - ${d} and a.status <> 'iptal' group by 1`);
  const forRows = ((forRes as unknown as { rows?: Row[] }).rows) ?? [];
  const turk = N(forRows.find((r) => r.pt === "turk")?.count);
  const yabanci = N(forRows.find((r) => r.pt === "yabanci")?.count);

  const totalAppts = hours.reduce((s, h) => s + h.total, 0);
  const totalKacti = hours.reduce((s, h) => s + h.kacti, 0);
  const busyHours = hours.filter((h) => h.total > 0);
  const peakHour = busyHours.reduce((a, b) => (b.total > a.total ? b : a), busyHours[0] ?? { hour: "—", total: 0 } as HourStat).hour;
  const quietHour = busyHours.reduce((a, b) => (b.total < a.total ? b : a), busyHours[0] ?? { hour: "—", total: 0 } as HourStat).hour;
  const busyDows = dows.filter((x) => x.total > 0);
  const peakDow = busyDows.reduce((a, b) => (b.total > a.total ? b : a), busyDows[0] ?? { label: "—", total: 0 } as DowStat).label;
  const lightDow = busyDows.reduce((a, b) => (b.total < a.total ? b : a), busyDows[0] ?? { label: "—", total: 0 } as DowStat).label;

  return {
    days, totalAppts,
    overallNoShowRate: rate(totalKacti, totalAppts),
    foreign: { turk, yabanci, foreignPct: turk + yabanci ? Math.round((yabanci / (turk + yabanci)) * 100) : 0 },
    hours, dows, doctors, types,
    peakHour: peakHour + ":00", quietHour: quietHour + ":00", peakDow, lightDow,
  };
}

/** AI için metrikleri kompakt metne çevirir. */
export function capacityToText(m: CapacityMetrics): string {
  const hs = m.hours.map((h) => `${h.hour}:00 → ${h.total} randevu (geldi ${h.geldi}, kaçak ${h.kacti} = %${h.noShowRate})`).join("\n");
  const ds = m.dows.map((d) => `${d.label}: ${d.total}`).join(", ");
  const dr = m.doctors.slice(0, 8).map((d) => `${d.name}: ${d.total} (kaçak %${d.noShowRate})`).join("\n");
  const ts = m.types.map((t) => `${t.type} ${t.count}`).join(", ");
  return (
    `Dönem: son ${m.days} gün · Toplam randevu ${m.totalAppts} · Genel kaçak (no-show) oranı %${m.overallNoShowRate}\n` +
    `Yabancı hasta yükü: %${m.foreign.foreignPct} (yabancı ${m.foreign.yabanci}, türk ${m.foreign.turk})\n\n` +
    `SAAT DAĞILIMI:\n${hs}\n\nGÜN DAĞILIMI: ${ds}\n\nTİP DAĞILIMI: ${ts}\n\nDOKTOR YÜKÜ:\n${dr}`
  );
}

export async function getCapacityView(days = CAPACITY_DAYS): Promise<CapacityView> {
  const metrics = await getCapacityMetrics(days);
  const [ev] = await db
    .select()
    .from(aiReports)
    .where(eq(aiReports.kind, "capacity"))
    .orderBy(desc(aiReports.createdAt))
    .limit(1);
  return {
    metrics,
    report: ev?.content ? { ...(ev.content as CapacityIntel), createdAt: ev.createdAt } : null,
  };
}
