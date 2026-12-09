import "server-only";
import { and, desc, eq, gte, isNull, lte, ne, or } from "drizzle-orm";
import { db } from "@/lib/db";
import { appointmentDayCaps, appointmentHourWindows, appointments, doctors } from "@/lib/db/schema";
import type { AppointmentType } from "@/lib/db/schema";

export type DayCapRow = {
  id: number;
  date: string;
  doctorId: number | null;
  doctorName: string | null;
  type: AppointmentType;
  maxCount: number;
  note: string | null;
  booked: number; // o tarih+tip için şu an kayıtlı (iptal hariç) sayı
};

/** Yönetim ekranı: bugünden itibaren tüm istisna günü kayıtları + o an dolu sayısı. */
export async function getDayCaps(): Promise<DayCapRow[]> {
  const rows = await db
    .select({
      id: appointmentDayCaps.id,
      date: appointmentDayCaps.date,
      doctorId: appointmentDayCaps.doctorId,
      doctorName: doctors.name,
      type: appointmentDayCaps.type,
      maxCount: appointmentDayCaps.maxCount,
      note: appointmentDayCaps.note,
    })
    .from(appointmentDayCaps)
    .leftJoin(doctors, eq(appointmentDayCaps.doctorId, doctors.id))
    .where(gte(appointmentDayCaps.date, new Date().toLocaleDateString("en-CA")))
    .orderBy(appointmentDayCaps.date);

  const out: DayCapRow[] = [];
  for (const r of rows) {
    const booked = await countBookedForDay(r.date, r.doctorId, r.type);
    out.push({ ...r, booked });
  }
  return out;
}

/** Belirli tarih + doktor + tip için aktif sınır (varsa) — booking akışında kullanılır. */
export async function getActiveDayCap(
  date: string,
  doctorId: number | null,
  type: AppointmentType,
): Promise<{ id: number; maxCount: number; note: string | null } | null> {
  const [row] = await db
    .select({ id: appointmentDayCaps.id, maxCount: appointmentDayCaps.maxCount, note: appointmentDayCaps.note })
    .from(appointmentDayCaps)
    .where(
      and(
        eq(appointmentDayCaps.date, date),
        eq(appointmentDayCaps.type, type),
        doctorId
          ? or(isNull(appointmentDayCaps.doctorId), eq(appointmentDayCaps.doctorId, doctorId))
          : isNull(appointmentDayCaps.doctorId),
      ),
    )
    .orderBy(desc(appointmentDayCaps.doctorId)) // doktora özel varsa o öncelikli
    .limit(1);
  return row ?? null;
}

/** Belirli tarih aralığındaki istisna günleri (Randevular ekranındaki uyarı için). */
export async function getDayCapsInRange(from: string, to: string): Promise<DayCapRow[]> {
  const rows = await db
    .select({
      id: appointmentDayCaps.id,
      date: appointmentDayCaps.date,
      doctorId: appointmentDayCaps.doctorId,
      doctorName: doctors.name,
      type: appointmentDayCaps.type,
      maxCount: appointmentDayCaps.maxCount,
      note: appointmentDayCaps.note,
    })
    .from(appointmentDayCaps)
    .leftJoin(doctors, eq(appointmentDayCaps.doctorId, doctors.id))
    .where(and(gte(appointmentDayCaps.date, from), lte(appointmentDayCaps.date, to)))
    .orderBy(appointmentDayCaps.date);

  const out: DayCapRow[] = [];
  for (const r of rows) {
    const booked = await countBookedForDay(r.date, r.doctorId, r.type);
    out.push({ ...r, booked });
  }
  return out;
}

/** O tarih + doktor + tip için şu an kayıtlı (iptal hariç) randevu sayısı. */
export async function countBookedForDay(
  date: string,
  doctorId: number | null,
  type: AppointmentType,
  excludeAppointmentId?: number,
): Promise<number> {
  const conds = [eq(appointments.date, date), eq(appointments.type, type), ne(appointments.status, "iptal")];
  if (doctorId) conds.push(eq(appointments.doctorId, doctorId));
  if (excludeAppointmentId) conds.push(ne(appointments.id, excludeAppointmentId));
  const rows = await db.select({ id: appointments.id }).from(appointments).where(and(...conds));
  return rows.length;
}

/* ---------------- Doktor çalışma saati penceresi (belirli tarih) ---------------- */

export type HourWindowRow = {
  id: number;
  date: string;
  doctorId: number | null;
  doctorName: string | null;
  startTime: string;
  endTime: string;
  note: string | null;
};

/** Yönetim ekranı: bugünden itibaren tanımlı çalışma saati kısıtlamaları. */
export async function getHourWindows(): Promise<HourWindowRow[]> {
  return db
    .select({
      id: appointmentHourWindows.id,
      date: appointmentHourWindows.date,
      doctorId: appointmentHourWindows.doctorId,
      doctorName: doctors.name,
      startTime: appointmentHourWindows.startTime,
      endTime: appointmentHourWindows.endTime,
      note: appointmentHourWindows.note,
    })
    .from(appointmentHourWindows)
    .leftJoin(doctors, eq(appointmentHourWindows.doctorId, doctors.id))
    .where(gte(appointmentHourWindows.date, new Date().toLocaleDateString("en-CA")))
    .orderBy(appointmentHourWindows.date);
}

/** Belirli tarih + doktor için aktif çalışma saati penceresi (booking akışında kullanılır). */
export async function getActiveHourWindow(
  date: string,
  doctorId: number | null,
): Promise<{ start: string; end: string; note: string | null } | null> {
  const [row] = await db
    .select({
      startTime: appointmentHourWindows.startTime,
      endTime: appointmentHourWindows.endTime,
      note: appointmentHourWindows.note,
    })
    .from(appointmentHourWindows)
    .where(
      and(
        eq(appointmentHourWindows.date, date),
        doctorId
          ? or(isNull(appointmentHourWindows.doctorId), eq(appointmentHourWindows.doctorId, doctorId))
          : isNull(appointmentHourWindows.doctorId),
      ),
    )
    .orderBy(desc(appointmentHourWindows.doctorId)) // doktora özel varsa o öncelikli
    .limit(1);
  return row ? { start: row.startTime, end: row.endTime, note: row.note ?? null } : null;
}
