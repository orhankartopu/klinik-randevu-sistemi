"use server";

import { revalidatePath } from "next/cache";
import { and, eq, isNotNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { nurseFollowupNotes, appointments, nurseLocalExams } from "@/lib/db/schema";
import { requireHemsireOrAdmin, requireWriter } from "@/lib/auth";
import { tenantWhere } from "@/lib/tenant";
import { logActivity } from "@/lib/log";

/** Bugünün tarihi (TR). Geçmiş günlere ait kayıtlar hiçbir zaman düzenlenemez. */
function todayIstanbul(): string {
  return new Date().toLocaleString("sv-SE", { timeZone: "Europe/Istanbul" }).slice(0, 10);
}

async function assertAppointmentIsToday(appointmentId: number): Promise<string | null> {
  const [appt] = await db
    .select({ date: appointments.date })
    .from(appointments)
    .where(eq(appointments.id, appointmentId));
  if (!appt) return "Randevu bulunamadı.";
  if (appt.date !== todayIstanbul()) {
    return "Bu kayıt bugüne ait değil, geçmiş kayıtlar düzenlenemez.";
  }
  return null;
}

/** Hemşire: bu işlem için "bir sonraki randevu" notu kaydeder/günceller. */
export async function saveNurseNote(appointmentId: number, patientId: number, note: string) {
  const session = await requireHemsireOrAdmin();
  const trimmed = note.trim();
  if (!trimmed) return { error: "Not boş olamaz." };

  const dateError = await assertAppointmentIsToday(appointmentId);
  if (dateError) return { error: dateError };

  const [existing] = await db
    .select({ id: nurseFollowupNotes.id, plannedAt: nurseFollowupNotes.plannedAt })
    .from(nurseFollowupNotes)
    .where(eq(nurseFollowupNotes.appointmentId, appointmentId));

  if (existing?.plannedAt) {
    return { error: "Bu kayıt temsilci tarafından zaten planlandı, artık düzenlenemez." };
  }

  if (existing) {
    await db
      .update(nurseFollowupNotes)
      .set({ note: trimmed, kontrolBitti: false, nurseId: session.id })
      .where(and(eq(nurseFollowupNotes.id, existing.id), tenantWhere(nurseFollowupNotes, session)));
  } else {
    await db.insert(nurseFollowupNotes).values({
      appointmentId, patientId, nurseId: session.id, note: trimmed, kontrolBitti: false,
      tenantId: session.tenantId,
    });
  }
  revalidatePath("/hemsire/islemler");
  revalidatePath("/yonetim/hemsire-notlari");
  return { success: true };
}

/** Hemşire: "kontrol bitti" — hastanın kontrol serisi tamamlandı, temsilciye iş düşmez. */
export async function markKontrolBitti(appointmentId: number, patientId: number) {
  const session = await requireHemsireOrAdmin();

  const dateError = await assertAppointmentIsToday(appointmentId);
  if (dateError) return { error: dateError };

  const [existing] = await db
    .select({ id: nurseFollowupNotes.id, plannedAt: nurseFollowupNotes.plannedAt })
    .from(nurseFollowupNotes)
    .where(eq(nurseFollowupNotes.appointmentId, appointmentId));

  if (existing?.plannedAt) {
    return { error: "Bu kayıt temsilci tarafından zaten planlandı, artık düzenlenemez." };
  }

  if (existing) {
    await db
      .update(nurseFollowupNotes)
      .set({ kontrolBitti: true, note: null, nurseId: session.id })
      .where(and(eq(nurseFollowupNotes.id, existing.id), tenantWhere(nurseFollowupNotes, session)));
  } else {
    await db.insert(nurseFollowupNotes).values({
      appointmentId, patientId, nurseId: session.id, note: null, kontrolBitti: true,
      tenantId: session.tenantId,
    });
  }
  revalidatePath("/hemsire/islemler");
  return { success: true };
}

/** Temsilci: hemşire notunu okuyup gerçek randevuyu planladıktan sonra "yapıldı" işaretler. */
export async function markPlanned(noteId: number) {
  const session = await requireWriter();
  await db
    .update(nurseFollowupNotes)
    .set({ plannedByRepId: session.id, plannedAt: new Date() })
    .where(and(eq(nurseFollowupNotes.id, noteId), isNotNull(nurseFollowupNotes.note), tenantWhere(nurseFollowupNotes, session)));
  revalidatePath("/yonetim/hemsire-notlari");
  return { success: true };
}

/**
 * Hemşire: zaten temsilci tarafından planlanmış (kilitli) bir nota düzeltme ekler.
 * Orijinal notu SİLMEZ/değiştirmez — ek bir alan olarak durur, temsilciye canlı
 * (SSE + ses + toast) bildirim gider, temsilci "gördüm" diyene kadar açık kalır.
 */
export async function addNurseNoteCorrection(noteId: number, correctionText: string) {
  const session = await requireHemsireOrAdmin();
  const trimmed = correctionText.trim();
  if (!trimmed) return { error: "Düzeltme metni boş olamaz." };

  const [existing] = await db
    .select({ id: nurseFollowupNotes.id, plannedAt: nurseFollowupNotes.plannedAt })
    .from(nurseFollowupNotes)
    .where(and(eq(nurseFollowupNotes.id, noteId), tenantWhere(nurseFollowupNotes, session)));
  if (!existing) return { error: "Not bulunamadı." };
  if (!existing.plannedAt) {
    return { error: "Bu not henüz planlanmadı, doğrudan düzenleyebilirsiniz." };
  }

  await db
    .update(nurseFollowupNotes)
    .set({ correctionNote: trimmed, correctionAt: new Date(), correctionAcknowledgedAt: null })
    .where(and(eq(nurseFollowupNotes.id, noteId), tenantWhere(nurseFollowupNotes, session)));

  revalidatePath("/hemsire/islemler/gecmis");
  revalidatePath("/yonetim/hemsire-notlari");
  return { success: true };
}

/** Temsilci/admin: düzeltmeyi görüp randevuyu buna göre revize ettikten sonra kapatır. */
export async function acknowledgeCorrection(
  noteId: number,
): Promise<{ success: true } | { error: string }> {
  const session = await requireWriter();
  await db
    .update(nurseFollowupNotes)
    .set({ correctionAcknowledgedAt: new Date() })
    .where(and(eq(nurseFollowupNotes.id, noteId), tenantWhere(nurseFollowupNotes, session)));
  revalidatePath("/yonetim/hemsire-notlari");
  return { success: true };
}

/**
 * Lokal muayene ekle (hemşire işlemi). Hasta YALNIZCA bugün 'geldi' olan hastalardan
 * seçilebilir (sunucu tarafı doğrulanır). Randevu/takvim oluşturmaz; hasta geçmişine
 * log düşer + Hemşire Performansı'nda sayılır.
 */
export async function addLocalExam(patientId: number, note?: string) {
  const session = await requireHemsireOrAdmin();
  if (!patientId) return { error: "Hasta seçilmedi." };

  // Hasta bugün 'geldi' mi? (seçim havuzu kısıtının sunucu tarafı güvencesi)
  const [ok] = await db
    .select({ id: appointments.id })
    .from(appointments)
    .where(
      and(
        eq(appointments.patientId, patientId),
        eq(appointments.date, todayIstanbul()),
        eq(appointments.status, "geldi"),
        eq(appointments.type, "randevu"),
        tenantWhere(appointments, session),
      ),
    )
    .limit(1);
  if (!ok) return { error: "Yalnızca bugün muayeneye gelen hastalara lokal muayene eklenebilir." };

  const trimmed = (note ?? "").trim().slice(0, 500) || null;
  await db.insert(nurseLocalExams).values({
    tenantId: session.tenantId,
    patientId,
    nurseId: session.id,
    note: trimmed,
  });
  await logActivity(session, patientId, "lokal_muayene", trimmed ? `Lokal muayene — ${trimmed}` : "Lokal muayene yapıldı");

  revalidatePath("/hemsire/islemler");
  revalidatePath(`/hastalar/${patientId}`);
  return { success: true };
}
