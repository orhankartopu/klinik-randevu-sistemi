import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { getCurrentTenantId } from "@/lib/tenant";
import { getNoShowRisk, type RiskRow } from "./no-show-risk";

export type QueueRow = {
  appointmentId: number;
  patientId: number;
  patientName: string | null;
  phone: string | null;
  doctorName: string | null;
  treatmentName: string | null;
  type: string;
  date: string;
  time: string;
  isToday: boolean;
  score: number;
  band: string;
  reasons: string[];
};
export type ConfirmationQueue = { rows: QueueRow[]; total: number; today: number };

/**
 * Teyit Arama Kuyruğu — yaklaşan (bugün..bugün+daysAhead) ve HENÜZ TEYİT EDİLMEMİŞ randevuları
 * no-show risk skoruna göre önceliklendirir. Temsilci arayıp sonucu işaretler.
 */
export async function getConfirmationQueue(daysAhead = 2): Promise<ConfirmationQueue> {
  const risk = await getNoShowRisk();
  const riskById = new Map<number, RiskRow>(risk.rows.map((r) => [r.appointmentId, r]));

  const tid = await getCurrentTenantId(); // Phase 2B-2 READ ISOLATION
  const near = (await db.execute(sql`
    select id,
      extract(isodow from date)::int dow,
      (date = (now() at time zone 'Europe/Istanbul')::date) is_today
    from appointments
    where status = 'bekliyor' and confirm_status is null
      and tenant_id = ${tid}
      and date >= (now() at time zone 'Europe/Istanbul')::date
      and date <= (now() at time zone 'Europe/Istanbul')::date + ${daysAhead}::int
  `) as unknown as { rows: { id: number; dow: number; is_today: boolean }[] }).rows;

  const rows: QueueRow[] = near.map((n) => {
    const rr = riskById.get(Number(n.id));
    const dow = Number(n.dow);
    const band = rr?.band ?? "orta";
    const reasons: string[] = [];
    if (dow === 5) reasons.push("Cuma günü");
    if (rr) {
      if (rr.type === "randevu" && rr.priorResolved === 0) reasons.push("İlk muayene");
      if (rr.priorNoShow > 0) reasons.push(`Geçmişte ${rr.priorNoShow} kez gelmedi`);
      for (const f of rr.factors.filter((x) => x.impact === "up").slice(0, 2)) {
        if (!reasons.includes(f.label)) reasons.push(f.label);
      }
    }
    if (band === "yuksek" && reasons.length === 0) reasons.push("Yüksek risk");
    return {
      appointmentId: Number(n.id),
      patientId: rr?.patientId ?? 0,
      patientName: rr?.patientName ?? null,
      phone: rr?.phone ?? null,
      doctorName: rr?.doctorName ?? null,
      treatmentName: rr?.treatmentName ?? null,
      type: rr?.type ?? "randevu",
      date: rr?.date ?? "",
      time: rr?.time ?? "",
      isToday: Boolean(n.is_today),
      score: rr?.score ?? 0,
      band,
      reasons,
    };
  });

  // Öncelik: bugün olanlar önce, sonra risk skoru yüksekten düşüğe
  rows.sort((a, b) => (Number(b.isToday) - Number(a.isToday)) || (b.score - a.score));
  return { rows, total: rows.length, today: rows.filter((r) => r.isToday).length };
}

export type WinbackRow = {
  appointmentId: number;
  patientId: number;
  patientName: string | null;
  phone: string | null;
  treatmentName: string | null;
  type: string;
  daysAgo: number;
  valueBand: "yuksek" | "orta" | "dusuk" | null;
  reasons: string[];
};
export type WinbackQueue = { rows: WinbackRow[]; total: number };

const ONCELIK_RE = /(hemoroid|basur|fist[üu]l|si[ğg]il|fissür|fissur)/i;

/**
 * Geri Kazanım Kuyruğu — son `days` günde gelmeyen (no-show) VE sonrasında yeniden randevu
 * ALMAMIŞ hastalar (hasta başına en güncel no-show). Öncelik: öncelikli tedavi > değerli hasta > yenilik.
 * Gelir yalnız SIRALAMA/bant içindir; ham TL asla dışarı verilmez.
 */
export async function getWinbackQueue(days = 90): Promise<WinbackQueue> {
  const tid = await getCurrentTenantId(); // Phase 2B-2 READ ISOLATION
  const raw = (await db.execute(sql`
    with noshow as (
      select distinct on (a.patient_id)
        a.id, a.patient_id, a.date, a.type, p.full_name, p.phone, p.phone_key10, t.name treatment_name
      from appointments a
      join patients p on p.id = a.patient_id
      left join treatments t on t.id = a.treatment_id
      where a.status = 'gelmedi'
        and a.tenant_id = ${tid}
        and a.date >= (now() at time zone 'Europe/Istanbul')::date - ${days}::int
        and a.winback_status is null
        and not exists (
          select 1 from appointments b
          where b.patient_id = a.patient_id and b.date > a.date
            and (b.status in ('geldi','bekliyor') or b.date >= (now() at time zone 'Europe/Istanbul')::date)
        )
      order by a.patient_id, a.date desc
    )
    select n.id, n.patient_id, n.full_name, n.phone, n.type, n.treatment_name,
      ((now() at time zone 'Europe/Istanbul')::date - n.date)::int days_ago,
      e.total_revenue_tl
    from noshow n
    left join patient_medisis_enrichment e on e.phone_key10 = n.phone_key10
  `) as unknown as { rows: Record<string, unknown>[] }).rows;

  const N = (v: unknown) => Number(v) || 0;
  const revs = raw.map((r) => (r.total_revenue_tl == null ? null : N(r.total_revenue_tl)))
    .filter((v): v is number => v != null && v > 0).sort((a, b) => a - b);
  const q = (p: number) => (revs.length ? revs[Math.min(revs.length - 1, Math.floor(p * revs.length))] : Infinity);
  const t1 = q(1 / 3), t2 = q(2 / 3);
  const bandOf = (rev: number | null): WinbackRow["valueBand"] =>
    rev == null || rev <= 0 ? null : rev >= t2 ? "yuksek" : rev >= t1 ? "orta" : "dusuk";

  const rows: WinbackRow[] = raw.map((r) => {
    const rev = r.total_revenue_tl == null ? null : N(r.total_revenue_tl);
    const band = bandOf(rev);
    const treatment = (r.treatment_name as string) ?? null;
    const daysAgo = N(r.days_ago);
    const reasons: string[] = [];
    if (treatment && ONCELIK_RE.test(treatment)) reasons.push("Öncelikli tedavi");
    if (band === "yuksek") reasons.push("Yüksek değerli hasta");
    else if (band === "orta") reasons.push("Orta değerli hasta");
    reasons.push(`${daysAgo} gün önce gelmedi`);
    return {
      appointmentId: N(r.id),
      patientId: N(r.patient_id),
      patientName: (r.full_name as string) ?? null,
      phone: (r.phone as string) ?? null,
      treatmentName: treatment,
      type: (r.type as string) ?? "randevu",
      daysAgo,
      valueBand: band,
      reasons,
    };
  });

  const prio = (r: WinbackRow) =>
    (r.reasons.includes("Öncelikli tedavi") ? 1000 : 0) +
    (r.valueBand === "yuksek" ? 100 : r.valueBand === "orta" ? 50 : 0) +
    Math.max(0, 90 - r.daysAgo);
  rows.sort((a, b) => prio(b) - prio(a));
  return { rows, total: rows.length };
}
