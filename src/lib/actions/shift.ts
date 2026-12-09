"use server";

import { revalidatePath } from "next/cache";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { shiftOverrides } from "@/lib/db/schema";
import { requireWriter } from "@/lib/auth";

/**
 * Vardiya dışı çalışma nedeni — temsilci kendi vardiyası dışında ilk işleme başlarken
 * günde bir kez girer. (user_id, day) benzersiz → aynı gün tekrar girerse günceller.
 */
export async function setShiftOverride(reason: string) {
  const session = await requireWriter();
  const r = (reason || "").trim();
  if (r.length < 3) return { error: "Lütfen geçerli bir neden girin." };

  // Her giriş (oturum) için ayrı kayıt — gün-benzersiz DEĞİL; her login'de yeniden sorulur.
  await db.insert(shiftOverrides).values({
    userId: session.id,
    day: sql`(now() at time zone 'Europe/Istanbul')::date`,
    reason: r.slice(0, 500),
  });

  revalidatePath("/", "layout");
  return { success: true };
}
