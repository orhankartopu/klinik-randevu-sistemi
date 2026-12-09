"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { treatments, calendarBlocks, treatmentCombos, shiftAssignments, appointmentDayCaps, appointmentHourWindows, appState } from "@/lib/db/schema";
import { SHIFT_RULES_KEY } from "@/lib/data/shift";
import { requireAdmin } from "@/lib/auth";
import type { AppointmentType } from "@/lib/db/schema";
import { SHIFT_SLOTS } from "@/lib/shift";
import { and as and2b, eq as eq2b, isNull as isNull2b } from "drizzle-orm";

const VALID_TYPES: AppointmentType[] = ["randevu", "kontrol", "seans", "operasyon"];

/* ---------------- Tedavi kuralları ---------------- */

export async function updateTreatmentRule(
  id: number,
  bufferMinutes: number,
  ruleNote: string,
) {
  await requireAdmin();
  await db
    .update(treatments)
    .set({
      bufferMinutes: Number.isFinite(bufferMinutes) ? Math.max(0, bufferMinutes) : 0,
      ruleNote: ruleNote.trim() || null,
    })
    .where(eq(treatments.id, id));
  revalidatePath("/yonetim/tedavi-kurallari");
  return { success: true };
}

export async function setTreatmentActive(id: number, isActive: boolean) {
  await requireAdmin();
  await db.update(treatments).set({ isActive }).where(eq(treatments.id, id));
  revalidatePath("/yonetim/tedavi-kurallari");
  return { success: true };
}

/* ---------------- Kombinasyon süre kuralları ---------------- */

export async function addTreatmentCombo(formData: FormData) {
  await requireAdmin();
  const doctorId = formData.get("doctorId") ? Number(formData.get("doctorId")) : null;
  const treatmentId = formData.get("treatmentId") ? Number(formData.get("treatmentId")) : null;
  const rawType = String(formData.get("appointmentType") ?? "");
  const appointmentType = VALID_TYPES.includes(rawType as AppointmentType)
    ? (rawType as AppointmentType)
    : null;
  const durationMinutes = Number(formData.get("durationMinutes"));
  const note = String(formData.get("note") ?? "").trim();

  if (!Number.isFinite(durationMinutes) || durationMinutes <= 0) {
    return { error: "Geçerli bir süre (dk) girin." };
  }
  // En az bir ayırt edici alan olsun ki kural anlamlı olsun
  if (!doctorId && !treatmentId && !appointmentType) {
    return { error: "Doktor, tedavi veya işlem tipinden en az birini seçin." };
  }

  await db.insert(treatmentCombos).values({
    doctorId,
    treatmentId,
    appointmentType,
    durationMinutes: Math.round(durationMinutes),
    note: note || null,
  });
  revalidatePath("/yonetim/tedavi-kurallari");
  return { success: true };
}

export async function setTreatmentComboActive(id: number, isActive: boolean) {
  await requireAdmin();
  await db.update(treatmentCombos).set({ isActive }).where(eq(treatmentCombos.id, id));
  revalidatePath("/yonetim/tedavi-kurallari");
  return { success: true };
}

export async function deleteTreatmentCombo(id: number) {
  await requireAdmin();
  await db.delete(treatmentCombos).where(eq(treatmentCombos.id, id));
  revalidatePath("/yonetim/tedavi-kurallari");
  return { success: true };
}

/* ---------------- Talep yönlendirme (segment → temsilci) ---------------- */

export async function addSegmentRoute(segment: string, userId: number) {
  await requireAdmin();
  const { segmentRoutes } = await import("@/lib/db/schema");
  await db.insert(segmentRoutes).values({ segment, userId }).onConflictDoNothing();
  revalidatePath("/yonetim/talep-yonlendirme");
  return { success: true };
}

export async function removeSegmentRoute(segment: string, userId: number) {
  await requireAdmin();
  const { segmentRoutes } = await import("@/lib/db/schema");
  const { and: and2 } = await import("drizzle-orm");
  await db
    .delete(segmentRoutes)
    .where(and2(eq(segmentRoutes.segment, segment), eq(segmentRoutes.userId, userId)));
  revalidatePath("/yonetim/talep-yonlendirme");
  return { success: true };
}

/* ---------------- Nöbet çizelgesi ---------------- */

export async function setShiftAssignment(slot: string, userId: number | null) {
  await requireAdmin();
  if (!SHIFT_SLOTS.some((s) => s.key === slot)) {
    return { error: "Geçersiz vardiya." };
  }
  await db
    .insert(shiftAssignments)
    .values({ slot, userId })
    .onConflictDoUpdate({
      target: shiftAssignments.slot,
      set: { userId },
    });
  revalidatePath("/yonetim/nobet");
  return { success: true };
}

/**
 * Nöbetçi kurallarının ana açık/kapalı anahtarı. Pasif yapılırsa vardiya-dışı
 * engelleme, modal ve loglama tamamen devre dışı kalır (app_state'te saklanır).
 */
export async function setShiftRulesEnabled(enabled: boolean) {
  await requireAdmin();
  await db
    .insert(appState)
    .values({ key: SHIFT_RULES_KEY, value: enabled ? "true" : "false" })
    .onConflictDoUpdate({ target: appState.key, set: { value: enabled ? "true" : "false" } });
  revalidatePath("/", "layout");
  revalidatePath("/yonetim/nobet");
  return { success: true, enabled };
}

