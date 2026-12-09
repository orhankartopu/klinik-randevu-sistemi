import "server-only";
import { desc, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { aiReports } from "@/lib/db/schema";
import type { CeoBrief } from "@/lib/ai/ceo-brief";

export const BIZ_DAYS = 90;

export type Funnel = {
  lead: number; cagri: number; randevu: number; randevuGeldi: number;
  operasyon: number; operasyonGeldi: number;
  leadToRandevu: number; showRate: number; noShowRate: number;
  randevuToOp: number; leadToOp: number; cagriPerLead: number;
};
export type Segment = { key: string; lead: number; operasyon: number; convPct: number };
export type Channel = { key: string; lead: number; operasyon: number; convPct: number };
export type TreatmentRow = { name: string; op: number; share: number };

export type BusinessSnapshot = {
  days: number;
  funnel: Funnel;
  funnelPrev: Funnel;
  segments: Segment[];
  channels: Channel[];
  treatments: TreatmentRow[];
  report: (CeoBrief & { createdAt: Date }) | null;
};

type Row = Record<string, unknown>;
const N = (v: unknown) => Number(v) || 0;
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const rate1 = (a: number, b: number) => (b ? Math.round((a / b) * 10) / 10 : 0);

async function funnelFor(from: number, to: number): Promise<Funnel> {
  const f = sql.raw(String(from));
  const t = sql.raw(String(to));
  // from..to gün önce aralığı (from > to; ör. 90..0 = son 90 gün, 180..90 = önceki 90 gün)
  const res = await db.execute(sql`
    select
      (select count(*)::int from patients where created_at >= now() - ${f} * interval '1 day' and created_at < now() - ${t} * interval '1 day') lead,
      (select count(*)::int from call_logs where started_at >= now() - ${f} * interval '1 day' and started_at < now() - ${t} * interval '1 day') cagri,
      (select count(*)::int from appointments where type='randevu' and status<>'iptal' and date >= now()::date - ${f} and date < now()::date - ${t}) randevu,
      (select count(*)::int from appointments where type='randevu' and status='geldi' and date >= now()::date - ${f} and date < now()::date - ${t}) randevu_geldi,
      (select count(*)::int from appointments where type='operasyon' and status<>'iptal' and date >= now()::date - ${f} and date < now()::date - ${t}) operasyon,
      (select count(*)::int from appointments where type='operasyon' and status='geldi' and date >= now()::date - ${f} and date < now()::date - ${t}) operasyon_geldi`);
  const r = (((res as unknown as { rows?: Row[] }).rows) ?? [{}])[0];
  const lead = N(r.lead), cagri = N(r.cagri), randevu = N(r.randevu);
  const randevuGeldi = N(r.randevu_geldi), operasyon = N(r.operasyon), operasyonGeldi = N(r.operasyon_geldi);
  return {
    lead, cagri, randevu, randevuGeldi, operasyon, operasyonGeldi,
    leadToRandevu: pct(randevu, lead),
    showRate: pct(randevuGeldi, randevu),
    noShowRate: randevu ? 100 - pct(randevuGeldi, randevu) : 0,
    randevuToOp: pct(operasyon, randevu),
    leadToOp: pct(operasyonGeldi, lead),
    cagriPerLead: rate1(cagri, lead),
  };
}

export async function getBusinessSnapshot(days = BIZ_DAYS): Promise<Omit<BusinessSnapshot, "report">> {
  const funnel = await funnelFor(days, 0);
  const funnelPrev = await funnelFor(days * 2, days);
  const d = sql.raw(String(days));

  // Segment: türk/yabancı lead + operasyon
  const segLead = await db.execute(sql`
    select patient_type pt, count(*)::int lead from patients
    where created_at >= now() - ${d} * interval '1 day' group by 1`);
  const segOp = await db.execute(sql`
    select p.patient_type pt, count(*)::int op from appointments a join patients p on p.id=a.patient_id
    where a.type='operasyon' and a.status<>'iptal' and a.date >= now()::date - ${d} group by 1`);
  const segLeadRows = ((segLead as unknown as { rows?: Row[] }).rows) ?? [];
  const segOpRows = ((segOp as unknown as { rows?: Row[] }).rows) ?? [];
  const segments: Segment[] = ["turk", "yabanci"].map((k) => {
    const lead = N(segLeadRows.find((r) => r.pt === k)?.lead);
    const operasyon = N(segOpRows.find((r) => r.pt === k)?.op);
    return { key: k, lead, operasyon, convPct: pct(operasyon, lead) };
  });

  // Kanal: call_type lead + operasyon
  const chLead = await db.execute(sql`
    select call_type ct, count(*)::int lead from patients
    where created_at >= now() - ${d} * interval '1 day' group by 1`);
  const chOp = await db.execute(sql`
    select p.call_type ct, count(*)::int op from appointments a join patients p on p.id=a.patient_id
    where a.type='operasyon' and a.status<>'iptal' and a.date >= now()::date - ${d} group by 1`);
  const chLeadRows = ((chLead as unknown as { rows?: Row[] }).rows) ?? [];
  const chOpRows = ((chOp as unknown as { rows?: Row[] }).rows) ?? [];
  const chKeys = Array.from(new Set(chLeadRows.map((r) => String(r.ct))));
  const channels: Channel[] = chKeys.map((k) => {
    const lead = N(chLeadRows.find((r) => String(r.ct) === k)?.lead);
    const operasyon = N(chOpRows.find((r) => String(r.ct) === k)?.op);
    return { key: k, lead, operasyon, convPct: pct(operasyon, lead) };
  }).sort((a, b) => b.lead - a.lead);

  // Tedavi kırılımı
  const trRes = await db.execute(sql`
    select t.name, count(*)::int op from appointments a join treatments t on t.id=a.treatment_id
    where a.type='operasyon' and a.status<>'iptal' and a.date >= now()::date - ${d} group by 1 order by 2 desc limit 8`);
  const trRows = ((trRes as unknown as { rows?: Row[] }).rows) ?? [];
  const totalOp = trRows.reduce((s, r) => s + N(r.op), 0) || funnel.operasyon || 1;
  const treatments: TreatmentRow[] = trRows.map((r) => ({
    name: String(r.name ?? ""), op: N(r.op), share: pct(N(r.op), totalOp),
  }));

  return { days, funnel, funnelPrev, segments, channels, treatments };
}

/** Snapshot'ı CEO-brifi AI'ı için zengin metne çevirir. */
export function snapshotToText(s: Omit<BusinessSnapshot, "report">): string {
  const f = s.funnel, p = s.funnelPrev;
  const delta = (cur: number, prev: number) => {
    if (!prev) return "";
    const d = Math.round(((cur - prev) / prev) * 100);
    return ` (önceki döneme göre ${d >= 0 ? "+" : ""}${d}%)`;
  };
  const seg = s.segments.map((x) => `  ${x.key}: ${x.lead} lead → ${x.operasyon} operasyon = %${x.convPct} dönüşüm`).join("\n");
  const ch = s.channels.map((x) => `  ${x.key}: ${x.lead} lead → ${x.operasyon} op = %${x.convPct}`).join("\n");
  const tr = s.treatments.map((x) => `  ${x.name}: ${x.op} (%${x.share})`).join("\n");
  return (
    `DÖNEM: son ${s.days} gün (operasyon = ana gelir/değer birimi)\n\n` +
    `HUNİ:\n` +
    `  Lead (yeni hasta): ${f.lead}${delta(f.lead, p.lead)}\n` +
    `  Çağrı: ${f.cagri} (lead başına ${f.cagriPerLead} çağrı)\n` +
    `  Randevu: ${f.randevu} → Lead→Randevu dönüşümü %${f.leadToRandevu} (önceki %${p.leadToRandevu})\n` +
    `  Randevuya geliş: ${f.randevuGeldi} → geliş oranı %${f.showRate}, NO-SHOW %${f.noShowRate}\n` +
    `  Operasyon (rezerve): ${f.operasyon}, gerçekleşen: ${f.operasyonGeldi}${delta(f.operasyonGeldi, p.operasyonGeldi)}\n` +
    `  Randevu→Operasyon %${f.randevuToOp} · GENEL Lead→Operasyon %${f.leadToOp} (önceki %${p.leadToOp})\n\n` +
    `SEGMENT (türk vs yabancı):\n${seg}\n\n` +
    `KANAL (kayıt kaynağı):\n${ch}\n\n` +
    `EN ÇOK OPERASYONA GİDEN TEDAVİLER:\n${tr}`
  );
}

export async function getBusinessIntel(days = BIZ_DAYS): Promise<BusinessSnapshot> {
  const snap = await getBusinessSnapshot(days);
  const [ev] = await db
    .select().from(aiReports).where(eq(aiReports.kind, "ceo")).orderBy(desc(aiReports.createdAt)).limit(1);
  return { ...snap, report: ev?.content ? { ...(ev.content as CeoBrief), createdAt: ev.createdAt } : null };
}
