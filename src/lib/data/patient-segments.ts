import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

/**
 * Hasta Davranış Segmentasyonu (Lab / Beta) — KURAL TABANLI, şeffaf (spec §8, §9).
 * Segmentler kara-kutu clustering ile DEĞİL, açık istatistiksel eşiklerle tanımlanır;
 * her segmentin kuralı ve davranış ortalamaları (gerçek veriden) gösterilir.
 * Amaç tıbbi değil, operasyonel: randevu davranışını anlamak.
 */

export type SegmentKey = "randevusuz" | "yeni" | "duzenli" | "seyrek" | "yuksek_noshow" | "pasif";

export type SegmentStat = {
  key: SegmentKey;
  label: string;
  rule: string;         // insan-okur eşik tanımı (şeffaflık)
  n: number;
  pctAll: number;       // tüm hastalar içinde %
  pctActive: number;    // aktif (randevu geçmişi olan, pasif olmayan) içinde %
  avgResolved: number;
  avgCame: number;
  avgNoShow: number;
  segNoShowRate: number; // segmentin toplam no-show / toplam resolved (%)
  avgCancelled: number;
};

export type PatientSegmentData = {
  generatedAt: string;
  totalPatients: number;
  withAppointments: number;
  activePopulation: number; // yeni+duzenli+seyrek+yuksek_noshow
  segments: SegmentStat[];
};

type Row = Record<string, unknown>;
const N = (v: unknown) => Number(v) || 0;
const r1 = (v: number) => Math.round(v * 10) / 10;

const META: Record<SegmentKey, { label: string; rule: string; order: number }> = {
  duzenli:       { label: "Düzenli / Sadık",   rule: "≥4 gelme ve no-show ≤%10", order: 1 },
  seyrek:        { label: "Seyrek Gelen",       rule: "randevu geçmişi var ama düzenli/pasif değil", order: 2 },
  yeni:          { label: "Yeni Hasta",         rule: "ilk randevu son 60 günde, ≤1 sonuçlanmış", order: 3 },
  yuksek_noshow: { label: "Yüksek No-show",     rule: "≥3 sonuçlanmış ve no-show ≥%34", order: 4 },
  pasif:         { label: "Pasif / Kayıp",      rule: "son randevu 1 yıldan eski", order: 5 },
  randevusuz:    { label: "Randevusuz Kayıt",   rule: "hiç randevusu yok (lead/kayıt)", order: 6 },
};

export async function getPatientSegments(): Promise<PatientSegmentData> {
  const res = await db.execute(sql`
    with pf as (
      select p.id,
        count(a.id) filter (where a.status in ('geldi','gelmedi','ulasilamadi'))::int resolved,
        count(a.id) filter (where a.status='geldi')::int came,
        count(a.id) filter (where a.status='gelmedi')::int noshow,
        count(a.id) filter (where a.status='iptal')::int cancelled,
        max(a.date) last_date, min(a.date) first_date, count(a.id)::int total
      from patients p
      left join appointments a on a.patient_id = p.id
      group by p.id
    ),
    seg as (
      select *,
        case
          when total = 0 then 'randevusuz'
          when first_date >= current_date - 60 and resolved <= 1 then 'yeni'
          when last_date < current_date - 365 then 'pasif'
          when resolved >= 3 and noshow::float / nullif(resolved,0) >= 0.34 then 'yuksek_noshow'
          when resolved >= 4 and noshow::float / nullif(resolved,0) <= 0.10 then 'duzenli'
          else 'seyrek'
        end as segment
      from pf
    )
    select segment,
      count(*)::int n,
      avg(resolved)::float avg_resolved,
      avg(came)::float avg_came,
      avg(noshow)::float avg_noshow,
      avg(cancelled)::float avg_cancelled,
      sum(noshow)::int sum_noshow,
      sum(resolved)::int sum_resolved
    from seg group by segment`);

  const rows = (res as unknown as { rows: Row[] }).rows;
  const byKey = new Map<string, Row>();
  for (const row of rows) byKey.set(String(row.segment), row);

  const totalPatients = rows.reduce((s, r) => s + N(r.n), 0);
  const withAppointments = totalPatients - N(byKey.get("randevusuz")?.n);
  const ACTIVE_KEYS: SegmentKey[] = ["yeni", "duzenli", "seyrek", "yuksek_noshow"];
  const activePopulation = ACTIVE_KEYS.reduce((s, k) => s + N(byKey.get(k)?.n), 0);

  const segments: SegmentStat[] = (Object.keys(META) as SegmentKey[]).map((key) => {
    const row = byKey.get(key);
    const n = N(row?.n);
    const sumResolved = N(row?.sum_resolved);
    return {
      key,
      label: META[key].label,
      rule: META[key].rule,
      n,
      pctAll: totalPatients ? r1((n / totalPatients) * 100) : 0,
      pctActive: activePopulation && ACTIVE_KEYS.includes(key) ? r1((n / activePopulation) * 100) : 0,
      avgResolved: r1(N(row?.avg_resolved)),
      avgCame: r1(N(row?.avg_came)),
      avgNoShow: Math.round(N(row?.avg_noshow) * 100) / 100,
      segNoShowRate: sumResolved ? r1((N(row?.sum_noshow) / sumResolved) * 100) : 0,
      avgCancelled: Math.round(N(row?.avg_cancelled) * 100) / 100,
    };
  }).sort((a, b) => META[a.key].order - META[b.key].order);

  return {
    generatedAt: new Date().toISOString(),
    totalPatients,
    withAppointments,
    activePopulation,
    segments,
  };
}
