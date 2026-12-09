import "server-only";
import { and, asc, desc, eq, gte, isNotNull, isNull, lt, ne, sql } from "drizzle-orm";
import { currentTenantWhere } from "@/lib/tenant";
import { db } from "@/lib/db";
import {
  appointments, patients, doctors, treatments, users, nurseFollowupNotes, nurseLocalExams,
} from "@/lib/db/schema";
import type { AppointmentType } from "@/lib/db/schema";

/** Bugün (TR) MUAYENEYE (randevu tipi) gelmiş ('geldi') hastalar — lokal muayene seçim havuzu (tekilleştirilmiş). */
export async function getTodayGeldiPatients(): Promise<{ id: number; name: string; phone: string | null }[]> {
  const today = new Date().toLocaleString("sv-SE", { timeZone: "Europe/Istanbul" }).slice(0, 10);
  const rows = await db
    .selectDistinct({ id: patients.id, name: patients.fullName, phone: patients.phone })
    .from(appointments)
    .innerJoin(patients, eq(appointments.patientId, patients.id))
    .where(and(
      eq(appointments.date, today),
      eq(appointments.status, "geldi"),
      eq(appointments.type, "randevu"),
      await currentTenantWhere(appointments),
    ))
    .orderBy(asc(patients.fullName));
  return rows;
}

export type TodayLocalExamRow = {
  id: number;
  patientId: number;
  patientName: string | null;
  nurseName: string | null;
  note: string | null;
  time: string; // HH:MM (TR)
};

/** Bugün (TR) eklenen lokal muayeneler — Hemşire İşlemleri sayfasında gösterilir. */
export async function getTodayLocalExams(): Promise<TodayLocalExamRow[]> {
  const today = new Date().toLocaleString("sv-SE", { timeZone: "Europe/Istanbul" }).slice(0, 10);
  const rows = await db
    .select({
      id: nurseLocalExams.id,
      patientId: nurseLocalExams.patientId,
      patientName: patients.fullName,
      nurseName: users.name,
      note: nurseLocalExams.note,
      time: sql<string>`to_char(${nurseLocalExams.createdAt} AT TIME ZONE 'Europe/Istanbul', 'HH24:MI')`,
    })
    .from(nurseLocalExams)
    .innerJoin(patients, eq(nurseLocalExams.patientId, patients.id))
    .leftJoin(users, eq(nurseLocalExams.nurseId, users.id))
    .where(and(
      sql`(${nurseLocalExams.createdAt} AT TIME ZONE 'Europe/Istanbul')::date = ${today}`,
      await currentTenantWhere(nurseLocalExams),
    ))
    .orderBy(desc(nurseLocalExams.createdAt));
  return rows;
}

const RELEVANT_TYPES: AppointmentType[] = ["operasyon", "kontrol", "seans"];

/** Kıl dönmesi KONTROL'leri hemşire kuyruğunda gösterilmiyor (operasyon/seans etkilenmez). */
const EXCLUDED_TREATMENT_KEYWORDS = ["kıl dönmesi"];
function isExcludedTreatment(treatmentName: string | null): boolean {
  if (!treatmentName) return false;
  const lower = treatmentName.toLowerCase();
  return EXCLUDED_TREATMENT_KEYWORDS.some((kw) => lower.includes(kw));
}

export type NurseQueueRow = {
  appointmentId: number;
  patientId: number;
  patientName: string | null;
  doctorId: number | null;
  doctorName: string | null;
  treatmentName: string | null;
  type: AppointmentType;
  time: string;
  noteId: number | null;
  note: string | null;
  kontrolBitti: boolean;
  plannedAt: Date | null;
  nurseName: string | null;
  /** Hastaya gelecek tarihli (bugünden sonra) kontrol/seans randevusu verilmiş mi? */
  followupGiven?: boolean;
};

