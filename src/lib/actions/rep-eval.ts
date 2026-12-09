"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { evaluateAndStore } from "@/lib/ai/rep-eval-run";

/** Bir temsilciyi son 2 ayın AI çağrı özetlerinden değerlendirir (yönetici/superadmin). */
export async function runRepEvaluation(repId: number) {
  await requireAdmin();
  const r = await evaluateAndStore(repId);
  if (!r.ok) return { error: r.error };
  revalidatePath("/yonetim/temsilci-degerlendirme");
  revalidatePath(`/yonetim/temsilci-degerlendirme/${repId}`);
  return { success: true, ...r };
}
