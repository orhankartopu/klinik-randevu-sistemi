import "server-only";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { activityLogs, patients, shiftOverrides } from "@/lib/db/schema";

export type ShiftLogRow = {
  id: number;
  createdAt: Date;
  userName: string | null;
  action: string;
  detail: string | null;
  patientId: number | null;
  patientName: string | null;
  reason: string | null;
};

/** Vardiya DIŞINDA yapılmış işlemler (süperadmin denetimi) — o günün nedeniyle birlikte. */
export async function getOutOfShiftLogs(days = 30, limit = 400): Promise<ShiftLogRow[]> {
  return db
    .select({
      id: activityLogs.id,
      createdAt: activityLogs.createdAt,
      userName: activityLogs.userName,
      action: activityLogs.action,
      detail: activityLogs.detail,
      patientId: activityLogs.patientId,
      patientName: patients.fullName,
      // İşlem anında geçerli olan (o oturumun) neden — korelasyonlu alt-sorgu
      reason: sql<string | null>`(
        select so.reason from ${shiftOverrides} so
        where so.user_id = ${activityLogs.userId} and so.created_at <= ${activityLogs.createdAt}
        order by so.created_at desc limit 1
      )`,
    })
    .from(activityLogs)
    .leftJoin(patients, eq(patients.id, activityLogs.patientId))
    .where(
      and(
        eq(activityLogs.outOfShift, true),
        gte(activityLogs.createdAt, sql`now() - (${days} * interval '1 day')`),
      ),
    )
    .orderBy(desc(activityLogs.createdAt))
    .limit(limit);
}
