import "server-only";
import { and, asc, eq, like } from "drizzle-orm";
import { db } from "@/lib/db";
import { appointments, activityLogs, doctors } from "@/lib/db/schema";
import type { AppointmentType } from "@/lib/db/schema";

// Kontrol/opr geldiğinde altına özel not düşülen tedaviler (kullanıcı tanımı, 2026-08-11).
const GS_TREATMENT_ID = 86; // Genital Siğil Tedavisi
const KDS_TREATMENT_ID = 17; // Ameliyatsız Kıl Dönmesi Tedavisi ("KDS" = Kıl Dönmesi Seansı/kontrolü)

const TYPE_LABEL: Record<AppointmentType, string> = {
  randevu: "muayene", kontrol: "kontrol", seans: "seans", operasyon: "opr",
};

export type DailyBrief = {
  doctorId: number;
  doctorName: string;
  date: string;
  firstAppt: { time: string; type: AppointmentType } | null;
  counts: Record<AppointmentType, { geliyor: number; ulasilamadi: number; iptal: number }>;
  gsOperasyon: number; // operasyon.geliyor içindeki GS alt kümesi
  kdsKontrol: number; // kontrol.geliyor içindeki KDS alt kümesi
  ertelenenSeans: number; // bu tarihe planlıyken başka güne taşınan seans (bkz not)
  ertelenenKontrol: number;
};

/**
 * "Ertelendi": bu tarihe planlıyken audit logunda BAŞKA bir tarihe taşındığı görülen
 * randevu sayısı. Yalnız 2026-08-11'den (eski tarihin loglanmaya başladığı andan)
 * SONRAKİ taşımaları yakalar — eski kayıtlarda önceki tarih tutulmuyordu.
 */
async function countPostponedAway(doctorId: number, date: string, type: AppointmentType): Promise<number> {
  const rows = await db
    .select({ detail: activityLogs.detail })
    .from(activityLogs)
    .where(
      and(
        eq(activityLogs.action, "randevu_duzenle"),
        like(activityLogs.detail, `%önceki tarih: ${date}%`),
        like(activityLogs.detail, `(${type}%`),
      ),
    );
  return rows.length;
}

export async function getDailyBrief(doctorId: number, date: string): Promise<DailyBrief> {
  const [doc] = await db.select({ name: doctors.name }).from(doctors).where(eq(doctors.id, doctorId));

  const rows = await db
    .select({
      type: appointments.type,
      status: appointments.status,
      time: appointments.time,
      treatmentId: appointments.treatmentId,
    })
    .from(appointments)
    .where(and(eq(appointments.doctorId, doctorId), eq(appointments.date, date)))
    .orderBy(asc(appointments.time));

  const counts: DailyBrief["counts"] = {
    randevu: { geliyor: 0, ulasilamadi: 0, iptal: 0 },
    kontrol: { geliyor: 0, ulasilamadi: 0, iptal: 0 },
    seans: { geliyor: 0, ulasilamadi: 0, iptal: 0 },
    operasyon: { geliyor: 0, ulasilamadi: 0, iptal: 0 },
  };
  let gsOperasyon = 0;
  let kdsKontrol = 0;
  let firstAppt: DailyBrief["firstAppt"] = null;

  for (const r of rows) {
    if (r.status === "iptal") counts[r.type].iptal++;
    else if (r.status === "ulasilamadi") counts[r.type].ulasilamadi++;
    else counts[r.type].geliyor++;

    if (r.status !== "iptal") {
      if (!firstAppt) firstAppt = { time: r.time, type: r.type };
      if (r.type === "operasyon" && r.treatmentId === GS_TREATMENT_ID) gsOperasyon++;
      if (r.type === "kontrol" && r.treatmentId === KDS_TREATMENT_ID) kdsKontrol++;
    }
  }

  const [ertelenenSeans, ertelenenKontrol] = await Promise.all([
    countPostponedAway(doctorId, date, "seans"),
    countPostponedAway(doctorId, date, "kontrol"),
  ]);

  return {
    doctorId, doctorName: doc?.name ?? `Doktor #${doctorId}`, date,
    firstAppt, counts, gsOperasyon, kdsKontrol, ertelenenSeans, ertelenenKontrol,
  };
}

