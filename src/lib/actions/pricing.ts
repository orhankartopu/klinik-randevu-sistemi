"use server";

import { sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { appState } from "@/lib/db/schema";
import { requireAdmin } from "@/lib/auth";
import { logActivity } from "@/lib/log";
import { PRICE_SCRIPT_KEY } from "@/lib/data/pricing";

const CATS = ["yerli", "yabanci"];
const CURS = ["TRY", "USD", "EUR"];

/** Yeni muayene ücreti kaydı (geçmiş korunur; en güncel = bugüne göre son geçerli). Sadece admin. */
export async function setExamFee(input: { category: string; currency: string; amount: number; effectiveFrom?: string; note?: string }) {
  const session = await requireAdmin();
  const amount = Math.round(Number(input.amount));
  if (!CATS.includes(input.category)) return { error: "Geçersiz kategori." };
  if (!CURS.includes(input.currency)) return { error: "Geçersiz para birimi." };
  if (!Number.isFinite(amount) || amount <= 0) return { error: "Geçerli bir tutar girin." };
  const eff = input.effectiveFrom && /^\d{4}-\d{2}-\d{2}$/.test(input.effectiveFrom) ? input.effectiveFrom : null;

  await db.execute(sql`
    insert into exam_fee (amount_tl, category, currency, effective_from, note, created_by)
    values (${amount}, ${input.category}, ${input.currency},
      ${eff ? sql`${eff}::date` : sql`(now() at time zone 'Europe/Istanbul')::date`},
      ${input.note?.trim() || null}, ${session.id})
  `);
  await logActivity(session, null, "fiyat_guncelle", `Muayene ücreti ${input.category}/${input.currency}: ${amount}`);
  revalidatePath("/yonetim/fiyatlandirma");
  return { success: true };
}

/** Temsilci scriptini günceller (app_state). Sadece admin. */
export async function setPriceScript(text: string) {
  const session = await requireAdmin();
  const v = String(text ?? "").trim().slice(0, 800);
  if (v.length < 10) return { error: "Script çok kısa." };
  await db.insert(appState).values({ key: PRICE_SCRIPT_KEY, value: v }).onConflictDoUpdate({ target: appState.key, set: { value: v } });
  await logActivity(session, null, "fiyat_script_guncelle", "Fiyat scripti güncellendi");
  revalidatePath("/yonetim/fiyatlandirma");
  return { success: true };
}
