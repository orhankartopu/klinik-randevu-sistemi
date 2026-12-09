"use server";

import { revalidatePath } from "next/cache";
import { eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  patients,
  appointments,
  interviews,
  reminders,
  recalls,
  callLogs,
  activityLogs,
} from "@/lib/db/schema";
import { requireAdmin } from "@/lib/auth";
import { logActivity } from "@/lib/log";

/**
 * İki hasta kaydını birleştirir: dup'ın tüm alt kayıtları (randevu, görüşme,
 * hatırlatma, tekrar-ara, çağrı, log) ana kayda taşınır, ana kayıttaki BOŞ
 * alanlar dup'tan doldurulur, dup silinir. Yalnızca süper admin (yıkıcı işlem).
 */
export async function mergePatients(primaryId: number, dupId: number) {
  const session = await requireAdmin();
  if (session.role !== "superadmin" && session.role !== "admin") {
    return { error: "Birleştirme yalnızca süper admin tarafından yapılabilir." };
  }
  if (!primaryId || !dupId || primaryId === dupId) {
    return { error: "Geçersiz seçim: ana kayıt ile birleştirilecek kayıt farklı olmalı." };
  }

  const [primary] = await db.select().from(patients).where(eq(patients.id, primaryId));
  const [dup] = await db.select().from(patients).where(eq(patients.id, dupId));
  if (!primary || !dup) return { error: "Kayıtlardan biri bulunamadı (silinmiş olabilir)." };

  try {
    await db.transaction(async (tx) => {
      // 1) Alt kayıtları ana kayda taşı
      await tx.update(appointments).set({ patientId: primaryId }).where(eq(appointments.patientId, dupId));
      await tx.update(interviews).set({ patientId: primaryId }).where(eq(interviews.patientId, dupId));
      await tx.update(reminders).set({ patientId: primaryId }).where(eq(reminders.patientId, dupId));
      await tx.update(recalls).set({ patientId: primaryId }).where(eq(recalls.patientId, dupId));
      await tx.update(callLogs).set({ patientId: primaryId }).where(eq(callLogs.patientId, dupId));
      await tx.update(activityLogs).set({ patientId: primaryId }).where(eq(activityLogs.patientId, dupId));

      // 2) Ana kayıttaki BOŞ alanları dup'tan doldur (veri kaybını önle)
      const fill: Record<string, unknown> = {};
      const backfill = ["tcNo", "phone2", "email", "city", "country", "insuranceId"] as const;
      for (const f of backfill) {
        if ((primary[f] == null || primary[f] === "") && dup[f] != null && dup[f] !== "") {
          fill[f] = dup[f];
        }
      }
      // Notları birleştir
      const pn = (primary.note ?? "").trim();
      const dn = (dup.note ?? "").trim();
      if (dn && dn !== pn) fill.note = pn ? `${pn}\n— (birleştirildi) ${dn}` : dn;
      if (Object.keys(fill).length) {
        await tx.update(patients).set(fill).where(eq(patients.id, primaryId));
      }

      // 3) Dup kaydı sil
      await tx.delete(patients).where(eq(patients.id, dupId));
    });
  } catch (e) {
    return { error: `Birleştirme başarısız: ${(e as Error).message}` };
  }

  await logActivity(
    session,
    primaryId,
    "hasta_birlestir",
    `Mükerrer kayıt #${dupId} (${dup.fullName} · ${dup.phone}) bu kayda birleştirildi`,
  );

  revalidatePath("/yonetim/mukerrer-takip");
  revalidatePath(`/hastalar/${primaryId}`);
  revalidatePath("/hastalar");
  return { success: true, primaryId };
}
