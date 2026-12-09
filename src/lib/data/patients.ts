import "server-only";
import { seesAllCenters } from "@/lib/constants";
import { tenantWhere, currentTenantWhere } from "@/lib/tenant";
import { cleanDoctorName, cleanTreatmentName } from "@/lib/utils";
import { and, eq, ilike, or, desc, asc, gte, lte, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/lib/db";
import {
  patients,
  users,
  insurances,
  centers,
  appointments,
  doctors,
  treatments,
  interviews,
  reminders,
  recalls,
  activityLogs,
  callLogs,
} from "@/lib/db/schema";
import type { SessionUser } from "@/lib/auth";
import type { PatientType } from "@/lib/db/schema";

export type PatientFilters = {
  q?: string;
  representativeId?: number;
  city?: string;
  insuranceId?: number;
  patientType?: PatientType;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
};

export type PatientListRow = {
  id: number;
  fullName: string;
  attentionNote: string | null;
  phone: string;
  city: string | null;
  patientType: PatientType;
  callType: string;
  createdAt: Date;
  repName: string | null;
  insuranceName: string | null;
  closeStatus: string | null; // son görüşmenin kapatma durumu (liste sütunu)
  hasAppointment: boolean; // iptal olmayan randevusu var mı (yeşil/kırmızı kutu)
};

function patientConds(session: SessionUser, f: PatientFilters): SQL[] {
  const conds: SQL[] = [];
  // Phase 2B-2 READ ISOLATION: tenant zorunlu (platform/superadmin hariç).
  const ts = tenantWhere(patients, session);
  if (ts) conds.push(ts);
  if (!seesAllCenters(session.role) && session.centerId) {
    conds.push(eq(patients.centerId, session.centerId));
  }
  if (f.q) {
    const term = f.q.trim();
    const t = `%${term}%`;
    const digits = term.replace(/\D/g, "");
    const matchConds: SQL[] = [ilike(patients.fullName, t), ilike(patients.phone, t), ilike(patients.phone2, t)];
    if (digits.length >= 4) {
      const last10 = digits.slice(-10);
      matchConds.push(sql`phone_key10 = ${last10}`);
      matchConds.push(sql`right(regexp_replace(coalesce(${patients.phone2}, ''), '[^0-9]', '', 'g'), 10) = ${last10}`);
    }
    conds.push(or(...matchConds)!);
  }
  if (f.representativeId) conds.push(eq(patients.representativeId, f.representativeId));
  if (f.city) conds.push(eq(patients.city, f.city));
  if (f.insuranceId) conds.push(eq(patients.insuranceId, f.insuranceId));
  if (f.patientType) conds.push(eq(patients.patientType, f.patientType));
  if (f.from) conds.push(gte(sql`${patients.createdAt}::date`, f.from));
  if (f.to) conds.push(lte(sql`${patients.createdAt}::date`, f.to));
  return conds;
}

export async function getPatients(
  session: SessionUser,
  f: PatientFilters = {},
): Promise<{
  rows: PatientListRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}> {
  const page = Math.max(1, f.page ?? 1);
  const pageSize = f.pageSize ?? 50;
  const conds = patientConds(session, f);
  const where = conds.length ? and(...conds) : undefined;

  const [rows, countRes] = await Promise.all([
    db
      .select({
        id: patients.id,
        fullName: patients.fullName,
        attentionNote: patients.attentionNote,
        phone: patients.phone,
        city: patients.city,
        patientType: patients.patientType,
        callType: patients.callType,
        createdAt: patients.createdAt,
        repName: users.name,
        insuranceName: insurances.name,
        closeStatus: sql<string | null>`(select i.close_status from interviews i where i.patient_id = ${patients.id} order by i.created_at desc limit 1)`,
        hasAppointment: sql<boolean>`exists(select 1 from appointments a where a.patient_id = ${patients.id} and a.status <> 'iptal')`,
      })
      .from(patients)
      .leftJoin(users, eq(patients.representativeId, users.id))
      .leftJoin(insurances, eq(patients.insuranceId, insurances.id))
      .where(where)
      .orderBy(desc(patients.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db.select({ c: sql<number>`count(*)::int` }).from(patients).where(where),
  ]);

  const total = countRes[0]?.c ?? 0;
  return { rows, total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
}

/** Filtre için hastalardaki mevcut şehirler */
export async function getPatientCities(): Promise<string[]> {
  const rows = await db
    .selectDistinct({ city: patients.city })
    .from(patients)
    .where(and(sql`${patients.city} is not null and ${patients.city} <> ''`, await currentTenantWhere(patients)))
    .orderBy(asc(patients.city));
  return rows.map((r) => r.city!).filter(Boolean);
}

export async function getPatientDetail(session: SessionUser, id: number) {
  const [patient] = await db
    .select({
      id: patients.id,
      fullName: patients.fullName,
      patientType: patients.patientType,
      callType: patients.callType,
      tcNo: patients.tcNo,
      phone: patients.phone,
      phone2: patients.phone2,
      email: patients.email,
      city: patients.city,
      country: patients.country,
      note: patients.note,
      attentionNote: patients.attentionNote,
      createdAt: patients.createdAt,
      insuranceName: insurances.name,
      insuranceId: patients.insuranceId,
      repName: users.name,
      centerName: centers.name,
      centerId: patients.centerId,
    })
    .from(patients)
    .leftJoin(insurances, eq(patients.insuranceId, insurances.id))
    .leftJoin(users, eq(patients.representativeId, users.id))
    .leftJoin(centers, eq(patients.centerId, centers.id))
    // Phase 2B-2 READ ISOLATION: by-id çağrıda tenant zorunlu → başka tenant
    // hastasının id'si gelirse satır dönmez ("NOT FOUND" eşdeğeri, bilgi sızmaz).
    .where(and(eq(patients.id, id), tenantWhere(patients, session)));

  if (!patient) return null;
  if (
    !seesAllCenters(session.role) &&
    session.centerId &&
    patient.centerId !== session.centerId
  ) {
    return null;
  }

  // İkincil tanı adı için ikinci treatments join'i
  const treatmentsB = alias(treatments, "treatments2");
  const bookedByUser = alias(users, "booked_by_user");

  const [appts, ivs, rems, recs, calls] = await Promise.all([
    db
      .select({
        id: appointments.id,
        date: appointments.date,
        time: appointments.time,
        type: appointments.type,
        status: appointments.status,
        doctorId: appointments.doctorId,
        treatmentId: appointments.treatmentId,
        treatmentId2: appointments.treatmentId2,
        insuranceId: appointments.insuranceId,
        representativeId: appointments.representativeId,
        autoCreated: appointments.autoCreated,
        doctorName: doctors.name,
        treatmentName: treatments.name,
        treatmentName2: treatmentsB.name,
        repName: users.name,
        // Randevuyu fiilen yapan (ortak kredi) — açandan farklıysa satırda gösterilir
        bookedByName: bookedByUser.name,
        bookedByRole: bookedByUser.role,
        centerName: centers.name,
      })
      .from(appointments)
      .leftJoin(doctors, eq(appointments.doctorId, doctors.id))
      .leftJoin(treatments, eq(appointments.treatmentId, treatments.id))
      .leftJoin(treatmentsB, eq(appointments.treatmentId2, treatmentsB.id))
      .leftJoin(users, eq(appointments.representativeId, users.id))
      .leftJoin(bookedByUser, eq(appointments.bookedById, bookedByUser.id))
      .leftJoin(centers, eq(appointments.centerId, centers.id))
      .where(eq(appointments.patientId, id))
      .orderBy(desc(appointments.date)),
    db
      .select({
        id: interviews.id,
        status: interviews.status,
        closeStatus: interviews.closeStatus,
        note: interviews.note,
        createdAt: interviews.createdAt,
        treatmentName: treatments.name,
        repName: users.name,
      })
      .from(interviews)
      .leftJoin(treatments, eq(interviews.treatmentId, treatments.id))
      .leftJoin(users, eq(interviews.representativeId, users.id))
      .where(eq(interviews.patientId, id))
      .orderBy(desc(interviews.createdAt)),
    db
      .select({
        id: reminders.id,
        remindAt: reminders.remindAt,
        note: reminders.note,
        isDone: reminders.isDone,
        repName: users.name,
      })
      .from(reminders)
      .leftJoin(users, eq(reminders.representativeId, users.id))
      .where(eq(reminders.patientId, id))
      .orderBy(asc(reminders.remindAt)),
    db
      .select({
        id: recalls.id,
        recallAt: recalls.recallAt,
        status: recalls.status,
        note: recalls.note,
        repName: users.name,
      })
      .from(recalls)
      .leftJoin(users, eq(recalls.representativeId, users.id))
      .where(eq(recalls.patientId, id))
      .orderBy(asc(recalls.recallAt)),
    db
      .select({
        id: callLogs.id,
        direction: callLogs.direction,
        agentName: callLogs.agentName,
        queueName: callLogs.queueName,
        durationSec: callLogs.durationSec,
        callResult: callLogs.callResult,
        recordingUrl: callLogs.recordingUrl,
        status: callLogs.status,
        startedAt: callLogs.startedAt,
        summary: callLogs.summary,
        transcript: callLogs.transcript,
        createdAt: callLogs.createdAt,
      })
      .from(callLogs)
      .where(eq(callLogs.patientId, id))
      .orderBy(desc(callLogs.createdAt))
      .limit(50),
  ]);

  const apptsClean = appts.map((a) => ({
    ...a,
    doctorName: a.doctorName ? cleanDoctorName(a.doctorName) : a.doctorName,
    treatmentName: a.treatmentName ? cleanTreatmentName(a.treatmentName) : a.treatmentName,
    treatmentName2: a.treatmentName2 ? cleanTreatmentName(a.treatmentName2) : a.treatmentName2,
  }));
  const ivsClean = ivs.map((i) => ({
    ...i,
    treatmentName: i.treatmentName ? cleanTreatmentName(i.treatmentName) : i.treatmentName,
  }));
  return { patient, appointments: apptsClean, interviews: ivsClean, reminders: rems, recalls: recs, callLogs: calls };
}

export async function getPatientLogs(patientId: number) {
  return db
    .select({
      id: activityLogs.id,
      action: activityLogs.action,
      detail: activityLogs.detail,
      userName: activityLogs.userName,
      createdAt: activityLogs.createdAt,
    })
    .from(activityLogs)
    .where(and(eq(activityLogs.patientId, patientId), await currentTenantWhere(activityLogs)))
    .orderBy(desc(activityLogs.createdAt))
    .limit(100);
}

/** Hasta Davranış Özeti kartı için hastanın GERÇEK toplam çağrı sayısı (detail.callLogs 50 ile sınırlı). */
export async function getPatientCallCount(patientId: number): Promise<number> {
  const [row] = await db
    .select({ c: sql<number>`count(*)::int` })
    .from(callLogs)
    .where(eq(callLogs.patientId, patientId));
  return row?.c ?? 0;
}

export async function getPatientCount(session: SessionUser) {
  const conds = and(
    tenantWhere(patients, session),
    !seesAllCenters(session.role) && session.centerId
      ? eq(patients.centerId, session.centerId)
      : undefined,
  );
  const [row] = await db
    .select({ c: sql<number>`count(*)::int` })
    .from(patients)
    .where(conds);
  return row?.c ?? 0;
}
