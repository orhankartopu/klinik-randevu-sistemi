import "server-only";
import { and, asc, desc, eq, isNull, lte, gte, or, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { waitlist, patients, treatments, doctors, users } from "@/lib/db/schema";
import { seesAllCenters } from "@/lib/constants";
import { tenantWhere, currentTenantWhere } from "@/lib/tenant";
import type { SessionUser } from "@/lib/auth";
import type { AppointmentType } from "@/lib/db/schema";

export type WaitlistRow = {
  id: number;
  patientId: number;
  patientName: string;
  phone: string | null;
  treatmentId: number | null;
  treatmentName: string | null;
  doctorId: number | null;
  doctorName: string | null;
  preferredType: AppointmentType;
  earliestDate: string | null;
  latestDate: string | null;
  priority: number;
  note: string | null;
  status: "bekliyor" | "cagrildi" | "planlandi" | "iptal";
  repName: string | null;
  createdAt: Date;
  calledAt: Date | null;
};

const SELECT = {
  id: waitlist.id,
  patientId: waitlist.patientId,
  patientName: patients.fullName,
  phone: patients.phone,
  treatmentId: waitlist.treatmentId,
  treatmentName: treatments.name,
  doctorId: waitlist.doctorId,
  doctorName: doctors.name,
  preferredType: waitlist.preferredType,
  earliestDate: waitlist.earliestDate,
  latestDate: waitlist.latestDate,
  priority: waitlist.priority,
  note: waitlist.note,
  status: waitlist.status,
  repName: users.name,
  createdAt: waitlist.createdAt,
  calledAt: waitlist.calledAt,
};

const baseQuery = () =>
  db
    .select(SELECT)
    .from(waitlist)
    .innerJoin(patients, eq(waitlist.patientId, patients.id))
    .leftJoin(treatments, eq(waitlist.treatmentId, treatments.id))
    .leftJoin(doctors, eq(waitlist.doctorId, doctors.id))
    .leftJoin(users, eq(waitlist.representativeId, users.id));

/** Bekleme listesi — durum/doktor/tedavi filtreli. Öncelik yüksek + eski önce. */
export async function getWaitlist(
  session: SessionUser,
  f: { status?: string; doctorId?: number; treatmentId?: number } = {},
): Promise<WaitlistRow[]> {
  const conds = [];
  const ts = tenantWhere(waitlist, session); // Phase 2B-2 READ ISOLATION
  if (ts) conds.push(ts);
  if (f.status) conds.push(eq(waitlist.status, f.status as WaitlistRow["status"]));
  if (f.doctorId) conds.push(eq(waitlist.doctorId, f.doctorId));
  if (f.treatmentId) conds.push(eq(waitlist.treatmentId, f.treatmentId));
  if (!seesAllCenters(session.role) && session.centerId) {
    conds.push(eq(waitlist.centerId, session.centerId));
  }
  return baseQuery()
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(waitlist.priority), asc(waitlist.createdAt))
    .limit(500);
}

/** Bir hastanın bekleme kayıtları (hasta detay paneli için). */
export async function getPatientWaitlist(patientId: number): Promise<WaitlistRow[]> {
  return baseQuery()
    .where(and(eq(waitlist.patientId, patientId), await currentTenantWhere(waitlist)))
    .orderBy(desc(waitlist.createdAt));
}

/** Durum bazlı sayaçlar (nav/başlık rozetleri). */
export async function getWaitlistCounts(session: SessionUser): Promise<{ bekliyor: number }> {
  const conds = [eq(waitlist.status, "bekliyor" as const)];
  const ts = tenantWhere(waitlist, session); // Phase 2B-2 READ ISOLATION
  if (ts) conds.push(ts);
  if (!seesAllCenters(session.role) && session.centerId) {
    conds.push(eq(waitlist.centerId, session.centerId));
  }
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(waitlist)
    .where(and(...conds));
  return { bekliyor: row?.n ?? 0 };
}

/**
 * Boşalan bir slota (doktor+tarih+tedavi) uyan bekleyen hastalar.
 * doctorId/treatmentId null olan kayıtlar "fark etmez" sayılır → eşleşir.
 * Tarih penceresi slotu kapsıyorsa (earliest<=date<=latest) eşleşir.
 */
export async function matchWaitlistForSlot(opts: {
  doctorId?: number | null;
  treatmentId?: number | null;
  date: string; // YYYY-MM-DD
  centerId?: number | null;
  limit?: number;
}): Promise<WaitlistRow[]> {
  const conds = [eq(waitlist.status, "bekliyor" as const)];
  const ts = await currentTenantWhere(waitlist); // Phase 2B-2 READ ISOLATION
  if (ts) conds.push(ts);
  if (opts.doctorId) conds.push(or(isNull(waitlist.doctorId), eq(waitlist.doctorId, opts.doctorId))!);
  if (opts.treatmentId) conds.push(or(isNull(waitlist.treatmentId), eq(waitlist.treatmentId, opts.treatmentId))!);
  conds.push(or(isNull(waitlist.earliestDate), lte(waitlist.earliestDate, opts.date))!);
  conds.push(or(isNull(waitlist.latestDate), gte(waitlist.latestDate, opts.date))!);
  if (opts.centerId) conds.push(or(isNull(waitlist.centerId), eq(waitlist.centerId, opts.centerId))!);

  return baseQuery()
    .where(and(...conds))
    .orderBy(desc(waitlist.priority), asc(waitlist.createdAt))
    .limit(opts.limit ?? 12);
}
