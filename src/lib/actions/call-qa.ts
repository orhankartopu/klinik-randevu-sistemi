"use server";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { scoreUnscored, scoreEffort } from "@/lib/ai/call-qa";
import { generateWeeklyGoals } from "@/lib/ai/qa-coaching";
import { generateCharacters } from "@/lib/ai/rep-character";

/** Panelden "Puanla" — bir parti puanlanmamış çağrıyı işler (yönetici/süperadmin). */
export async function scoreCallsNow(): Promise<{ error?: string; scored?: number; failed?: number }> {
  await requireAdmin();
  const r = await scoreUnscored(20);
  revalidatePath("/yonetim/cagri-karnesi");
  return r;
}

/** "Çaba Puanla" — puanlanmış çağrılara İkna Çabası denetimi ekler. */
export async function scoreEffortNow(): Promise<{ error?: string; scored?: number; failed?: number }> {
  await requireAdmin();
  const r = await scoreEffort(20);
  revalidatePath("/yonetim/cagri-karnesi");
  return r;
}

/** "Hedef Üret" — odak temsilciler için bu haftanın koçluk hedeflerini AI ile üretir. */
export async function generateGoalsNow(): Promise<{ error?: string; made?: number }> {
  await requireAdmin();
  const r = await generateWeeklyGoals();
  revalidatePath("/yonetim/temsilci-gelisim");
  return r;
}

/** "Karakter Analizi Üret" — odak temsilciler için detaylı konuşma karakteri çıkarır. */
export async function generateCharactersNow(): Promise<{ error?: string; made?: number }> {
  await requireAdmin();
  const r = await generateCharacters();
  revalidatePath("/yonetim/temsilci-gelisim");
  return r;
}
