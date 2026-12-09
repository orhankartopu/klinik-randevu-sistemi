"use server";
import { and, eq, ilike, or, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { videoSessions, patients, appointments } from "@/lib/db/schema";
import { requireSession, requireWriter } from "@/lib/auth";
import { logActivity } from "@/lib/log";
import {
  newRoomName,
  makePatientToken,
  patientJoinUrl,
  mintJitsiJwt,
  JITSI_DOMAIN,
} from "@/lib/video/jitsi";

type CreateInput = {
  patientId: number;
  doctorId?: number | null;
  appointmentId?: number | null;
  /** ISO — görüşmenin planlandığı an; link bu + tolerans kadar geçerli olur. */
  scheduledAtISO?: string | null;
  /** Link geçerlilik süresi (saat). Varsayılan 24s. */
  validHours?: number;
};

type CreateResult =
  | { error: string }
  | { id: number; roomName: string; joinUrl: string; waHref: string; smsText: string };

function waDigits(phone: string | null): string {
  if (!phone) return "";
  const d = phone.replace(/\D/g, "");
  // 0XXXXXXXXXX → 90XXXXXXXXXX (TR). Zaten 90/ülke kodluysa dokunma.
  if (d.startsWith("90")) return d;
  if (d.startsWith("0")) return "90" + d.slice(1);
  if (d.length === 10) return "90" + d;
  return d;
}

/** Yeni görüşme formu için hızlı hasta arama (ad/telefon). */
export async function searchPatientsForVideo(
  q: string,
): Promise<Array<{ id: number; fullName: string; phone: string | null }>> {
  const session = await requireWriter();
  const term = q.trim();
  if (term.length < 2) return [];
  const digits = term.replace(/\D/g, "");
  const matchers = [ilike(patients.fullName, `%${term}%`)];
  if (digits.length >= 4) {
    matchers.push(sql`regexp_replace(${patients.phone}, '\\D', '', 'g') LIKE ${"%" + digits + "%"}`);
  }
  const rows = await db
    .select({ id: patients.id, fullName: patients.fullName, phone: patients.phone })
    .from(patients)
    .where(and(eq(patients.tenantId, session.tenantId), or(...matchers)))
    .orderBy(patients.fullName)
    .limit(10);
  return rows;
}

/** Bir hasta (opsiyonel randevu/doktor) için online görüşme oturumu oluşturur. */
export async function createVideoSession(input: CreateInput): Promise<CreateResult> {
  const session = await requireWriter();

  const [patient] = await db
    .select({
      id: patients.id,
      fullName: patients.fullName,
      phone: patients.phone,
      centerId: patients.centerId,
      tenantId: patients.tenantId,
    })
    .from(patients)
    .where(and(eq(patients.id, input.patientId), eq(patients.tenantId, session.tenantId)))
    .limit(1);
  if (!patient) return { error: "Hasta bulunamadı." };

  // Doktor: doktor rolü kendi adına; diğerleri parametreyle.
  const doctorId =
    session.role === "doktor" && session.doctorId ? session.doctorId : input.doctorId ?? null;

  // Randevu doğrulama (verildiyse aynı tenant + aynı hasta olmalı).
  let appointmentId: number | null = null;
  let scheduledAt: Date | null = input.scheduledAtISO ? new Date(input.scheduledAtISO) : null;
  if (input.appointmentId) {
    const [appt] = await db
      .select({ id: appointments.id, date: appointments.date, time: appointments.time })
      .from(appointments)
      .where(
        and(
          eq(appointments.id, input.appointmentId),
          eq(appointments.patientId, patient.id),
          eq(appointments.tenantId, session.tenantId),
        ),
      )
      .limit(1);
    if (!appt) return { error: "Randevu bu hastaya ait değil." };
    appointmentId = appt.id;
    if (!scheduledAt && appt.date) {
      scheduledAt = new Date(`${appt.date}T${(appt.time ?? "00:00").slice(0, 5)}:00+03:00`);
    }
  }

  const validHours = Math.min(Math.max(input.validHours ?? 24, 1), 24 * 7);
  const tokenExpiresAt = new Date(Date.now() + validHours * 60 * 60 * 1000);
  const roomName = newRoomName();
  const { token, hash } = makePatientToken();

  const [row] = await db
    .insert(videoSessions)
    .values({
      tenantId: session.tenantId,
      appointmentId,
      patientId: patient.id,
      doctorId,
      createdById: session.id,
      roomName,
      status: "planlandi",
      patientTokenHash: hash,
      scheduledAt,
      tokenExpiresAt,
      centerId: patient.centerId ?? session.centerId ?? null,
    })
    .returning({ id: videoSessions.id });

  const joinUrl = patientJoinUrl(token);
  const smsText =
    `Sayin ${patient.fullName}, online goruntulu gorusme baglantiniz: ${joinUrl} ` +
    `Belirtilen saatte baglantiya tiklayip "Katil" deyin. Uygulama kurmaniza gerek yok.`;
  const waHref = `https://wa.me/${waDigits(patient.phone)}?text=${encodeURIComponent(smsText)}`;

  await logActivity(
    session,
    patient.id,
    "online_gorusme_olustur",
    `Online görüşme linki üretildi (oturum #${row.id}).`,
  );

  revalidatePath("/online-gorusme");
  return { id: row.id, roomName, joinUrl, waHref, smsText };
}

/**
 * Doktor/personel odaya katılır: moderator Jitsi JWT üretir, joinedDoctorAt +
 * status='aktif' işaretler. Dönen jwt yalnız bu kullanıcıya aittir.
 */
export async function getDoctorRoomToken(
  id: number,
): Promise<{ error: string } | { domain: string; room: string; jwt: string; displayName: string }> {
  const session = await requireSession();

  const [vs] = await db
    .select({
      id: videoSessions.id,
      roomName: videoSessions.roomName,
      status: videoSessions.status,
      doctorId: videoSessions.doctorId,
      createdById: videoSessions.createdById,
      tenantId: videoSessions.tenantId,
      centerId: videoSessions.centerId,
    })
    .from(videoSessions)
    .where(eq(videoSessions.id, id))
    .limit(1);
  if (!vs || vs.tenantId !== session.tenantId) return { error: "Görüşme bulunamadı." };
  if (vs.status === "iptal" || vs.status === "bitti") return { error: "Bu görüşme kapanmış." };

  // Yetki (dar kapsam — tıbbi gizlilik): yalnızca admin/superadmin, görüşmeye
  // ATANMIŞ doktor ya da görüşmeyi OLUŞTURAN kullanıcı moderator olarak girebilir.
  // Aynı merkezteki başka personelin (vezne vb.) sessizce katılması engellenir.
  const isAdminRole = session.role === "admin" || session.role === "superadmin";
  const isAssignedDoctor =
    session.role === "doktor" && !!session.doctorId && vs.doctorId === session.doctorId;
  const isCreator = vs.createdById === session.id;
  if (!isAdminRole && !isAssignedDoctor && !isCreator) {
    return { error: "Bu görüşmeye katılma yetkiniz yok." };
  }

  const jwt = await mintJitsiJwt({
    room: vs.roomName,
    name: session.name,
    isModerator: true,
    userId: `u${session.id}`,
    email: session.email,
  });

  await db
    .update(videoSessions)
    .set({
      status: vs.status === "planlandi" || vs.status === "hasta_bekliyor" ? "aktif" : vs.status,
      joinedDoctorAt: new Date(),
    })
    .where(eq(videoSessions.id, id));

  revalidatePath("/online-gorusme");
  return { domain: JITSI_DOMAIN, room: vs.roomName, jwt, displayName: session.name };
}

export async function endVideoSession(id: number): Promise<{ ok: true } | { error: string }> {
  const session = await requireWriter();
  const [vs] = await db
    .select({ id: videoSessions.id, tenantId: videoSessions.tenantId, patientId: videoSessions.patientId })
    .from(videoSessions)
    .where(eq(videoSessions.id, id))
    .limit(1);
  if (!vs || vs.tenantId !== session.tenantId) return { error: "Görüşme bulunamadı." };

  await db
    .update(videoSessions)
    .set({ status: "bitti", endedAt: new Date() })
    .where(eq(videoSessions.id, id));
  await logActivity(session, vs.patientId, "online_gorusme_bitir", `Online görüşme sonlandırıldı (#${id}).`);
  revalidatePath("/online-gorusme");
  return { ok: true };
}

export async function cancelVideoSession(id: number): Promise<{ ok: true } | { error: string }> {
  const session = await requireWriter();
  const [vs] = await db
    .select({ id: videoSessions.id, tenantId: videoSessions.tenantId, patientId: videoSessions.patientId, status: videoSessions.status })
    .from(videoSessions)
    .where(eq(videoSessions.id, id))
    .limit(1);
  if (!vs || vs.tenantId !== session.tenantId) return { error: "Görüşme bulunamadı." };
  if (vs.status === "bitti") return { error: "Biten görüşme iptal edilemez." };

  await db.update(videoSessions).set({ status: "iptal" }).where(eq(videoSessions.id, id));
  await logActivity(session, vs.patientId, "online_gorusme_iptal", `Online görüşme iptal edildi (#${id}).`);
  revalidatePath("/online-gorusme");
  return { ok: true };
}
