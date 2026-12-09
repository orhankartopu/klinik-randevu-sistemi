import "server-only";
import { seesAllCenters } from "@/lib/constants";
import { tenantWhere } from "@/lib/tenant";
import { eq, asc, desc, sql, and, gte } from "drizzle-orm";
import { db } from "@/lib/db";
import { reminders, recalls, patients, users } from "@/lib/db/schema";
import type { SessionUser } from "@/lib/auth";

const REMINDERS_LIMIT = 300;

export async function getAllReminders(session: SessionUser) {
  const scope = and(
    tenantWhere(reminders, session), // Phase 2B-2 READ ISOLATION
    !seesAllCenters(session.role) && session.centerId
      ? eq(reminders.centerId, session.centerId)
      : undefined,
  );

  // 21k+ kayıt tek sayfaya render edilmesin: en yeni 300 + toplam sayımlar
  const [items, cnt] = await Promise.all([
    db
      .select({
        id: reminders.id,
        remindAt: reminders.remindAt,
        note: reminders.note,
        isDone: reminders.isDone,
        patientId: reminders.patientId,
        patientName: patients.fullName,
        repName: users.name,
      })
      .from(reminders)
      .leftJoin(patients, eq(reminders.patientId, patients.id))
      .leftJoin(users, eq(reminders.representativeId, users.id))
      .where(scope)
      .orderBy(asc(reminders.isDone), desc(reminders.remindAt))
      .limit(REMINDERS_LIMIT),
    db
      .select({
        total: sql<number>`count(*)::int`,
        pending: sql<number>`count(*) filter (where ${reminders.isDone} = false)::int`,
      })
      .from(reminders)
      .where(scope),
  ]);

  return {
    items,
    total: cnt[0]?.total ?? 0,
    pending: cnt[0]?.pending ?? 0,
    limited: (cnt[0]?.total ?? 0) > items.length,
    limit: REMINDERS_LIMIT,
  };
}

export async function getAllRecalls(session: SessionUser) {
  const scope = and(
    tenantWhere(recalls, session), // Phase 2B-2 READ ISOLATION
    !seesAllCenters(session.role) && session.centerId
      ? eq(recalls.centerId, session.centerId)
      : undefined,
  );

  return db
    .select({
      id: recalls.id,
      recallAt: recalls.recallAt,
      note: recalls.note,
      status: recalls.status,
      patientId: recalls.patientId,
      patientName: patients.fullName,
      repName: users.name,
    })
    .from(recalls)
    .leftJoin(patients, eq(recalls.patientId, patients.id))
    .leftJoin(users, eq(recalls.representativeId, users.id))
    // 2025 ve öncesi eski tekrar aramalar listede gösterilmez (kayıt DB'de kalır)
    .where(and(scope, gte(recalls.recallAt, sql`date_trunc('year', now())`)))
    .orderBy(desc(recalls.recallAt));
}
