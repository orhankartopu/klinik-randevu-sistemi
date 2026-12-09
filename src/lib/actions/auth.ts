"use server";

import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import {
  createSession,
  destroySession,
  verifyPassword,
  type SessionUser,
} from "@/lib/auth";
import { loginBlockedSeconds, loginFail, loginSuccess } from "@/lib/login-guard";

export type LoginState = { error?: string };

export async function loginAction(
  _prev: LoginState,
  formData: FormData,
): Promise<LoginState> {
  const email = String(formData.get("email") ?? "")
    .trim()
    .toLowerCase();
  const password = String(formData.get("password") ?? "");

  if (!email || !password) {
    return { error: "E-posta ve şifre gereklidir." };
  }

  // Brute-force koruması: IP+email başına başarısız deneme sınırı
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  const guardKey = `${ip}|${email}`;
  const blocked = loginBlockedSeconds(guardKey);
  if (blocked > 0) {
    const dk = Math.ceil(blocked / 60);
    return { error: `Çok fazla hatalı deneme. ${dk} dakika sonra tekrar deneyin.` };
  }

  const user = await db.query.users.findFirst({
    where: eq(users.email, email),
  });

  if (!user || !user.isActive) {
    loginFail(guardKey);
    return { error: "E-posta veya şifre hatalı." };
  }

  const ok = await verifyPassword(password, user.passwordHash);
  if (!ok) {
    loginFail(guardKey);
    return { error: "E-posta veya şifre hatalı." };
  }
  loginSuccess(guardKey);

  const sessionUser: SessionUser = {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    tenantId: user.tenantId,
    centerId: user.centerId,
    doctorId: user.doctorId,
  };
  await createSession(sessionUser);
  redirect("/?hosgeldin=1");
}

export async function logoutAction(): Promise<void> {
  await destroySession();
  redirect("/giris");
}