/** Bugün (TR) "geldi" olan opr/kontrol/seans — hemşirenin işlem yapacağı liste. */
export async function getNurseQueueToday(): Promise<NurseQueueRow[]> {
  const today = new Date().toLocaleString("sv-SE", { timeZone: "Europe/Istanbul" }).slice(0, 10);
  const rows = await db
    .select({
      appointmentId: appointments.id,
      patientId: appointments.patientId,
      patientName: patients.fullName,
      doctorId: appointments.doctorId,
      doctorName: doctors.name,
      treatmentName: treatments.name,
      type: appointments.type,
      time: appointments.time,
      noteId: nurseFollowupNotes.id,
      note: nurseFollowupNotes.note,
      kontrolBitti: nurseFollowupNotes.kontrolBitti,
      plannedAt: nurseFollowupNotes.plannedAt,
      nurseName: users.name,
      followupGiven: sql<boolean>`exists (select 1 from appointments f where f.patient_id = ${appointments.patientId} and f.type in ('kontrol','seans') and f.status <> 'iptal' and f.date > ${today})`,
    })
    .from(appointments)
    .innerJoin(patients, eq(appointments.patientId, patients.id))
    .leftJoin(doctors, eq(appointments.doctorId, doctors.id))
    .leftJoin(treatments, eq(appointments.treatmentId, treatments.id))
    .leftJoin(nurseFollowupNotes, eq(nurseFollowupNotes.appointmentId, appointments.id))
    .leftJoin(users, eq(nurseFollowupNotes.nurseId, users.id))
    .where(and(eq(appointments.date, today), eq(appointments.status, "geldi"), await currentTenantWhere(appointments)))
    .orderBy(asc(appointments.time));

  return rows
    .filter((r) => RELEVANT_TYPES.includes(r.type))
    .filter((r) => !(r.type === "kontrol" && isExcludedTreatment(r.treatmentName)))
    .map((r) => ({ ...r, kontrolBitti: r.kontrolBitti ?? false }));
}

export type NurseQueueHistoryRow = NurseQueueRow & { date: string };

/** Dünden geriye — "geldi" olan opr/kontrol/seans geçmişi (en yeni tarih önce). */
export async function getNurseQueueHistory(): Promise<NurseQueueHistoryRow[]> {
  const today = new Date().toLocaleString("sv-SE", { timeZone: "Europe/Istanbul" }).slice(0, 10);
  const rows = await db
    .select({
      appointmentId: appointments.id,
      patientId: appointments.patientId,
      patientName: patients.fullName,
      doctorId: appointments.doctorId,
      doctorName: doctors.name,
      treatmentName: treatments.name,
      type: appointments.type,
      date: appointments.date,
      time: appointments.time,
      noteId: nurseFollowupNotes.id,
      note: nurseFollowupNotes.note,
      kontrolBitti: nurseFollowupNotes.kontrolBitti,
      plannedAt: nurseFollowupNotes.plannedAt,
      nurseName: users.name,
    })
    .from(appointments)
    .innerJoin(patients, eq(appointments.patientId, patients.id))
    .leftJoin(doctors, eq(appointments.doctorId, doctors.id))
    .leftJoin(treatments, eq(appointments.treatmentId, treatments.id))
    .leftJoin(nurseFollowupNotes, eq(nurseFollowupNotes.appointmentId, appointments.id))
    .leftJoin(users, eq(nurseFollowupNotes.nurseId, users.id))
    .where(and(lt(appointments.date, today), eq(appointments.status, "geldi"), await currentTenantWhere(appointments)))
    .orderBy(desc(appointments.date), asc(appointments.time));

  return rows
    .filter((r) => RELEVANT_TYPES.includes(r.type))
    .filter((r) => !(r.type === "kontrol" && isExcludedTreatment(r.treatmentName)))
    .map((r) => ({ ...r, kontrolBitti: r.kontrolBitti ?? false }));
}

export type PatientNurseNoteRow = {
  noteId: number;
  appointmentId: number;
  appointmentDate: string;
  appointmentType: AppointmentType;
  treatmentName: string | null;
  note: string | null;
  kontrolBitti: boolean;
  nurseName: string | null;
  createdAt: Date;
  plannedAt: Date | null;
  correctionNote: string | null;
  correctionAt: Date | null;
  correctionAcknowledgedAt: Date | null;
};

