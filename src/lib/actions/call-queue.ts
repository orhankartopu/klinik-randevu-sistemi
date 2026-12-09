"use server";

import { sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireWriter } from "@/lib/auth";
import { logActivity } from "@/lib/log";

export type CallOutcome = "geliyor" | "ulasilamadi" | "iptal" | "erteledi";
const VALID: CallOutcome[] = ["geliyor", "ulasilamadi", "iptal", "erteledi"];
const ETIKET: Record<CallOutcome, string> = {
  geliyor: "Geliyor (teyit)",
  ulasilamadi: "Ulaşılamadı",
  iptal: "İptal etti",
  erteledi: "Ertelendi",
};

/**
 * Temsilci teyit araması sonucunu işaretler. 'iptal' aynı zamanda randevuyu iptale çeker.
 * confirm_status set edilince randevu kuyruktan düşer.
 */
export async function setCallOutcome(appointmentId: number, outcome: CallOutcome) {
  const session = await requireWriter();
  if (!appointmentId) return { error: "Randevu bulunamadı." };
  if (!VALID.includes(outcome)) return { error: "Geçersiz sonuç." };

  await db.execute(sql`
    update appointments
    set confirm_status = ${outcome},
        confirm_at = now(),
        confirm_by = ${session.id}
        ${outcome === "iptal" ? sql`, status = 'iptal', cancelled_at = (now() at time zone 'Europe/Istanbul')` : sql``}
    where id = ${appointmentId}
  `);

  await logActivity(session, null, "teyit_arama", `Randevu #${appointmentId}: ${ETIKET[outcome]}`);
  revalidatePath("/arama-kuyrugu");
  revalidatePath("/randevular");
  return { success: true };
}

export type WinbackOutcome = "randevu" | "ilgilenmiyor" | "ulasilamadi";
const WB_VALID: WinbackOutcome[] = ["randevu", "ilgilenmiyor", "ulasilamadi"];
const WB_ETIKET: Record<WinbackOutcome, string> = {
  randevu: "Yeni randevu aldı",
  ilgilenmiyor: "İlgilenmiyor",
  ulasilamadi: "Ulaşılamadı",
};

/** Geri kazanım araması sonucunu işaretler; işaretlenen hasta kuyruktan düşer. */
export async function setWinbackOutcome(appointmentId: number, outcome: WinbackOutcome) {
  const session = await requireWriter();
  if (!appointmentId) return { error: "Randevu bulunamadı." };
  if (!WB_VALID.includes(outcome)) return { error: "Geçersiz sonuç." };
  await db.execute(sql`
    update appointments
    set winback_status = ${outcome}, winback_at = now(), winback_by = ${session.id}
    where id = ${appointmentId}
  `);
  await logActivity(session, null, "geri_kazanim", `Randevu #${appointmentId}: ${WB_ETIKET[outcome]}`);
  revalidatePath("/arama-kuyrugu");
  return { success: true };
}
