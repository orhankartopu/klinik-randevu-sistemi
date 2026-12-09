"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { requireAdmin, hashPassword } from "@/lib/auth";
import { isBotLang } from "@/lib/bot-langs";
import type { Role } from "@/lib/db/schema";

const ROLES: Role[] = ["superadmin", "admin", "temsilci", "doktor", "vezne", "hemsire"];

function parseForm(formData: FormData) {
  const name = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const role = String(formData.get("role") ?? "temsilci") as Role;
  const centerId = formData.get("centerId") ? Number(formData.get("centerId")) : null;
  const doctorId = formData.get("doctorId") ? Number(formData.get("doctorId")) : null;
  // Bot panelleri dil atamaları (checkbox'lar) — yalnızca geçerli kodlar, tekilleştirilmiş.
  const botLangs = Array.from(
    new Set(formData.getAll("botLangs").map(String).filter(isBotLang)),
  );
  return { name, email, role, centerId, doctorId, botLangs };
}

export async function createUser(formData: FormData) {
  const session = await requireAdmin();
  const { name, email, role, centerId, doctorId, botLangs } = parseForm(formData);
  const password = String(formData.get("password") ?? "");

  if (!name || !email || !password) {
    return { error: "Ad, e-posta ve şifre zorunludur." };
  }
  if (!ROLES.includes(role)) return { error: "Geçersiz rol." };
  // Süper admin rolünü yalnızca süper admin atayabilir
  if (role === "superadmin" && session.role !== "superadmin") {
    return { error: "Süper admin rolünü atama yetkiniz yok." };
  }

  const existing = await db.query.users.findFirst({
    where: eq(users.email, email),
  });
  if (existing) return { error: "Bu e-posta zaten kayıtlı." };

  await db.insert(users).values({
    name,
    email,
    passwordHash: await hashPassword(password),
    role,
    centerId,
    doctorId: role === "doktor" ? doctorId : null,
    botLangs,
  });
  revalidatePath("/yonetim/kullanicilar");
  return { success: true };
}

export async function updateUser(id: number, formData: FormData) {
  const session = await requireAdmin();
  const { name, email, role, centerId, doctorId, botLangs } = parseForm(formData);
  if (!name || !email) return { error: "Ad ve e-posta zorunludur." };
  if (!ROLES.includes(role)) return { error: "Geçersiz rol." };
  // Süper admin ataması/düzenlemesi yalnızca süper admin tarafından yapılabilir
  if (session.role !== "superadmin") {
    if (role === "superadmin") return { error: "Süper admin rolünü atama yetkiniz yok." };
    const target = await db.query.users.findFirst({ where: eq(users.id, id) });
    if (target?.role === "superadmin") {
      return { error: "Bu kullanıcıyı düzenleme yetkiniz yok." };
    }
  }

  const existing = await db.query.users.findFirst({
    where: eq(users.email, email),
  });
  if (existing && existing.id !== id) {
    return { error: "Bu e-posta başka bir kullanıcıda kayıtlı." };
  }

  await db
    .update(users)
    .set({
      name,
      email,
      role,
      centerId,
      doctorId: role === "doktor" ? doctorId : null,
      botLangs,
    })
    .where(eq(users.id, id));

  const password = String(formData.get("password") ?? "");
  if (password) {
    await db
      .update(users)
      .set({ passwordHash: await hashPassword(password) })
      .where(eq(users.id, id));
  }

  revalidatePath("/yonetim/kullanicilar");
  return { success: true };
}

export async function toggleUserActive(id: number, active: boolean) {
  const session = await requireAdmin();
  if (session.id === id && !active) {
    return { error: "Kendi hesabınızı pasifleştiremezsiniz." };
  }
  await db.update(users).set({ isActive: active }).where(eq(users.id, id));
  revalidatePath("/yonetim/kullanicilar");
  return { success: true };
}
