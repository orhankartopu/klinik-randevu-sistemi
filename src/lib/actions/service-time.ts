"use server";

import { sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/auth";
import { serviceTimeTypesFor } from "@/lib/constants";
import { logActivity } from "@/lib/log";

/** Oturum + bu randevu tipini işaretleme yetkisi kontrolü (yönetici/Asistan/hemşire ayrımı). */
async function guard(appointmentId: number) {
  const session = await requireSession();
  const types = serviceTimeTypesFor(session.id, session.role);
  if (types.length === 0) return { error: "Bu işlem size açık değil." as string };
  if (!appointmentId) return { error: "Randevu yok." as string };
  const trow = ((await db.execute(sql`select type from appointments where id = ${appointmentId}`)) as unknown as { rows: { type: string }[] }).rows[0];
  if (!trow || !types.includes(String(trow.type))) return { error: "Bu randevu tipini siz işaretleyemezsiniz." as string };
  return { session };
}

/** "Başladı" — hizmet başlangıç zamanını damgalar. */
export async function startService(appointmentId: number) {
  const g = await guard(appointmentId);
  if ("error" in g) return { error: g.error };
  await db.execute(sql`
    update appointments set service_started_at = now(), service_by = ${g.session.id}
    where id = ${appointmentId} and service_started_at is null
  `);
  await logActivity(g.session, null, "sure_basladi", `Randevu #${appointmentId} başladı`);
  revalidatePath("/sure-takibi");
  return { success: true };
}

/** "Bitti" — bitiş zamanını damgalar ve başlangıçtan süreyi hesaplar. */
export async function endService(appointmentId: number) {
  const g = await guard(appointmentId);
  if ("error" in g) return { error: g.error };
  await db.execute(sql`
    update appointments
    set service_ended_at = now(),
        service_by = ${g.session.id},
        service_duration_min = case
          when service_started_at is not null
          then greatest(1, round(extract(epoch from (now() - service_started_at)) / 60.0)::int)
          else service_duration_min end
    where id = ${appointmentId}
  `);
  await logActivity(g.session, null, "sure_bitti", `Randevu #${appointmentId} bitti`);
  revalidatePath("/sure-takibi");
  return { success: true };
}

/** Manuel süre (dk) girişi — başladı/bitti kullanmak istemeyen için. */
export async function setServiceDuration(appointmentId: number, minutes: number) {
  const g = await guard(appointmentId);
  if ("error" in g) return { error: g.error };
  const m = Math.round(Number(minutes));
  if (!Number.isFinite(m) || m < 1 || m > 600) return { error: "1–600 dk arası girin." };
  await db.execute(sql`
    update appointments set service_duration_min = ${m}, service_by = ${g.session.id}
    where id = ${appointmentId}
  `);
  await logActivity(g.session, null, "sure_manuel", `Randevu #${appointmentId} süre: ${m} dk`);
  revalidatePath("/sure-takibi");
  return { success: true };
}

/** Yanlış işaretlemede sıfırla. */
export async function resetService(appointmentId: number) {
  const g = await guard(appointmentId);
  if ("error" in g) return { error: g.error };
  await db.execute(sql`
    update appointments set service_started_at = null, service_ended_at = null, service_duration_min = null
    where id = ${appointmentId}
  `);
  await logActivity(g.session, null, "sure_sifirla", `Randevu #${appointmentId} süre sıfırlandı`);
  revalidatePath("/sure-takibi");
  return { success: true };
}
