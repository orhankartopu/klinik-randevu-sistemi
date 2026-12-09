import "server-only";
import { and, desc, eq, inArray, lt, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { videoSessions, patients, doctors } from "@/lib/db/schema";
import type { VideoSessionStatus } from "@/lib/db/schema";
import type { SessionUser } from "@/lib/auth";
import { sha256 } from "@/lib/video/jitsi";

export type VideoSessionRow = {
  id: number;
  status: VideoSessionStatus;
  roomName: string;
  patientId: number;
  patientName: string | null;
  patientPhone: string | null;
  doctorId: number | null;
  doctorName: string | null;
  appointmentId: number | null;
  scheduledAt: Date | null;
  tokenExpiresAt: Date;
  joinedDoctorAt: Date | null;
  joinedPatientAt: Date | null;
  endedAt: Date | null;
  createdAt: Date;
};

const SELECT = {
  id: videoSessions.id,
  status: videoSessions.status,
  roomName: videoSessions.roomName,
  patientId: videoSessions.patientId,
  patientName: patients.fullName,
  patientPhone: patients.phone,
  doctorId: videoSessions.doctorId,
  doctorName: doctors.name,
  appointmentId: videoSessions.appointmentId,
  scheduledAt: videoSessions.scheduledAt,
  tokenExpiresAt: videoSessions.tokenExpiresAt,
  joinedDoctorAt: videoSessions.joinedDoctorAt,
  joinedPatientAt: videoSessions.joinedPatientAt,
  endedAt: videoSessions.endedAt,
  createdAt: videoSessions.createdAt,
  centerId: videoSessions.centerId,
  tenantId: videoSessions.tenantId,
};

function scopeWhere(session: SessionUser) {
  const parts = [eq(videoSessions.tenantId, session.tenantId)];
  if (session.role === "doktor") {
    // Doktor kullanıcı yalnız KENDİ görüşmelerini görür. Henüz bir doctors
    // kaydına bağlanmamış (doctorId yok) bir doktor hesabı HİÇBİR görüşme
    // görmez — tenant geneline düşmesin (aşırı erişim önlemi).
    parts.push(session.doctorId ? eq(videoSessions.doctorId, session.doctorId) : sql`false`);
  } else if (session.role !== "admin" && session.role !== "superadmin" && session.centerId) {
    // Merkez-kısıtlı personel kendi merkezini görür.
    parts.push(eq(videoSessions.centerId, session.centerId));
  }
  return and(...parts);
}

/**
 * Süresi dolmuş ama hâlâ bekleyen/planlı görüşmeleri "kacirildi" işaretler.
 * Tembel süre-dolumu (bkz. rooms.blockedUntil deseni) — ayrı cron gerekmez;
 * konsol her açıldığında tenant kapsamında tek UPDATE ile süpürür.
 */
export async function markExpiredMissedSessions(tenantId: number): Promise<void> {
  await db
    .update(videoSessions)
    .set({ status: "kacirildi", endedAt: new Date() })
    .where(
      and(
        eq(videoSessions.tenantId, tenantId),
        inArray(videoSessions.status, ["planlandi", "hasta_bekliyor"]),
        lt(videoSessions.tokenExpiresAt, new Date()),
      ),
    );
}

/** Panel listesi: aktif/yaklaşan görüşmeler + bugün bitenler. */
export async function getActiveVideoSessions(session: SessionUser): Promise<VideoSessionRow[]> {
  await markExpiredMissedSessions(session.tenantId);
  const rows = await db
    .select(SELECT)
    .from(videoSessions)
    .leftJoin(patients, eq(patients.id, videoSessions.patientId))
    .leftJoin(doctors, eq(doctors.id, videoSessions.doctorId))
    .where(
      and(
        scopeWhere(session),
        sql`(${videoSessions.status} IN ('planlandi','hasta_bekliyor','aktif')
             OR ${videoSessions.endedAt}::date = (now() AT TIME ZONE 'Europe/Istanbul')::date)`,
      ),
    )
    .orderBy(desc(videoSessions.status), desc(videoSessions.createdAt))
    .limit(100);
  return rows.map(({ centerId: _c, tenantId: _t, ...r }) => r);
}

export async function getVideoSessionById(
  session: SessionUser,
  id: number,
): Promise<VideoSessionRow | null> {
  const [row] = await db
    .select(SELECT)
    .from(videoSessions)
    .leftJoin(patients, eq(patients.id, videoSessions.patientId))
    .leftJoin(doctors, eq(doctors.id, videoSessions.doctorId))
    .where(and(eq(videoSessions.id, id), scopeWhere(session)))
    .limit(1);
  if (!row) return null;
  const { centerId: _c, tenantId: _t, ...r } = row;
  return r;
}

/**
 * Hasta sayfası / presence route için — OTURUMSUZ. Ham tokeni hash'leyip bulur.
 * Güvenlik kararını (süre/durum) çağıran verir.
 */
export async function findVideoSessionByToken(token: string) {
  if (!token || token.length < 10 || token.length > 128) return null;
  const hash = sha256(token);
  const [row] = await db
    .select({
      id: videoSessions.id,
      status: videoSessions.status,
      roomName: videoSessions.roomName,
      patientId: videoSessions.patientId,
      patientName: patients.fullName,
      doctorName: doctors.name,
      tokenExpiresAt: videoSessions.tokenExpiresAt,
      scheduledAt: videoSessions.scheduledAt,
      endedAt: videoSessions.endedAt,
    })
    .from(videoSessions)
    .leftJoin(patients, eq(patients.id, videoSessions.patientId))
    .leftJoin(doctors, eq(doctors.id, videoSessions.doctorId))
    .where(eq(videoSessions.patientTokenHash, hash))
    .limit(1);
  return row ?? null;
}

/** SSE hub için: şu an bekleme odasında (hasta_bekliyor) olan görüşmeler. */
export async function getWaitingRoomRaw() {
  return db
    .select({
      id: videoSessions.id,
      roomName: videoSessions.roomName,
      patientId: videoSessions.patientId,
      patientName: patients.fullName,
      doctorId: videoSessions.doctorId,
      doctorName: doctors.name,
      centerId: videoSessions.centerId,
      joinedPatientAt: videoSessions.joinedPatientAt,
      scheduledAt: videoSessions.scheduledAt,
    })
    .from(videoSessions)
    .leftJoin(patients, eq(patients.id, videoSessions.patientId))
    .leftJoin(doctors, eq(doctors.id, videoSessions.doctorId))
    .where(eq(videoSessions.status, "hasta_bekliyor"))
    .orderBy(desc(videoSessions.joinedPatientAt))
    .limit(50);
}
