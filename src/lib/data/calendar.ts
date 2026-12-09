import "server-only";
import { seesAllCenters } from "@/lib/constants";
import { and, eq, gte, lte, asc } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  appointments,
  patients,
  doctors,
  cancellationDays,
} from "@/lib/db/schema";
import type { SessionUser } from "@/lib/auth";
import type { AppointmentType } from "@/lib/db/schema";

export type CalendarAppt = {
  id: number;
  date: string;
  time: string;
  type: AppointmentType;
  patientId: number;
  patientName: string;
  doctorName: string | null;
};

export type CalendarCancel = {
  id: number;
  date: string;
  title: string;
};

export async function getCalendarData(
  session: SessionUser,
  from: string,
  to: string,
) {
  const apScope =
    !seesAllCenters(session.role) && session.centerId
      ? eq(appointments.centerId, session.centerId)
      : undefined;
  const cnScope =
    !seesAllCenters(session.role) && session.centerId
      ? eq(cancellationDays.centerId, session.centerId)
      : undefined;

  const [appts, cancels] = await Promise.all([
    db
      .select({
        id: appointments.id,
        date: appointments.date,
        time: appointments.time,
        type: appointments.type,
        patientId: appointments.patientId,
        patientName: patients.fullName,
        doctorName: doctors.name,
      })
      .from(appointments)
      .innerJoin(patients, eq(appointments.patientId, patients.id))
      .leftJoin(doctors, eq(appointments.doctorId, doctors.id))
      .where(and(gte(appointments.date, from), lte(appointments.date, to), apScope))
      .orderBy(asc(appointments.time)),
    db
      .select({
        id: cancellationDays.id,
        date: cancellationDays.date,
        title: cancellationDays.title,
      })
      .from(cancellationDays)
      .where(and(gte(cancellationDays.date, from), lte(cancellationDays.date, to), cnScope)),
  ]);

  return { appts, cancels };
}
