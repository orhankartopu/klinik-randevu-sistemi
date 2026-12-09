"use server";

import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { requireSession, requireAdmin, createSession, type SessionUser } from "@/lib/auth";
import { logActivity } from "@/lib/log";

/**
 * Süper admin başka bir kullanıcının hesabına geçer (impersonation). Orijinal süper admin
 * kimliği oturumda saklanır (impersonatedBy) → istediği an geri döner. Başlangıç loglanır.
 */
export async function impersonateUser(userId: number) {
  const session = await requireAdmin();
  if (session.role !== "superadmin") {
    return { error: "Yalnızca süper admin kullanıcı olarak giriş yapabilir." };
  }
  if (userId === session.id) return { error: "Kendinize giriş yapamazsınız." };

  const target = await db.query.users.findFirst({ where: eq(users.id, userId) });
  if (!target || !target.isActive) return { error: "Kullanıcı bulunamadı veya pasif." };
  if (target.role === "superadmin") return { error: "Başka bir süper admine giriş yapılamaz." };

  // Zaten impersonate ediyorsak orijinal süper admini koru (iç içe geçme yok)
  const original = session.impersonatedBy ?? { id: session.id, name: session.name };

  await logActivity(session, null, "impersonate", `${target.name} (${target.email}) olarak giriş yapıldı`);

  const impersonated: SessionUser = {
    id: target.id,
    name: target.name,
    email: target.email,
    role: target.role,
    tenantId: target.tenantId,
    centerId: target.centerId,
    doctorId: target.doctorId,
    impersonatedBy: original,
  };
  await createSession(impersonated);
  redirect("/");
}

/** Impersonation'dan orijinal süper admin hesabına geri döner. */
export async function stopImpersonation() {
  const session = await requireSession();
  if (!session.impersonatedBy) redirect("/");

  const orig = await db.query.users.findFirst({ where: eq(users.id, session.impersonatedBy!.id) });
  // Güvenlik: yalnızca gerçek bir süper admine geri dönülebilir
  if (!orig || orig.role !== "superadmin") redirect("/giris");

  await createSession({
    id: orig!.id,
    name: orig!.name,
    email: orig!.email,
    role: orig!.role,
    tenantId: orig!.tenantId,
    centerId: orig!.centerId,
    doctorId: orig!.doctorId,
  });
  redirect("/");
}