/** Bir hastaya bugüne kadar hangi hemşirenin ne zaman baktığı — hasta detay sayfası için. */
export async function getPatientNurseNotes(patientId: number): Promise<PatientNurseNoteRow[]> {
  const rows = await db
    .select({
      noteId: nurseFollowupNotes.id,
      appointmentId: appointments.id,
      appointmentDate: appointments.date,
      appointmentType: appointments.type,
      treatmentName: treatments.name,
      note: nurseFollowupNotes.note,
      kontrolBitti: nurseFollowupNotes.kontrolBitti,
      nurseName: users.name,
      createdAt: nurseFollowupNotes.createdAt,
      plannedAt: nurseFollowupNotes.plannedAt,
      correctionNote: nurseFollowupNotes.correctionNote,
      correctionAt: nurseFollowupNotes.correctionAt,
      correctionAcknowledgedAt: nurseFollowupNotes.correctionAcknowledgedAt,
    })
    .from(nurseFollowupNotes)
    .innerJoin(appointments, eq(nurseFollowupNotes.appointmentId, appointments.id))
    .leftJoin(treatments, eq(appointments.treatmentId, treatments.id))
    .leftJoin(users, eq(nurseFollowupNotes.nurseId, users.id))
    .where(and(eq(nurseFollowupNotes.patientId, patientId), await currentTenantWhere(nurseFollowupNotes)))
    .orderBy(desc(nurseFollowupNotes.createdAt));

  return rows.map((r) => ({ ...r, kontrolBitti: r.kontrolBitti ?? false }));
}

export type RepQueueRow = {
  noteId: number;
  appointmentId: number;
  patientId: number;
  patientName: string | null;
  doctorName: string | null;
  treatmentName: string | null;
  type: AppointmentType;
  apptDate: string;
  note: string;
  nurseName: string | null;
  createdAt: Date;
};

/** Temsilcinin planlaması (gerçek randevuyu oluşturması) gereken, henüz işaretlenmemiş notlar. */
export async function getPendingRepQueue(): Promise<RepQueueRow[]> {
  const rows = await db
    .select({
      noteId: nurseFollowupNotes.id,
      appointmentId: nurseFollowupNotes.appointmentId,
      patientId: nurseFollowupNotes.patientId,
      patientName: patients.fullName,
      doctorName: doctors.name,
      treatmentName: treatments.name,
      type: appointments.type,
      apptDate: appointments.date,
      note: nurseFollowupNotes.note,
      nurseName: users.name,
      createdAt: nurseFollowupNotes.createdAt,
    })
    .from(nurseFollowupNotes)
    .innerJoin(patients, eq(nurseFollowupNotes.patientId, patients.id))
    .innerJoin(appointments, eq(nurseFollowupNotes.appointmentId, appointments.id))
    .leftJoin(doctors, eq(appointments.doctorId, doctors.id))
    .leftJoin(treatments, eq(appointments.treatmentId, treatments.id))
    .leftJoin(users, eq(nurseFollowupNotes.nurseId, users.id))
    .where(
      and(
        isNull(nurseFollowupNotes.plannedAt),
        eq(nurseFollowupNotes.kontrolBitti, false),
        ne(nurseFollowupNotes.note, ""),
        await currentTenantWhere(nurseFollowupNotes),
      ),
    )
    .orderBy(asc(nurseFollowupNotes.createdAt));

  return rows
    .filter((r) => r.note != null)
    .map((r) => ({ ...r, note: r.note as string }));
}

export async function getPendingRepQueueCount(): Promise<number> {
  const rows = await getPendingRepQueue();
  return rows.length;
}

export type PendingCorrectionRow = {
  noteId: number;
  appointmentId: number;
  patientId: number;
  patientName: string | null;
  treatmentName: string | null;
  originalNote: string | null;
  correctionNote: string;
  nurseName: string | null;
  correctionAt: Date;
};

