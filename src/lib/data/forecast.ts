import "server-only";
import { desc, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { aiReports } from "@/lib/db/schema";
import type { ForecastIntel } from "@/lib/ai/forecast";
import { linearRegression, type SimulationBase } from "@/lib/data/forecast-sim";

export const FORECAST_WEEKS = 12;

export type MetricForecast = {
  key: string;
  label: string;
  series: { hafta: string; value: number }[];
  forecastNext: number; // önümüzdeki hafta beklenen (son 4 tam hafta ort.)
  trendPct: number; // son 4 hafta vs önceki 4 hafta (% değişim)
  /** 12 haftalık lineer regresyon — kısa vadeli ort.'un ötesinde YAPISAL eğilim. */
  regression: { slope: number; intercept: number; r2: number };
};

export type FunnelStats = {
  windowDays: number;
  randevuGelenHasta: number;
  operasyonaDonen: number;
  randevuToOperasyonPct: number;
};

export type ForecastData = {
  weeks: number;
  metrics: MetricForecast[];
  funnel: FunnelStats;
  simBase: SimulationBase;
  report: (ForecastIntel & { createdAt: Date }) | null;
};

type Row = Record<string, unknown>;
const N = (v: unknown) => Number(v) || 0;

const METRICS: { key: string; label: string; col: string }[] = [
  { key: "yeni_hasta", label: "Yeni Hasta", col: "yeni_hasta" },
  { key: "cagri", label: "Çağrı", col: "cagri" },
  { key: "randevu", label: "Randevu", col: "randevu" },
  { key: "operasyon", label: "Operasyon", col: "operasyon" },
];

function summarize(values: number[]) {
  const avg = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
  const last4 = values.slice(-4);
  const prev4 = values.slice(-8, -4);
  const a4 = avg(last4);
  const p4 = avg(prev4);
  return {
    forecastNext: Math.round(a4),
    trendPct: p4 ? Math.round(((a4 - p4) / p4) * 100) : 0,
  };
}

/** Son FORECAST_WEEKS TAM haftanın (mevcut yarım hafta hariç) metrik serisi + basit tahmin. */
export async function getForecastMetrics(weeks = FORECAST_WEEKS): Promise<MetricForecast[]> {
  const span = sql.raw(String(weeks * 7));
  // Not: eski sürüm hafta başına 4 correlated subquery çalıştırıp her birinde
  // date_trunc(sütun) ile fonksiyon-sarmalı karşılaştırma yapıyordu → indeks
  // kullanılamıyor, tablolar (patients 232k, appointments 121k) 12×4 kez SEQ SCAN
  // ediliyordu (~2.5 sn). Bunun yerine her tabloyu range filtresiyle TEK kez tarayıp
  // hafta bazında GROUP BY yapıp hafta serisine LEFT JOIN ediyoruz (~70 ms).
  const res = await db.execute(sql`
    with wk as (
      select generate_series(
        date_trunc('week', now())::date - ${span},
        date_trunc('week', now())::date - 7,
        interval '7 day'
      )::date w
    ),
    p as (
      select date_trunc('week', created_at)::date w, count(*)::int n
      from patients where created_at >= date_trunc('week', now())::date - ${span}
      group by 1
    ),
    c as (
      select date_trunc('week', started_at)::date w, count(*)::int n
      from call_logs where started_at >= date_trunc('week', now())::date - ${span}
      group by 1
    ),
    r as (
      select date_trunc('week', a.date)::date w, count(*)::int n
      from appointments a
      where a.date >= date_trunc('week', now())::date - ${span} and a.type='randevu' and a.status<>'iptal'
      group by 1
    ),
    o as (
      select date_trunc('week', a.date)::date w, count(*)::int n
      from appointments a
      where a.date >= date_trunc('week', now())::date - ${span} and a.type='operasyon' and a.status<>'iptal'
      group by 1
    )
    select to_char(wk.w, 'DD.MM') hafta, wk.w,
      coalesce(p.n, 0) yeni_hasta,
      coalesce(c.n, 0) cagri,
      coalesce(r.n, 0) randevu,
      coalesce(o.n, 0) operasyon
    from wk
    left join p on p.w = wk.w
    left join c on c.w = wk.w
    left join r on r.w = wk.w
    left join o on o.w = wk.w
    order by wk.w`);
  const rows = ((res as unknown as { rows?: Row[] }).rows) ?? [];

  return METRICS.map((m) => {
    const series = rows.map((r) => ({ hafta: String(r.hafta ?? ""), value: N(r[m.col]) }));
    const values = series.map((s) => s.value);
    const { forecastNext, trendPct } = summarize(values);
    const regression = linearRegression(values);
    return { key: m.key, label: m.label, series, forecastNext, trendPct, regression };
  });
}

/**
 * Randevu→Operasyon dönüşüm oranı — TEK, genel oran olarak raporlanır (haftalık kohort
 * kırılımı DEĞİL): son haftaların kohortu henüz "olgunlaşmadığı" için haftalık dönüşüm
 * oranı yanıltıcı olurdu (yeni gelen hasta henüz operasyona dönüşmemiş olabilir, düşük
 * görünür). windowDays boyunca "geldi" durumundaki randevu hastalarının kaçının HERHANGİ
 * bir zamanda operasyona döndüğüne bakılır.
 */
export async function getFunnelStats(windowDays = 84): Promise<FunnelStats> {
  const d = sql.raw(String(windowDays));
  const res = await db.execute(sql`
    with randevu_gelen as (
      select distinct patient_id from appointments
      where type='randevu' and status='geldi' and date >= now()::date - ${d}
    ),
    operasyon_alan as (
      select distinct patient_id from appointments where type='operasyon' and status<>'iptal'
    )
    select count(*)::int randevu_gelen_hasta,
      (select count(*)::int from randevu_gelen r join operasyon_alan o on o.patient_id = r.patient_id) operasyona_donen
    from randevu_gelen`);
  const row = (((res as unknown as { rows?: Row[] }).rows) ?? [])[0] ?? {};
  const randevuGelenHasta = N(row.randevu_gelen_hasta);
  const operasyonaDonen = N(row.operasyona_donen);
  return {
    windowDays,
    randevuGelenHasta,
    operasyonaDonen,
    randevuToOperasyonPct: randevuGelenHasta ? Math.round((operasyonaDonen / randevuGelenHasta) * 1000) / 10 : 0,
  };
}

/**
 * Simülatörün gerçek girdi oranları — hepsi geçmiş veriden ÖLÇÜLDÜ, uydurulmadı.
 * activeRepCount/avgRandevuPerRepPerWeek: son 12 hafta, atanmış randevu üreten temsilciler.
 * avgApptsPerExtraHour: son 60 gün, saat-gün başına ortalama randevu yoğunluğu.
 * maxWeeklyOperasyonCeiling/avgWeeklyOperasyon: son 26 hafta, fiilen ULAŞILMIŞ tavan (proxy).
 */
export async function getSimulationBase(currentWeeklyRandevu: number): Promise<SimulationBase> {
  const repRes = await db.execute(sql`
    select count(distinct representative_id)::int aktif_temsilci,
      count(*) filter (where type='randevu' and status<>'iptal')::int toplam_randevu
    from appointments where date >= now()::date - 84 and representative_id is not null`);
  const repRow = (((repRes as unknown as { rows?: Row[] }).rows) ?? [])[0] ?? {};
  const activeRepCount = N(repRow.aktif_temsilci);
  const avgRandevuPerRepPerWeek = activeRepCount ? N(repRow.toplam_randevu) / 12 / activeRepCount : 0;

  const funnel = await getFunnelStats(84);

  const hourRes = await db.execute(sql`
    select avg(cnt)::float ort from (
      select left(time,2) hh, date, count(*) cnt
      from appointments where date >= now()::date - 60 and status <> 'iptal'
      group by 1,2
    ) t`);
  const avgApptsPerExtraHour = N((((hourRes as unknown as { rows?: Row[] }).rows) ?? [])[0]?.ort);

  const ceilRes = await db.execute(sql`
    with wk as (
      select date_trunc('week',date)::date w, count(*)::int n from appointments
      where type='operasyon' and status<>'iptal' and date >= now()::date - 182
      group by 1
    )
    select max(n)::int mx, avg(n)::float ort from wk`);
  const ceilRow = (((ceilRes as unknown as { rows?: Row[] }).rows) ?? [])[0] ?? {};

  return {
    activeRepCount,
    avgRandevuPerRepPerWeek: Math.round(avgRandevuPerRepPerWeek * 10) / 10,
    randevuToOperasyonRate: funnel.randevuToOperasyonPct / 100,
    avgApptsPerExtraHour: Math.round(avgApptsPerExtraHour * 100) / 100,
    maxWeeklyOperasyonCeiling: N(ceilRow.mx),
    avgWeeklyOperasyon: Math.round(N(ceilRow.ort) * 10) / 10,
    currentWeeklyRandevu,
  };
}

/** AI için tahmin serisini + gerçek dönüşüm/kapasite oranlarını kompakt metne çevirir. */
export function forecastToText(metrics: MetricForecast[], funnel: FunnelStats, sim: SimulationBase): string {
  const seriesText = metrics
    .map((m) => {
      const s = m.series.map((x) => `${x.hafta}:${x.value}`).join("  ");
      const yon = m.trendPct > 3 ? "↑ artış" : m.trendPct < -3 ? "↓ düşüş" : "→ sabit";
      const reg = m.regression;
      return `${m.label} (haftalık): ${s}\n  → Önümüzdeki hafta beklenen (son-4-hafta ort.): ~${m.forecastNext} (${yon} %${Math.abs(m.trendPct)})\n  → 12 haftalık yapısal eğilim: haftada ${reg.slope >= 0 ? "+" : ""}${reg.slope} (R²=${reg.r2})`;
    })
    .join("\n\n");

  const gercekOranlar =
    `\n\nGERÇEK ÖLÇÜLMÜŞ ORANLAR (bunları kullan, uydurma):\n` +
    `- Randevu→Operasyon dönüşüm oranı: %${funnel.randevuToOperasyonPct} (son ${funnel.windowDays} gün, ${funnel.randevuGelenHasta} hastadan ${funnel.operasyonaDonen} operasyona döndü)\n` +
    `- Aktif temsilci sayısı: ${sim.activeRepCount}, temsilci başına haftalık ort. randevu: ${sim.avgRandevuPerRepPerWeek}\n` +
    `- Saat başına ort. randevu yoğunluğu: ${sim.avgApptsPerExtraHour}\n` +
    `- Haftalık operasyon: mevcut ortalama ${sim.avgWeeklyOperasyon}, geçmişte ulaşılmış TAVAN ${sim.maxWeeklyOperasyonCeiling}\n` +
    `- Mevcut haftalık randevu talebi (yaklaşık): ${sim.currentWeeklyRandevu}`;

  return seriesText + gercekOranlar;
}

export async function getForecastData(weeks = FORECAST_WEEKS): Promise<ForecastData> {
  const metrics = await getForecastMetrics(weeks);
  const randevuMetric = metrics.find((m) => m.key === "randevu");
  const funnel = await getFunnelStats(weeks * 7);
  const simBase = await getSimulationBase(randevuMetric?.forecastNext ?? 0);

  const [ev] = await db
    .select()
    .from(aiReports)
    .where(eq(aiReports.kind, "forecast"))
    .orderBy(desc(aiReports.createdAt))
    .limit(1);
  return {
    weeks,
    metrics,
    funnel,
    simBase,
    report: ev?.content ? { ...(ev.content as ForecastIntel), createdAt: ev.createdAt } : null,
  };
}
