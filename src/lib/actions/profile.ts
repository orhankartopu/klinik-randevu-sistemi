"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { requireSession, createSession } from "@/lib/auth";

/** Kullanıcının kendi ad/e-posta bilgisini günceller. */
export async function updateOwnProfile(formData: FormData) {
  const session = await requireSession();
  const name = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();

  if (!name || !email) return { error: "Ad ve e-posta zorunludur." };

  const existing = await db.query.users.findFirst({
    where: eq(users.email, email),
  });
  if (existing && existing.id !== session.id) {
    return { error: "Bu e-posta başka bir kullanıcıda kayıtlı." };
  }

  await db.update(users).set({ name, email }).where(eq(users.id, session.id));
  // Oturum çerezini güncel ad/e-posta ile yenile
  await createSession({ ...session, name, email });
  revalidatePath("/profil");
  return { success: true };
}

/** Kullanıcının kendi şifresini değiştirir (mevcut şifre doğrulanır). */
/**
 * Kullanıcı kendi şifresini DEĞİŞTİREMEZ (yönetici kararı). Aksiyon devre dışı;
 * doğrudan çağrılsa bile reddedilir. Şifre sıfırlama yalnızca yönetici tarafından yapılır.
 */
export async function changeOwnPassword(_formData: FormData) {
  await requireSession();
  return { error: "Şifre değiştirme kapalıdır. Lütfen yöneticinize başvurun." };
}
