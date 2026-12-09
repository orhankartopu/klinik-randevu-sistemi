import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

/**
 * No-show Risk Skoru (Lab / Beta) — AÇIKLANABİLİR, LLM'siz, saf istatistik.
 * Her randevu için risk yüzdesi GERÇEK geçmiş oranlardan hesaplanır (spec §5, §20):
 *   - hastanın kişisel no-show geçmişi (empirical-Bayes shrinkage ile taban orana harmanlanır)
 *   - işlem tipi taban oranı, saat dilimi oranı, gün oranı, geçmiş "ulaşılamadı"
 * Skor TIBBİ bir karar değildir; yalnızca operasyonel öneri (hatırlatma) içindir.
 * Açıklamadaki her faktör gerçekten skoru etkileyen ve ölçülmüş bir sayıdır — uydurma yok.
 */

export const RISK_WINDOW_DAYS = 14;
const BASELINE_DAYS = 365;
const SHRINK_K = 4; // hasta geçmişi bu kadar randevudan azsa taban orana çekilir

export type RiskFactor = { label: string; impact: "up" | "down" | "neutral" };
export type RiskBand = "dusuk" | "orta" | "yuksek";

export type RiskRow = {
  appointmentId: number;
  patientId: number;
  patientName: string | null;
  phone: string | null;
  doctorName: string | null;
  treatmentName: string | null;
  type: string;
  date: string;
  time: string;
  score: number;        // 0-100 (%)
  band: RiskBand;
  factors: RiskFactor[];
  priorResolved: number;
  priorNoShow: number;
  recommendReminder: boolean;
};

export type NoShowRiskData = {
  windowDays: number;
  generatedAt: string;
  rows: RiskRow[];
  baselines: { overall: number; byType: Record<string, number> };
  summary: { total: number; yuksek: number; orta: number; dusuk: number };
};

type Row = Record<string, unknown>;
const N = (v: unknown) => Number(v) || 0;
const pctOf = (a: number, b: number) => (b ? a / b : 0);
const clamp = (v: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, v));

const DOW_LABEL: Record<number, string> = { 1:"Pazartesi",2:"Salı",3:"Çarşamba",4:"Perşembe",5:"Cuma",6:"Cumartesi",0:"Pazar" };
const TYPE_LABEL: Record<string, string> = { randevu:"Muayene", kontrol:"Kontrol", seans:"Seans", operasyon:"Operasyon" };

function band(score: number): RiskBand {
  if (score >= 25) return "yuksek";
  if (score >= 10) return "orta";
  return "dusuk";
}

