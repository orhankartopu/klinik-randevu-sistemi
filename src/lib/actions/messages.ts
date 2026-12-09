"use server";

import { revalidatePath } from "next/cache";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { teamMessages, inquiries, patients } from "@/lib/db/schema";
import { requireWriter } from "@/lib/auth";
import { tenantWhere } from "@/lib/tenant";
import { getUserSegments } from "@/lib/data/messages";
import { logActivity } from "@/lib/log";
import { shiftBlockReason } from "@/lib/data/shift";

/**
 * "Mail geliyormuş gibi" — test/simülasyon talebi oluşturur (gerçek IMAP kurulana kadar
 * akışı denemek için). Segment atanır; ilgili temsilcinin gelen kutusuna düşer.
 */
export async function createTestInquiry(fullName: string, phone: string, segment: string) {
  const session = await requireWriter();
  const [row] = await db
    .insert(inquiries)
    .values({
      fullName: (fullName || "").trim() || "Test Talep",
      phone: (phone || "").trim() || null,
      source: "web",
      status: "yeni",
      segment: segment || null,
      tenantId: session.tenantId,
      createdAt: sql`timezone('Europe/Istanbul', now())`,
    })
    .returning({ id: inquiries.id });
  revalidatePath("/mesajlar");
  return { success: true, id: row.id };
}

export async function convertInquiryToPatient(inquiryId: number) {
  const session = await requireWriter();
  const shiftErr = await shiftBlockReason(session);
  if (shiftErr) return { error: shiftErr };
  const inq = await db.query.inquiries.findFirst({
    where: and(eq(inquiries.id, inquiryId), tenantWhere(inquiries, session)),
  });
  if (!inq) return { error: "Talep bulunamadı." };

  // "Yabancı hasta" kuralı: TR temsilcileri (Temsilci B/Temsilci C/Temsilci A/Temsilci D = TR segmenti)
  // yerli kaydeder; yabancı-dil temsilcileri (ve yabancı-dil talepleri) yabancı kaydeder.
  const admin = session.role === "admin" || session.role === "superadmin";
  const segs = admin ? [] : await getUserSegments(session.id);
  const repIsForeign = !admin && !segs.includes("TR");
  const langIsForeign = !!inq.segment && inq.segment !== "TR";
  const patientType =
    repIsForeign || langIsForeign ? "yabanci" : inq.patientType;

  const [patient] = await db
    .insert(patients)
    .values({
      fullName: inq.fullName,
      phone: inq.phone ?? "",
      patientType,
      callType: inq.source,
      note: inq.requestNote,
      representativeId: session.id,
      centerId: session.centerId,
      tenantId: session.tenantId,
      createdAt: sql`timezone('Europe/Istanbul', now())`,
    })
    .returning({ id: patients.id });

  await db
    .update(inquiries)
    .set({ status: "randevu" })
    .where(and(eq(inquiries.id, inquiryId), tenantWhere(inquiries, session)));

  await logActivity(session, patient.id, "hasta_ekle", "Talepten hastaya çevrildi");
  revalidatePath("/mesajlar");
  return { patientId: patient.id };
}

/**
 * "Hastaya Çevir" — OTOMATİK KAYIT AÇMAZ. Telefon zaten kayıtlıysa mevcut hastanın
 * detayına yönlendirir; değilse hasta kayıt formuna talebin bilgileri ÖN-DOLU gider,
 * kaydı kullanıcı yapar.
 */
export async function startInquiryConversion(inquiryId: number) {
  const session = await requireWriter();
  const shiftErr = await shiftBlockReason(session);
  if (shiftErr) return { error: shiftErr };
  const inq = await db.query.inquiries.findFirst({ where: and(eq(inquiries.id, inquiryId), tenantWhere(inquiries, session)) });
  if (!inq) return { error: "Talep bulunamadı." };

  // Telefon zaten kayıtlı mı? (son 10 hane)
  const digits = (inq.phone || "").replace(/\D/g, "");
  if (digits.length >= 10) {
    const last10 = digits.slice(-10);
    const [p] = await db
      .select({ id: patients.id, fullName: patients.fullName })
      .from(patients)
      .where(sql`right(regexp_replace(coalesce(${patients.phone}, ''), '[^0-9]', '', 'g'), 10) = ${last10}`)
      .limit(1);
    if (p) {
      await db.update(inquiries).set({ status: "randevu" }).where(and(eq(inquiries.id, inquiryId), tenantWhere(inquiries, session)));
      revalidatePath("/mesajlar");
      return { existingId: p.id, existingName: p.fullName };
    }
  }

  // Yabancı hasta kuralı (kayıt tipini önceden belirle)
  const admin = session.role === "admin" || session.role === "superadmin";
  const segs = admin ? [] : await getUserSegments(session.id);
  const repIsForeign = !admin && !segs.includes("TR");
  const langIsForeign = !!inq.segment && inq.segment !== "TR";
  const patientType = repIsForeign || langIsForeign ? "yabanci" : (inq.patientType ?? "turk");

  return {
    prefill: {
      fullName: inq.fullName ?? "",
      phone: inq.phone ?? "",
      callType: inq.source ?? "web",
      patientType,
      note: inq.requestNote ?? "",
    },
    inquiryId,
  };
}

export async function postTeamMessage(formData: FormData) {
  const session = await requireWriter();
  const shiftErr = await shiftBlockReason(session);
  if (shiftErr) return { error: shiftErr };
  const body = String(formData.get("body") ?? "").trim();
  if (!body) return { error: "Mesaj boş olamaz." };

  await db.insert(teamMessages).values({ userId: session.id, body });
  revalidatePath("/mesajlar");
  return { success: true };
}

/** Talep detayı açılınca "okundu" işaretler (yalnızca "yeni" ise; vardiya engeli uygulanmaz). */
export async function markInquiryRead(id: number) {
  const session = await requireWriter();
  await db
    .update(inquiries)
    .set({ status: "okundu" })
    .where(and(eq(inquiries.id, id), eq(inquiries.status, "yeni"), tenantWhere(inquiries, session)));
  revalidatePath("/mesajlar");
  revalidatePath("/");
  return { success: true };
}

export async function updateInquiryStatus(
  id: number,
  status: "yeni" | "okundu" | "randevu" | "kapandi",
) {
  const session = await requireWriter();
  const shiftErr = await shiftBlockReason(session);
  if (shiftErr) return { error: shiftErr };
  await db.update(inquiries).set({ status }).where(and(eq(inquiries.id, id), tenantWhere(inquiries, session)));
  revalidatePath("/mesajlar");
  revalidatePath("/");
  return { success: true };
}
