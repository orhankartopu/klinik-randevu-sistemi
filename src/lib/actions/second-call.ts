"use server";

import { sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireWriter } from "@/lib/auth";
import { canUseSecondCall } from "@/lib/constants";
import { getCurrentTenantId } from "@/lib/tenant";
import { logActivity } from "@/lib/log";

export type SecondCallResult = "ulasildi" | "ulasilamadi" | "randevu_aldi";
const VALID: SecondCallResult[] = ["ulasildi", "ulasilamadi", "randevu_aldi"];
const LABEL: Record<SecondCallResult, string> = {
  ulasildi: "Ulaşıldı", ulasilamadi: "Ulaşılamadı", randevu_aldi: "Randevu Aldı",
};

/**
 * 2. Arama sonucunu kaydeder. İşaretlenen hasta havuzdan düşer (second_call_log'a yazılır),
 * yönetici/süperadmin logunda kim-ne-kadar sayımı buradan gelir.
 */
export async function logSecondCall(patientId: number, result: SecondCallResult) {
  const session = await requireWriter();
  if (!canUseSecondCall(session.id)) return { error: "Bu işlem yalnız Türk çağrı merkezi ekibine açıktır." };
  if (!patientId) return { error: "Hasta bulunamadı." };
  if (!VALID.includes(result)) return { error: "Geçersiz sonuç." };
  const tid = await getCurrentTenantId();

  // Çifte kayıt koruması: aynı hasta için zaten log varsa tekrar ekleme.
  await db.execute(sql`
    insert into second_call_log (patient_id, rep_id, rep_name, result, tenant_id)
    select ${patientId}, ${session.id}, ${session.name}, ${result}, ${tid}
    where not exists (select 1 from second_call_log s where s.patient_id = ${patientId})
  `);

  await logActivity(session, patientId, "ikinci_arama", `2. Arama: ${LABEL[result]}`);
  revalidatePath("/ikinci-arama");
  return { success: true };
}
