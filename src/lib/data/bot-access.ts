import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { isAdmin } from "@/lib/constants";
import { requireSession, type SessionUser } from "@/lib/auth";
import { isBotLang } from "@/lib/bot-langs";

/**
 * Bu oturumun bot panellerinde (Bot Kayıtları / İçerik Onayı) GÖREBİLECEĞİ diller.
 *  - admin / superadmin  → null  (kısıt yok: tüm diller)
 *  - diğer roller        → users.bot_langs (kendisine atanmış diller; çöp değerler elenir)
 * Dil ataması DB'den okunur (JWT'den değil) ki değişiklik anında etki etsin,
 * kullanıcının tekrar giriş yapmasına gerek kalmasın.
 */
export async function allowedBotLangs(
  session: Pick<SessionUser, "id" | "role">,
): Promise<string[] | null> {
  if (isAdmin(session.role)) return null;
  const [row] = await db
    .select({ b: users.botLangs })
    .from(users)
    .where(eq(users.id, session.id))
    .limit(1);
  const list = Array.isArray(row?.b) ? row!.b : [];
  return list.filter(isBotLang);
}

/**
 * Bot panelleri için erişim kapısı. admin/superadmin her zaman girer; diğer
 * roller yalnızca en az bir dil atanmışsa. Değilse anasayfaya yönlendirir.
 * Döndürdüğü `allowed`: null = tüm diller, aksi halde izinli dil kodları.
 */
export async function requireBotPanel(): Promise<{
  session: SessionUser;
  allowed: string[] | null;
}> {
  const session = await requireSession();
  const allowed = await allowedBotLangs(session);
  if (allowed !== null && allowed.length === 0) {
    const { redirect } = await import("next/navigation");
    redirect("/");
  }
  return { session, allowed };
}
