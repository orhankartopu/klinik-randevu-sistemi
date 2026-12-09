"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { kbEntries } from "@/lib/db/schema";
import { requireSession } from "@/lib/auth";
import { allowedBotLangs } from "@/lib/data/bot-access";

type Status = "pending" | "approved" | "needs_revision";

/** Asistanın tek bir cevabını kaydeder / onaylar / revizyona işaretler.
 *  Kullanıcı yalnızca kendi atanmış dilindeki cevapları düzenleyebilir
 *  (admin/superadmin tüm dilleri). */
export async function saveKbEntry(input: {
  id: string;
  answer: string;
  status: Status;
  note?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const session = await requireSession();

  // Kaydın dili — düzenleme yetkisi bu dile göre kontrol edilir.
  const [entry] = await db
    .select({ lang: kbEntries.lang })
    .from(kbEntries)
    .where(eq(kbEntries.id, input.id))
    .limit(1);
  if (!entry) return { ok: false, error: "Kayıt bulunamadı." };

  const allowed = await allowedBotLangs(session);
  if (allowed !== null && !allowed.includes(entry.lang)) {
    return { ok: false, error: "Bu dildeki içeriği düzenleme yetkiniz yok." };
  }

  const by = session.name ?? "admin";
  await db
    .update(kbEntries)
    .set({
      answer: (input.answer || "").slice(0, 4000),
      status: input.status,
      note: (input.note || "").slice(0, 500),
      updatedAt: new Date(),
      updatedBy: by,
    })
    .where(eq(kbEntries.id, input.id));
  revalidatePath("/icerik-onay");
  return { ok: true };
}
