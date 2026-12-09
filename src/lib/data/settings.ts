import "server-only";
import { eq, desc, and, lte, gte, or, isNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { calendarBlocks, doctors } from "@/lib/db/schema";

/** Belirli tarih + doktor için aktif kapatma varsa döner (yoksa null) */
export async function getActiveBlock(date: string, doctorId: number | null) {
  const [row] = await db
    .select({
      id: calendarBlocks.id,
      doctorId: calendarBlocks.doctorId,
      doctorName: doctors.name,
      reason: calendarBlocks.reason,
    })
    .from(calendarBlocks)
    .leftJoin(doctors, eq(calendarBlocks.doctorId, doctors.id))
    .where(
      and(
        lte(calendarBlocks.startDate, date),
        gte(calendarBlocks.endDate, date),
        doctorId
          ? or(isNull(calendarBlocks.doctorId), eq(calendarBlocks.doctorId, doctorId))
          : isNull(calendarBlocks.doctorId),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function getCalendarBlocks() {
  return db
    .select({
      id: calendarBlocks.id,
      doctorId: calendarBlocks.doctorId,
      doctorName: doctors.name,
      startDate: calendarBlocks.startDate,
      endDate: calendarBlocks.endDate,
      reason: calendarBlocks.reason,
    })
    .from(calendarBlocks)
    .leftJoin(doctors, eq(calendarBlocks.doctorId, doctors.id))
    .orderBy(desc(calendarBlocks.startDate));
}

/** Belirli bir tarih aralığındaki kapatmalar (takvim görünümü için) */
export async function getBlocksInRange(from: string, to: string) {
  return db
    .select({
      id: calendarBlocks.id,
      doctorId: calendarBlocks.doctorId,
      doctorName: doctors.name,
      startDate: calendarBlocks.startDate,
      endDate: calendarBlocks.endDate,
      reason: calendarBlocks.reason,
    })
    .from(calendarBlocks)
    .leftJoin(doctors, eq(calendarBlocks.doctorId, doctors.id))
    .where(and(lte(calendarBlocks.startDate, to), gte(calendarBlocks.endDate, from)));
}