/* ---------------- Takvim kapatma (doktor izin) ---------------- */

export async function addCalendarBlock(formData: FormData) {
  const session = await requireAdmin();
  const doctorId = formData.get("doctorId") ? Number(formData.get("doctorId")) : null;
  const startDate = String(formData.get("startDate") ?? "");
  const endDate = String(formData.get("endDate") ?? "") || startDate;
  const reason = String(formData.get("reason") ?? "").trim();

  if (!startDate) return { error: "Başlangıç tarihi gerekli." };
  if (endDate < startDate) return { error: "Bitiş, başlangıçtan önce olamaz." };

  await db.insert(calendarBlocks).values({
    doctorId,
    startDate,
    endDate,
    reason: reason || null,
    centerId: session.centerId,
    createdBy: session.id,
  });
  revalidatePath("/yonetim/takvim");
  revalidatePath("/randevular");
  return { success: true };
}

export async function deleteCalendarBlock(id: number) {
  await requireAdmin();
  await db.delete(calendarBlocks).where(eq(calendarBlocks.id, id));
  revalidatePath("/yonetim/takvim");
  revalidatePath("/randevular");
  return { success: true };
}

/* ---------------- İstisna günleri (randevu tipi bazlı günlük üst sınır) ---------------- */

export async function addDayCap(formData: FormData) {
  const session = await requireAdmin();
  const date = String(formData.get("date") ?? "");
  const doctorId = formData.get("doctorId") ? Number(formData.get("doctorId")) : null;
  const rawType = String(formData.get("type") ?? "");
  const type = VALID_TYPES.includes(rawType as AppointmentType) ? (rawType as AppointmentType) : null;
  const maxCount = Number(formData.get("maxCount"));
  const note = String(formData.get("note") ?? "").trim();

  if (!date) return { error: "Tarih gerekli." };
  if (!type) return { error: "Geçerli bir randevu tipi seçin." };
  if (!Number.isFinite(maxCount) || maxCount < 0) return { error: "Geçerli bir üst sınır girin (0 veya üzeri)." };

  // Aynı tarih + doktor + tip için zaten bir sınır varsa güncelle (yinelenen kayıt oluşturma).
  const [existing] = await db
    .select({ id: appointmentDayCaps.id })
    .from(appointmentDayCaps)
    .where(
      and2b(
        eq2b(appointmentDayCaps.date, date),
        eq2b(appointmentDayCaps.type, type),
        doctorId ? eq2b(appointmentDayCaps.doctorId, doctorId) : isNull2b(appointmentDayCaps.doctorId),
      ),
    );

  if (existing) {
    await db
      .update(appointmentDayCaps)
      .set({ maxCount: Math.round(maxCount), note: note || null })
      .where(eq(appointmentDayCaps.id, existing.id));
  } else {
    await db.insert(appointmentDayCaps).values({
      date,
      doctorId,
      type,
      maxCount: Math.round(maxCount),
      note: note || null,
      centerId: session.centerId,
      createdBy: session.id,
    });
  }
  revalidatePath("/yonetim/istisna-gunleri");
  revalidatePath("/randevular");
  return { success: true };
}

export async function deleteDayCap(id: number) {
  await requireAdmin();
  await db.delete(appointmentDayCaps).where(eq(appointmentDayCaps.id, id));
  revalidatePath("/yonetim/istisna-gunleri");
  revalidatePath("/randevular");
  return { success: true };
}

/* ---------------- Doktor çalışma saati (belirli tarih için saat penceresi) ---------------- */

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export async function addHourWindow(formData: FormData) {
  const session = await requireAdmin();
  const date = String(formData.get("date") ?? "");
  const doctorId = formData.get("doctorId") ? Number(formData.get("doctorId")) : null;
  const startTime = String(formData.get("startTime") ?? "").trim();
  const endTime = String(formData.get("endTime") ?? "").trim();
  const note = String(formData.get("note") ?? "").trim();

  if (!date) return { error: "Tarih gerekli." };
  if (!HHMM.test(startTime) || !HHMM.test(endTime)) return { error: "Geçerli saat girin (SS:DD)." };
  if (endTime <= startTime) return { error: "Bitiş saati başlangıçtan sonra olmalı." };

  // Aynı tarih + doktor için zaten pencere varsa güncelle (yinelenen kayıt oluşturma).
  const [existing] = await db
    .select({ id: appointmentHourWindows.id })
    .from(appointmentHourWindows)
    .where(
      and2b(
        eq2b(appointmentHourWindows.date, date),
        doctorId ? eq2b(appointmentHourWindows.doctorId, doctorId) : isNull2b(appointmentHourWindows.doctorId),
      ),
    );

  if (existing) {
    await db
      .update(appointmentHourWindows)
      .set({ startTime, endTime, note: note || null })
      .where(eq(appointmentHourWindows.id, existing.id));
  } else {
    await db.insert(appointmentHourWindows).values({
      date,
      doctorId,
      startTime,
      endTime,
      note: note || null,
      centerId: session.centerId,
      createdBy: session.id,
    });
  }
  revalidatePath("/yonetim/istisna-gunleri");
  revalidatePath("/randevular");
  return { success: true };
}

export async function deleteHourWindow(id: number) {
  await requireAdmin();
  await db.delete(appointmentHourWindows).where(eq(appointmentHourWindows.id, id));
  revalidatePath("/yonetim/istisna-gunleri");
  revalidatePath("/randevular");
  return { success: true };
}