export async function getNoShowRisk(windowDays = RISK_WINDOW_DAYS): Promise<NoShowRiskData> {
  const w = sql.raw(String(Math.max(1, Math.floor(windowDays))));
  const bd = sql.raw(String(BASELINE_DAYS));

  // 1) Baseline oranlar (son 365 gün, sonuçlanmış): genel, tip, saat, gün
  const [typeRes, hourRes, dowRes, overallRes] = await Promise.all([
    db.execute(sql`select type::text t, count(*) filter (where status='gelmedi')::int ns, count(*) filter (where status in ('geldi','gelmedi','ulasilamadi'))::int rs from appointments where date >= current_date - ${bd} and date < current_date group by type`),
    db.execute(sql`select left(time,2) hh, count(*) filter (where status='gelmedi')::int ns, count(*) filter (where status in ('geldi','gelmedi','ulasilamadi'))::int rs from appointments where date >= current_date - ${bd} and date < current_date group by left(time,2)`),
    db.execute(sql`select extract(dow from date)::int dow, count(*) filter (where status='gelmedi')::int ns, count(*) filter (where status in ('geldi','gelmedi','ulasilamadi'))::int rs from appointments where date >= current_date - ${bd} and date < current_date group by extract(dow from date)`),
    db.execute(sql`select count(*) filter (where status='gelmedi')::int ns, count(*) filter (where status in ('geldi','gelmedi','ulasilamadi'))::int rs from appointments where date >= current_date - ${bd} and date < current_date`),
  ]);
  const typeRate = new Map<string, number>();
  for (const r of (typeRes as unknown as { rows: Row[] }).rows) typeRate.set(String(r.t), pctOf(N(r.ns), N(r.rs)));
  const hourRate = new Map<string, number>();
  for (const r of (hourRes as unknown as { rows: Row[] }).rows) hourRate.set(String(r.hh), pctOf(N(r.ns), N(r.rs)));
  const dowRate = new Map<number, number>();
  for (const r of (dowRes as unknown as { rows: Row[] }).rows) dowRate.set(N(r.dow), pctOf(N(r.ns), N(r.rs)));
  const oRow = (overallRes as unknown as { rows: Row[] }).rows[0] ?? {};
  const overall = pctOf(N(oRow.ns), N(oRow.rs));

  // 2) Yaklaşan bekleyen randevular
  const upcomingRes = await db.execute(sql`
    select a.id, a.patient_id, p.full_name, p.phone, d.name doctor_name, t.name treatment_name,
      a.type::text type, a.date::text date, a.time
    from appointments a
    join patients p on p.id = a.patient_id
    left join doctors d on d.id = a.doctor_id
    left join treatments t on t.id = a.treatment_id
    where a.status='bekliyor' and a.date >= current_date and a.date < current_date + ${w}
    order by a.date, a.time`);
  const upcoming = (upcomingRes as unknown as { rows: Row[] }).rows;
  const patientIds = [...new Set(upcoming.map((r) => N(r.patient_id)))];

  // 3) Bu hastaların geçmiş (bugünden önceki) sonuç geçmişi
  const histMap = new Map<number, { resolved: number; noshow: number; unreachable: number }>();
  if (patientIds.length) {
    const idList = sql.raw(patientIds.join(","));
    const histRes = await db.execute(sql`
      select patient_id,
        count(*) filter (where status in ('geldi','gelmedi','ulasilamadi'))::int resolved,
        count(*) filter (where status='gelmedi')::int noshow,
        count(*) filter (where status='ulasilamadi')::int unreachable
      from appointments where patient_id in (${idList}) and date < current_date
      group by patient_id`);
    for (const r of (histRes as unknown as { rows: Row[] }).rows) {
      histMap.set(N(r.patient_id), { resolved: N(r.resolved), noshow: N(r.noshow), unreachable: N(r.unreachable) });
    }
  }

  // 4) Skorla
  const rows: RiskRow[] = upcoming.map((r) => {
    const type = String(r.type);
    const hh = String(r.time).slice(0, 2);
    const dow = new Date(String(r.date) + "T00:00:00").getDay();
    const tRate = typeRate.get(type) ?? overall;
    const hRate = hourRate.get(hh) ?? overall;
    const dRate = dowRate.get(dow) ?? overall;
    const hist = histMap.get(N(r.patient_id)) ?? { resolved: 0, noshow: 0, unreachable: 0 };

    // Empirical-Bayes: hasta oranını taban (tip) orana çek
    const personalRate = hist.resolved ? pctOf(hist.noshow, hist.resolved) : tRate;
    const wPersonal = hist.resolved / (hist.resolved + SHRINK_K);
    const blended = wPersonal * personalRate + (1 - wPersonal) * tRate;

    // Bağlamsal ayarlamalar (saat & gün sapması ortalamaya göre), küçük ağırlık
    const hourAdj = (hRate - overall) * 0.5;
    const dowAdj = (dRate - overall) * 0.3;
    // ulaşılamadı sinyali de az-veri için shrinkage ile yumuşatılır (1/2 gibi seyrek geçmiş
    // tek başına yüksek risk üretmesin — no-show bileşeniyle aynı wPersonal ağırlığı)
    const unreachAdj = hist.resolved ? wPersonal * pctOf(hist.unreachable, hist.resolved) * 0.4 : 0;

    let score = clamp((blended + hourAdj + dowAdj + unreachAdj) * 100);
    score = Math.round(score * 10) / 10;

    // Açıklama faktörleri — sadece gerçekten etkileyenler, gerçek sayılarla
    const factors: RiskFactor[] = [];
    if (hist.resolved >= 2) {
      factors.push({
        label: `Hasta geçmişi: ${hist.noshow}/${hist.resolved} no-show (%${Math.round(personalRate * 100)})`,
        impact: personalRate > tRate ? "up" : personalRate < tRate ? "down" : "neutral",
      });
    } else {
      factors.push({ label: `Yeni/az geçmişli hasta — ${TYPE_LABEL[type] ?? type} taban oranı %${Math.round(tRate * 100)}`, impact: "neutral" });
    }
    if (Math.round(hRate * 100) !== Math.round(overall * 100)) {
      factors.push({ label: `${hh}:00 dilimi no-show %${Math.round(hRate * 100)} (genel %${Math.round(overall * 100)})`, impact: hRate > overall ? "up" : "down" });
    }
    if (Math.round(dRate * 100) !== Math.round(overall * 100)) {
      factors.push({ label: `${DOW_LABEL[dow]} no-show %${Math.round(dRate * 100)}`, impact: dRate > overall ? "up" : "down" });
    }
    if (hist.unreachable >= 1) {
      factors.push({ label: `Geçmişte ${hist.unreachable} kez ulaşılamadı`, impact: "up" });
    }

    const b = band(score);
    return {
      appointmentId: N(r.id),
      patientId: N(r.patient_id),
      patientName: r.full_name ? String(r.full_name) : null,
      phone: r.phone ? String(r.phone) : null,
      doctorName: r.doctor_name ? String(r.doctor_name) : null,
      treatmentName: r.treatment_name ? String(r.treatment_name) : null,
      type, date: String(r.date), time: String(r.time),
      score, band: b, factors,
      priorResolved: hist.resolved, priorNoShow: hist.noshow,
      recommendReminder: b === "yuksek",
    };
  });

  // Riske göre sırala (yüksekten düşüğe)
  rows.sort((a, b) => b.score - a.score);

  const byType: Record<string, number> = {};
  for (const [k, v] of typeRate) byType[k] = Math.round(v * 1000) / 10;

  return {
    windowDays,
    generatedAt: new Date().toISOString(),
    rows,
    baselines: { overall: Math.round(overall * 1000) / 10, byType },
    summary: {
      total: rows.length,
      yuksek: rows.filter((r) => r.band === "yuksek").length,
      orta: rows.filter((r) => r.band === "orta").length,
      dusuk: rows.filter((r) => r.band === "dusuk").length,
    },
  };
}
