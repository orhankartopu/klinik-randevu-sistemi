import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { announcementAcks, users } from "@/lib/db/schema";
import { SECOND_CALL_REP_IDS } from "@/lib/constants";
import type { SessionUser } from "@/lib/auth";

/**
 * Aktif duyuru. endsAt'a kadar (TR saati) ve kullanıcı henüz onaylamadıysa gösterilir.
 * Her kullanıcı bir kez "Okudum, anladım" der → ack kaydı → bir daha görmez.
 */
export const ACTIVE_ANNOUNCEMENT = {
  key: "yasir-kontrol-seans-30-20261007",
  endsAt: new Date("2026-10-09T23:59:59+03:00"), // 2 gün
} as const;

/** Oturumdaki kullanıcıya gösterilecek duyuru anahtarı (yoksa null). */
export async function announcementToShow(session: SessionUser): Promise<string | null> {
  if (session.impersonatedBy) return null; // impersonation sırasında gösterme
  if (Date.now() > ACTIVE_ANNOUNCEMENT.endsAt.getTime()) return null; // pencere kapandı
  const [row] = await db
    .select({ id: announcementAcks.id })
    .from(announcementAcks)
    .where(
      and(
        eq(announcementAcks.userId, session.id),
        eq(announcementAcks.announcementKey, ACTIVE_ANNOUNCEMENT.key),
      ),
    )
    .limit(1);
  return row ? null : ACTIVE_ANNOUNCEMENT.key;
}

export type AckRow = {
  id: number;
  name: string;
  role: string;
  ackedAt: Date | null;
  isTrRep: boolean;
};

/** Aktif duyuru için: aktif kullanıcıların kim okudu/okumadı durumu (yönetim takibi). */
export async function getAnnouncementAckStatus(): Promise<{
  endsAt: string;
  rows: AckRow[];
  total: number;
  acked: number;
  trAcked: number;
  trTotal: number;
}> {
  const rows = await db
    .select({
      id: users.id,
      name: users.name,
      role: users.role,
      ackedAt: announcementAcks.ackedAt,
    })
    .from(users)
    .leftJoin(
      announcementAcks,
      and(
        eq(announcementAcks.userId, users.id),
        eq(announcementAcks.announcementKey, ACTIVE_ANNOUNCEMENT.key),
      ),
    )
    .where(eq(users.isActive, true))
    .orderBy(asc(users.name));

  const mapped: AckRow[] = rows.map((r) => ({
    id: r.id,
    name: r.name,
    role: String(r.role),
    ackedAt: r.ackedAt,
    isTrRep: SECOND_CALL_REP_IDS.has(r.id),
  }));
  const trRows = mapped.filter((r) => r.isTrRep);
  return {
    endsAt: ACTIVE_ANNOUNCEMENT.endsAt.toISOString(),
    rows: mapped,
    total: mapped.length,
    acked: mapped.filter((r) => r.ackedAt).length,
    trAcked: trRows.filter((r) => r.ackedAt).length,
    trTotal: trRows.length,
  };
}
