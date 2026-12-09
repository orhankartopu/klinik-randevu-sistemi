import "server-only";
import { asc, eq, desc } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  centers,
  doctors,
  branches,
  treatments,
  insurances,
  users,
  treatmentCombos,
} from "@/lib/db/schema";
import { cleanDoctorName, cleanTreatmentName } from "@/lib/utils";

export async function getCenters() {
  return db.select().from(centers).orderBy(asc(centers.name));
}

export async function getDoctors() {
  const rows = await db
    .select()
    .from(doctors)
    .where(eq(doctors.isActive, true))
    .orderBy(asc(doctors.name));
  return rows.map((d) => ({ ...d, name: cleanDoctorName(d.name) }));
}

export async function getBranches() {
  return db.select().from(branches).orderBy(asc(branches.name));
}

export async function getTreatments() {
  const rows = await db.select().from(treatments).orderBy(asc(treatments.name));
  return rows.map((t) => ({ ...t, name: cleanTreatmentName(t.name) }));
}

/** Sadece randevu ekleme listesinde gösterilecek (aktif) tedaviler */
export async function getActiveTreatments() {
  const rows = await db
    .select()
    .from(treatments)
    .where(eq(treatments.isActive, true))
    .orderBy(asc(treatments.name));
  return rows.map((t) => ({ ...t, name: cleanTreatmentName(t.name) }));
}

export async function getInsurances() {
  return db.select().from(insurances).orderBy(asc(insurances.name));
}

/** Müşteri temsilcileri (rol: temsilci veya admin) */
export async function getRepresentatives() {
  return db
    .select({ id: users.id, name: users.name, role: users.role })
    .from(users)
    .where(eq(users.isActive, true))
    .orderBy(asc(users.name));
}

/** Kombinasyon süre kuralları — yönetim listesi (doktor/tedavi adlarıyla) */
export async function getTreatmentCombos() {
  const rows = await db
    .select({
      id: treatmentCombos.id,
      doctorId: treatmentCombos.doctorId,
      treatmentId: treatmentCombos.treatmentId,
      appointmentType: treatmentCombos.appointmentType,
      durationMinutes: treatmentCombos.durationMinutes,
      note: treatmentCombos.note,
      isActive: treatmentCombos.isActive,
      doctorName: doctors.name,
      treatmentName: treatments.name,
    })
    .from(treatmentCombos)
    .leftJoin(doctors, eq(doctors.id, treatmentCombos.doctorId))
    .leftJoin(treatments, eq(treatments.id, treatmentCombos.treatmentId))
    .orderBy(desc(treatmentCombos.id));
  return rows.map((c) => ({
    ...c,
    doctorName: cleanDoctorName(c.doctorName),
    treatmentName: cleanTreatmentName(c.treatmentName),
  }));
}

/** Randevu dialogunda istemci tarafı eşleştirme için aktif kombinasyonlar */
export async function getActiveCombos() {
  return db
    .select({
      id: treatmentCombos.id,
      doctorId: treatmentCombos.doctorId,
      treatmentId: treatmentCombos.treatmentId,
      appointmentType: treatmentCombos.appointmentType,
      durationMinutes: treatmentCombos.durationMinutes,
      note: treatmentCombos.note,
    })
    .from(treatmentCombos)
    .where(eq(treatmentCombos.isActive, true));
}

export type Lookups = {
  centers: Awaited<ReturnType<typeof getCenters>>;
  doctors: Awaited<ReturnType<typeof getDoctors>>;
  branches: Awaited<ReturnType<typeof getBranches>>;
  treatments: Awaited<ReturnType<typeof getTreatments>>;
  insurances: Awaited<ReturnType<typeof getInsurances>>;
  reps: Awaited<ReturnType<typeof getRepresentatives>>;
};

export async function getAllLookups(): Promise<Lookups> {
  const [c, d, b, t, i, r] = await Promise.all([
    getCenters(),
    getDoctors(),
    getBranches(),
    getTreatments(),
    getInsurances(),
    getRepresentatives(),
  ]);
  return { centers: c, doctors: d, branches: b, treatments: t, insurances: i, reps: r };
}
