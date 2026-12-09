import "server-only";
import { seesAllCenters } from "@/lib/constants";
import { tenantWhere, currentTenantWhere } from "@/lib/tenant";
import { cleanDoctorName, cleanTreatmentName } from "@/lib/utils";
import { and, eq, ne, gte, lte, ilike, or, asc, desc, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/lib/db";
import {
  appointments,
  patients,
  doctors,
  treatments,
  insurances,
  users,
  centers,
  reminders,
} from "@/lib/db/schema";
import type { SessionUser } from "@/lib/auth";
import type { AppointmentType, AppointmentStatus } from "@/lib/db/schema";

export type AppointmentFilters = {
  date?: string; // aralık başlangıcı (verilmezse bugün)
  dateTo?: string; // aralık bitişi (verilmezse = date, tek gün)
  centerId?: number;
  branchId?: number;
  doctorId?: number;
  type?: AppointmentType;
  status?: AppointmentStatus;
  q?: string;
  sort?: string;
  dir?: "asc" | "desc";
  /** true ise iptaller de gösterilir. Varsayılan: TÜM iptaller gizli. */
  showCancelled?: boolean;
};

export type AppointmentRow = {
  id: number;
  date: string;
  time: string;
  type: AppointmentType;
  status: AppointmentStatus;
  note: string | null;
  patientId: number;
  patientName: string;
  attentionNote: string | null;
  phone: string;
  city: string | null;
  doctorName: string | null;
  treatmentName: string | null;
  insuranceName: string | null;
  repName: string | null;
  bookedByName: string | null;
  bookedByRole: string | null;
  centerName: string | null;
  reminderCount: number;
  messageSent: boolean;
};

export type AppointmentStats = {
  toplam: number;
  geldi: number;
  ulasilamadi: number;
  bekliyor: number;
  kontrol: number;
  seans: number;
  operasyon: number;
  randevu: number;
  randevuKalan: number; // tür=randevu ve durum=bekliyor (henüz gelmemiş) — "kaç randevu kaldı"
  kontrolKalan: number;
  seansKalan: number;
  operasyonKalan: number;
  // Bugün (TR) muayeneye GELMİŞ (randevu=geldi) VE operasyonu BUGÜN olan hastalar.
  operasyonBugunGelen: number;
};

function scopeConditions(session: SessionUser): SQL[] {
  const conds: SQL[] = [];
  // Phase 2B-2 READ ISOLATION: tenant zorunlu (platform hariç). baseConditions
  // bunu çağırdığından hem liste hem istatistik sorguları kapsanır.
  const ts = tenantWhere(appointments, session);
  if (ts) conds.push(ts);
  if (!seesAllCenters(session.role) && session.centerId) {
    conds.push(eq(appointments.centerId, session.centerId));
  }
  return conds;
}

function baseConditions(
  session: SessionUser,
  f: AppointmentFilters,
): SQL[] {
  const conds = scopeConditions(session);
  if (f.date) {
    conds.push(gte(appointments.date, f.date));
    conds.push(lte(appointments.date, f.dateTo ?? f.date));
  }
  if (f.centerId) conds.push(eq(appointments.centerId, f.centerId));
  if (f.branchId) conds.push(eq(doctors.branchId, f.branchId));
  if (f.doctorId) conds.push(eq(appointments.doctorId, f.doctorId));
  return conds;
}

/** Tablo başlığı tıklamasına göre sıralama ifadesi (kolon + yön). */
function orderExpr(f: AppointmentFilters) {
  const map = {
    saat: appointments.time,
    tip: appointments.type,
    ad: patients.fullName,
    telefon: patients.phone,
    il: patients.city,
    doktor: doctors.name,
    hastalik: treatments.name,
    sigorta: insurances.name,
    merkez: centers.name,
    temsilci: users.name,
    durum: appointments.status,
  } as const;
  const col = map[(f.sort ?? "saat") as keyof typeof map] ?? appointments.time;
  return f.dir === "desc" ? desc(col) : asc(col);
}

export async function getAppointments(
  session: SessionUser,
  f: AppointmentFilters,
): Promise<{ rows: AppointmentRow[]; stats: AppointmentStats }> {
  const reminderCountSq = sql<number>`(
    select count(*)::int from ${reminders}
    where ${reminders.patientId} = ${appointments.patientId}
  )`;
  const bookedByUser = alias(users, "booked_by_user");

  // Tablo koşulları: tarih ARALIĞI (date..dateTo) + tip/arama.
  const tableConds = scopeConditions(session);
  if (f.centerId) tableConds.push(eq(appointments.centerId, f.centerId));
  if (f.branchId) tableConds.push(eq(doctors.branchId, f.branchId));
  if (f.doctorId) tableConds.push(eq(appointments.doctorId, f.doctorId));
  if (f.type) tableConds.push(eq(appointments.type, f.type));
  if (f.q) {
    const term = `%${f.q}%`;
    tableConds.push(
      or(ilike(patients.fullName, term), ilike(patients.phone, term))!,
    );
  }
  if (f.date) {
    tableConds.push(gte(appointments.date, f.date));
    tableConds.push(lte(appointments.date, f.dateTo ?? f.date));
  }

  // İptaller VARSAYILAN olarak gizli; yalnızca "İptalleri göster" (showCancelled)
  // açıkken veya durum filtresi doğrudan bir durumu seçtiğinde görünür.
  if (f.status) {
    tableConds.push(eq(appointments.status, f.status));
  } else if (!f.showCancelled) {
    tableConds.push(ne(appointments.status, "iptal"));
  }

  const rows = await db
    .select({
      id: appointments.id,
      date: appointments.date,
      time: appointments.time,
      type: appointments.type,
      status: appointments.status,
      note: appointments.note,
      patientId: appointments.patientId,
      patientName: patients.fullName,
      attentionNote: patients.attentionNote,
      phone: patients.phone,
      city: patients.city,
      doctorName: doctors.name,
      treatmentName: treatments.name,
      insuranceName: insurances.name,
      repName: users.name,
      bookedByName: bookedByUser.name,
      bookedByRole: bookedByUser.role,
      centerName: centers.name,
      reminderCount: reminderCountSq,
      messageSent: appointments.messageSent,
    })
    .from(appointments)
    .innerJoin(patients, eq(appointments.patientId, patients.id))
    .leftJoin(doctors, eq(appointments.doctorId, doctors.id))
    .leftJoin(treatments, eq(appointments.treatmentId, treatments.id))
    .leftJoin(insurances, eq(patients.insuranceId, insurances.id))
    .leftJoin(users, eq(appointments.representativeId, users.id))
    .leftJoin(bookedByUser, eq(appointments.bookedById, bookedByUser.id))
    .leftJoin(centers, eq(appointments.centerId, centers.id))
    .where(tableConds.length ? and(...tableConds) : undefined)
    .orderBy(orderExpr(f), asc(appointments.time));

  // İstatistik: form filtreleri (tip/durum/arama hariç)
  const statConds = baseConditions(session, f);
  const statRows = await db
    .select({
      type: appointments.type,
      status: appointments.status,
    })
    .from(appointments)
    .leftJoin(doctors, eq(appointments.doctorId, doctors.id))
    .where(statConds.length ? and(...statConds) : undefined);

  // "Bugün gelip operasyon": operasyon tarihi BUGÜN (TR) olan, iptal olmayan VE aynı
  // hasta bugün muayeneye (randevu) GELMİŞ (status=geldi) olan operasyonlar. Yani
  // "bugün gelip muayene olmuş ve bugün operasyonu olacak" hasta sayısı. Kaydın ne zaman
  // açıldığından bağımsız. Scope (merkez/şube/doktor) korunur.
  const opTodayConds = scopeConditions(session);
  if (f.centerId) opTodayConds.push(eq(appointments.centerId, f.centerId));
  if (f.branchId) opTodayConds.push(eq(doctors.branchId, f.branchId));
  if (f.doctorId) opTodayConds.push(eq(appointments.doctorId, f.doctorId));
  opTodayConds.push(eq(appointments.type, "operasyon"));
  opTodayConds.push(ne(appointments.status, "iptal"));
  opTodayConds.push(
    sql`${appointments.date} = (timezone('Europe/Istanbul', now()))::date`,
  );
  opTodayConds.push(
    sql`exists (
      select 1 from ${appointments} r
      where r.patient_id = ${appointments.patientId}
        and r.type = 'randevu' and r.status = 'geldi'
        and r.date = (timezone('Europe/Istanbul', now()))::date
    )`,
  );
  const [opToday] = await db
    .select({ c: sql<number>`count(*)::int` })
    .from(appointments)
    .leftJoin(doctors, eq(appointments.doctorId, doctors.id))
    .where(and(...opTodayConds));

  // İptal edilen randevular sayıma dahil edilmez — yalnızca aktif olanlar.
  const activeRows = statRows.filter((r) => r.status !== "iptal");
  const stats: AppointmentStats = {
    toplam: activeRows.length,
    geldi: statRows.filter((r) => r.status === "geldi").length,
    ulasilamadi: statRows.filter((r) => r.status === "ulasilamadi").length,
    bekliyor: statRows.filter((r) => r.status === "bekliyor").length,
    kontrol: activeRows.filter((r) => r.type === "kontrol").length,
    seans: activeRows.filter((r) => r.type === "seans").length,
    operasyon: activeRows.filter((r) => r.type === "operasyon").length,
    randevu: activeRows.filter((r) => r.type === "randevu").length,
    randevuKalan: activeRows.filter((r) => r.type === "randevu" && r.status === "bekliyor").length,
    kontrolKalan: activeRows.filter((r) => r.type === "kontrol" && r.status === "bekliyor").length,
    seansKalan: activeRows.filter((r) => r.type === "seans" && r.status === "bekliyor").length,
    operasyonKalan: activeRows.filter((r) => r.type === "operasyon" && r.status === "bekliyor").length,
    operasyonBugunGelen: opToday?.c ?? 0,
  };

  const cleanRows = rows.map((r) => ({
    ...r,
    doctorName: cleanDoctorName(r.doctorName),
    treatmentName: cleanTreatmentName(r.treatmentName),
  }));
  return { rows: cleanRows, stats };
}

/** Bir hastanın hatırlatmaları (popup için) */
export async function getPatientReminders(patientId: number) {
  return db
    .select({
      id: reminders.id,
      remindAt: reminders.remindAt,
      note: reminders.note,
      repName: users.name,
    })
    .from(reminders)
    .leftJoin(users, eq(reminders.representativeId, users.id))
    .where(and(eq(reminders.patientId, patientId), await currentTenantWhere(reminders)))
    .orderBy(asc(reminders.remindAt));
}

/**
 * Verilen tarihteki randevular (iptaller hariç) — Telegram günlük özeti + A4 çıktı için.
 * Doktora ve saate göre sıralı. centerId verilirse merkeze göre kapsanır.
 */
export async function getDailyAppointments(date: string, centerId?: number | null) {
  const conds: SQL[] = [eq(appointments.date, date), sql`${appointments.status} <> 'iptal'`];
  // Phase 2B-2 READ ISOLATION: oturumdan tenant (cron/oturumsuz → default tenant).
  const ts = await currentTenantWhere(appointments);
  if (ts) conds.push(ts);
  if (centerId != null) conds.push(eq(appointments.centerId, centerId));
  const rows = await db
    .select({
      time: appointments.time,
      fullName: patients.fullName,
      phone: patients.phone,
      city: patients.city,
      doctorName: doctors.name,
      treatmentName: treatments.name,
      insuranceName: insurances.name,
      repName: users.name,
      type: appointments.type,
      status: appointments.status,
    })
    .from(appointments)
    .innerJoin(patients, eq(appointments.patientId, patients.id))
    .leftJoin(doctors, eq(appointments.doctorId, doctors.id))
    .leftJoin(treatments, eq(appointments.treatmentId, treatments.id))
    .leftJoin(insurances, eq(patients.insuranceId, insurances.id))
    .leftJoin(users, eq(appointments.representativeId, users.id))
    .where(and(...conds))
    .orderBy(asc(doctors.name), asc(appointments.time));
  return rows.map((r) => ({
    ...r,
    doctorName: cleanDoctorName(r.doctorName),
    treatmentName: cleanTreatmentName(r.treatmentName),
  }));
}

/** Tarih aralığı TİP kırılımı (operasyon/randevu/kontrol/seans). Tip sayıları iptal
 *  hariçtir (mevcut istatistik mantığıyla tutarlı); iptal ayrıca bilgi amaçlı döner.
 *  Scope (tenant + merkez) korunur. Randevular sayfasındaki karşılaştırma paneli için. */
export type TypeBreakdown = {
  operasyon: number;
  randevu: number;
  kontrol: number;
  seans: number;
  toplam: number; // iptal hariç toplam
  iptal: number;
};

export async function getTypeBreakdown(
  session: SessionUser,
  from: string,
  to: string,
): Promise<TypeBreakdown> {
  const conds = scopeConditions(session);
  conds.push(gte(appointments.date, from));
  conds.push(lte(appointments.date, to));
  const rows = await db
    .select({ type: appointments.type, status: appointments.status })
    .from(appointments)
    .where(and(...conds));
  const active = rows.filter((r) => r.status !== "iptal");
  return {
    operasyon: active.filter((r) => r.type === "operasyon").length,
    randevu: active.filter((r) => r.type === "randevu").length,
    kontrol: active.filter((r) => r.type === "kontrol").length,
    seans: active.filter((r) => r.type === "seans").length,
    toplam: active.length,
    iptal: rows.length - active.length,
  };
}
