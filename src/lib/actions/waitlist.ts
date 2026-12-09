"use server";

import { revalidatePath } from "next/cache";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { waitlist, patients } from "@/lib/db/schema";
import { requireWriter } from "@/lib/auth";
import { tenantWhere } from "@/lib/tenant";
import { logActivity } from "@/lib/log";
import { shiftBlockReason } from "@/lib/data/shift";
import type { AppointmentType } from "@/lib/db/schema";

type WaitlistStatus = "bekliyor" | "cagrildi" | "planlandi" | "iptal";
const VALID_STATUS: WaitlistStatus[] = ["bekliyor", "cagrildi", "planlandi", "iptal"];
const VALID_TYPE: AppointmentType[] = ["randevu", "kontrol", "seans", "operasyon"];

export async function addToWaitlist(input: {
  patientId: number;
  treatmentId?: number | null;
  doctorId?: number | null;
  preferredType?: string;
  earliestDate?: string | null;
  latestDate?: string | null;
  priority?: number;
  note?: string | null;
}) {
  const session = await requireWriter();
  const shiftErr = await shiftBlockReason(session);
  if (shiftErr) return { error: shiftErr };

  if (!input.patientId) return { error: "Hasta zorunlu." };
  const [p] = await db
    .select({ id: patients.id, centerId: patients.centerId })
    .from(patients)
    .where(and(eq(patients.id, input.patientId), tenantWhere(patients, session)));
  if (!p) return { error: "Hasta bulunamadı." };

  const preferredType = (VALID_TYPE.includes(input.preferredType as AppointmentType)
    ? input.preferredType
    : "operasyon") as AppointmentType;
  const priority = [0, 1, 2].includes(Number(input.priority)) ? Number(input.priority) : 0;

  await db.insert(waitlist).values({
    patientId: input.patientId,
    treatmentId: input.treatmentId || null,
    doctorId: input.doctorId || null,
    preferredType,
    earliestDate: input.earliestDate || null,
    latestDate: input.latestDate || null,
    priority,
    note: (input.note ?? "").trim() || null,
    representativeId: session.id,
    centerId: p.centerId ?? session.centerId ?? null,
    tenantId: session.tenantId,
  });

  await logActivity(session, input.patientId, "bekleme_ekle", "Bekleme listesine eklendi");
  revalidatePath("/bekleme");
  revalidatePath(`/hastalar/${input.patientId}`);
  return { success: true };
}

export async function setWaitlistStatus(id: number, status: string) {
  const session = await requireWriter();
  if (!VALID_STATUS.includes(status as WaitlistStatus)) return { error: "Geçersiz durum." };

  const [row] = await db
    .update(waitlist)
    .set({
      status: status as WaitlistStatus,
      calledAt: status === "cagrildi" ? sql`timezone('Europe/Istanbul', now())` : undefined,
    })
    .where(and(eq(waitlist.id, id), tenantWhere(waitlist, session)))
    .returning({ patientId: waitlist.patientId });
  if (!row) return { error: "Kayıt bulunamadı." };

  if (row) {
    const LBL: Record<string, string> = { bekliyor: "sıraya alındı", cagrildi: "çağrıldı", planlandi: "planlandı", iptal: "listeden çıkarıldı" };
    await logActivity(session, row.patientId, "bekleme_durum", `Bekleme: ${LBL[status] ?? status}`);
    revalidatePath(`/hastalar/${row.patientId}`);
  }
  revalidatePath("/bekleme");
  return { success: true };
}