/** Tek doktorun bölümü — başlık + madde listesi, KAPANIŞ İMZASI YOK (birleştirilmiş
 *  mesajda tüm doktor blokları tek imzayı paylaşır, bkz formatCombinedDailyBrief). */
function formatBriefBlock(b: DailyBrief, dayWord: "Yarın" | "Bugün"): string {
  const cleanName = b.doctorName.replace(/^OP\.\s*DR\.?\s*/i, "").trim();
  const lines: string[] = [];
  const head = b.firstAppt
    ? `${dayWord} Dr ${cleanName} için Poliklinik ${b.firstAppt.time} ${TYPE_LABEL[b.firstAppt.type]} ile başlıyor`
    : `${dayWord} Dr ${cleanName} için Poliklinik'te randevu yok`;

  const c = b.counts;
  if (c.randevu.geliyor > 0) lines.push(`${c.randevu.geliyor} muayene geliyor`);
  if (c.randevu.ulasilamadi > 0) lines.push(`${c.randevu.ulasilamadi} muayene ulaşılamadı`);
  if (c.randevu.iptal > 0) lines.push(`${c.randevu.iptal} muayene iptal edildi`);

  if (c.operasyon.geliyor > 0) {
    lines.push(`${c.operasyon.geliyor} opr geliyor${b.gsOperasyon > 0 ? ` (${b.gsOperasyon} tanesi GS)` : ""}`);
  }

  if (b.kdsKontrol > 0) lines.push(`${b.kdsKontrol} kds kontrol geliyor`);
  const kontrolKalan = c.kontrol.geliyor - b.kdsKontrol;
  if (kontrolKalan > 0) lines.push(`${kontrolKalan} kontrol geliyor`);
  if (c.kontrol.iptal > 0) lines.push(`${c.kontrol.iptal} kontrol iptal edildi`);
  if (b.ertelenenKontrol > 0) lines.push(`${b.ertelenenKontrol} kontrol ertelendi`);

  if (c.seans.geliyor > 0 || b.ertelenenSeans > 0) {
    lines.push(
      b.ertelenenSeans > 0
        ? `${c.seans.geliyor} seans geliyor, ${b.ertelenenSeans} seans ertelendi`
        : `${c.seans.geliyor} seans geliyor`,
    );
  }
  if (c.seans.iptal > 0) lines.push(`${c.seans.iptal} seans iptal edildi`);

  const body = lines.map((l) => `* ${l}`).join("\n");
  return `${head}${lines.length ? "\n\n" + body : ""}`;
}

/** Tek doktor için — Bildirimler ekranındaki "Günlük Özet Oluştur" formu bunu kullanır. */
export function formatDailyBrief(b: DailyBrief, dayWord: "Yarın" | "Bugün" = "Yarın"): string {
  return `${formatBriefBlock(b, dayWord)}\n\nKolaylıklar Dilerim🌸`;
}

/** Birden fazla doktor — tek mesaj, her doktor kendi bloğunda, TEK ortak kapanış imzası
 *  (kullanıcının örneğiyle birebir aynı biçim: iki doktor bloğu art arda, sonda tek imza). */
export function formatCombinedDailyBrief(briefs: DailyBrief[], dayWord: "Yarın" | "Bugün"): string {
  const blocks = briefs.map((b) => formatBriefBlock(b, dayWord));
  return `${blocks.join("\n\n")}\n\nKolaylıklar Dilerim🌸`;
}

export async function getCombinedDailyBrief(doctorIds: number[], date: string): Promise<DailyBrief[]> {
  return Promise.all(doctorIds.map((id) => getDailyBrief(id, date)));
}