/** Planlanmış bir nota sonradan eklenen, henüz "gördüm/revize ettim" denmemiş düzeltmeler. */
export async function getPendingCorrections(): Promise<PendingCorrectionRow[]> {
  const rows = await db
    .select({
      noteId: nurseFollowupNotes.id,
      appointmentId: nurseFollowupNotes.appointmentId,
      patientId: nurseFollowupNotes.patientId,
      patientName: patients.fullName,
      treatmentName: treatments.name,
      originalNote: nurseFollowupNotes.note,
      correctionNote: nurseFollowupNotes.correctionNote,
      nurseName: users.name,
      correctionAt: nurseFollowupNotes.correctionAt,
    })
    .from(nurseFollowupNotes)
    .innerJoin(patients, eq(patients.id, nurseFollowupNotes.patientId))
    .innerJoin(appointments, eq(appointments.id, nurseFollowupNotes.appointmentId))
    .leftJoin(treatments, eq(treatments.id, appointments.treatmentId))
    .leftJoin(users, eq(users.id, nurseFollowupNotes.nurseId))
    .where(and(isNotNull(nurseFollowupNotes.correctionNote), isNull(nurseFollowupNotes.correctionAcknowledgedAt), await currentTenantWhere(nurseFollowupNotes)))
    .orderBy(desc(nurseFollowupNotes.correctionAt));

  return rows
    .filter((r): r is typeof r & { correctionNote: string; correctionAt: Date } => !!r.correctionNote && !!r.correctionAt);
}

export async function getPendingCorrectionsCount(): Promise<number> {
  const rows = await getPendingCorrections();
  return rows.length;
}

export type NursePerformanceRow = {
  nurseId: number;
  nurseName: string;
  total: number;
  operasyon: number;
  kontrol: number;
  seans: number;
  kontrolBitti: number;
  lokalMuayene: number;
};

/** Hangi hemşire kaç işleme not girdi — verilen tarih aralığında (from..to dahil). */
export async function getNursePerformance({ from, to }: { from: string; to: string }): Promise<NursePerformanceRow[]> {
  const fromDate = new Date(from);
  const toExclusive = new Date(new Date(to).getTime() + 86400000); // to gününün tamamı dahil
  const rows = await db
    .select({
      nurseId: nurseFollowupNotes.nurseId,
      nurseName: users.name,
      type: appointments.type,
      kontrolBitti: nurseFollowupNotes.kontrolBitti,
    })
    .from(nurseFollowupNotes)
    .innerJoin(users, eq(nurseFollowupNotes.nurseId, users.id))
    .innerJoin(appointments, eq(nurseFollowupNotes.appointmentId, appointments.id))
    .where(and(gte(nurseFollowupNotes.createdAt, fromDate), lt(nurseFollowupNotes.createdAt, toExclusive), await currentTenantWhere(nurseFollowupNotes)));

  const byNurse = new Map<number, NursePerformanceRow>();
  for (const r of rows) {
    if (!RELEVANT_TYPES.includes(r.type)) continue; // notlar yalnız opr/kontrol/seans için oluşur (savunma amaçlı)
    let row = byNurse.get(r.nurseId);
    if (!row) {
      row = { nurseId: r.nurseId, nurseName: r.nurseName, total: 0, operasyon: 0, kontrol: 0, seans: 0, kontrolBitti: 0, lokalMuayene: 0 };
      byNurse.set(r.nurseId, row);
    }
    row.total++;
    row[r.type as "operasyon" | "kontrol" | "seans"]++;
    if (r.kontrolBitti) row.kontrolBitti++;
  }

  // Lokal muayeneler (ayrı tablo) — aynı aralıkta hemşire başına say, toplamına ekle.
  const leRows = await db
    .select({ nurseId: nurseLocalExams.nurseId, nurseName: users.name })
    .from(nurseLocalExams)
    .innerJoin(users, eq(nurseLocalExams.nurseId, users.id))
    .where(and(gte(nurseLocalExams.createdAt, fromDate), lt(nurseLocalExams.createdAt, toExclusive), await currentTenantWhere(nurseLocalExams)));
  for (const r of leRows) {
    let row = byNurse.get(r.nurseId);
    if (!row) {
      row = { nurseId: r.nurseId, nurseName: r.nurseName, total: 0, operasyon: 0, kontrol: 0, seans: 0, kontrolBitti: 0, lokalMuayene: 0 };
      byNurse.set(r.nurseId, row);
    }
    row.total++;
    row.lokalMuayene++;
  }

  return [...byNurse.values()].sort((a, b) => b.total - a.total);
}
