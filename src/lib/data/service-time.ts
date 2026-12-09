import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

/** Süre Takibi yalnızca Dr. Yasir Gözü içindir (aktif doktor kaydı). */
const YASIR_DOCTOR_ID = 16;

export type ServiceRow = {
  id: number;
  time: string;
  type: string;
  status: string;
  patientName: string | null;
  doctorName: string | null;
  treatmentName: string | null;
  startedAt: string | null;
  endedAt: string | null;
  durationMin: number | null;
};

export async function getTodayServiceList(types: string[]): Promise<ServiceRow[]> {
  const rows = (await db.execute(sql`
    select a.id, a.time, a.type, a.status,
      p.full_name patient_name, d.name doctor_name, t.name treatment_name,
      a.service_started_at, a.service_ended_at, a.service_duration_min
    from appointments a
    join patients p on p.id = a.patient_id
    left join doctors d on d.id = a.doctor_id
    left join treatments t on t.id = a.treatment_id
    where a.date = (now() at time zone 'Europe/Istanbul')::date
      and a.status <> 'iptal'
      and a.type::text = any(string_to_array(${types.join(",")}, ','))
      and a.doctor_id = ${YASIR_DOCTOR_ID}
    order by a.time
  `) as unknown as { rows: Record<string, unknown>[] }).rows;
  return rows.map((r) => ({
    id: Number(r.id),
    time: String(r.time ?? ""),
    type: String(r.type),
    status: String(r.status),
    patientName: (r.patient_name as string) ?? null,
    doctorName: (r.doctor_name as string) ?? null,
    treatmentName: (r.treatment_name as string) ?? null,
    startedAt: r.service_started_at ? new Date(r.service_started_at as string).toISOString() : null,
    endedAt: r.service_ended_at ? new Date(r.service_ended_at as string).toISOString() : null,
    durationMin: r.service_duration_min == null ? null : Number(r.service_duration_min),
  }));
}

export type DurationStat = {
  type: string;
  label: string;
  n: number;
  avgMin: number;
  medianMin: number;
  minMin: number;
  maxMin: number;
};

export async function getDurationStats(types: string[], days = 30): Promise<DurationStat[]> {
  const rows = (await db.execute(sql`
    select a.type, coalesce(t.name, a.type::text) label,
      count(*)::int n,
      round(avg(a.service_duration_min))::int avg_min,
      round(percentile_cont(0.5) within group (order by a.service_duration_min))::int median_min,
      min(a.service_duration_min)::int min_min,
      max(a.service_duration_min)::int max_min
    from appointments a
    left join treatments t on t.id = a.treatment_id
    where a.service_duration_min is not null
      and a.service_duration_min between 1 and 600
      and a.date >= (now() at time zone 'Europe/Istanbul')::date - ${days}::int
      and a.type::text = any(string_to_array(${types.join(",")}, ','))
      and a.doctor_id = ${YASIR_DOCTOR_ID}
    group by a.type, coalesce(t.name, a.type::text)
    order by a.type, n desc
  `) as unknown as { rows: Record<string, unknown>[] }).rows;
  return rows.map((r) => ({
    type: String(r.type),
    label: String(r.label),
    n: Number(r.n) || 0,
    avgMin: Number(r.avg_min) || 0,
    medianMin: Number(r.median_min) || 0,
    minMin: Number(r.min_min) || 0,
    maxMin: Number(r.max_min) || 0,
  }));
}
