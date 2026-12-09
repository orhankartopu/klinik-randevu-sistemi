"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { reminders, recalls } from "@/lib/db/schema";
import { requireWriter } from "@/lib/auth";
import { tenantWhere } from "@/lib/tenant";
import { shiftBlockReason } from "@/lib/data/shift";

export async function markReminderDone(id: number, done: boolean) {
  const session = await requireWriter();
  const shiftErr = await shiftBlockReason(session);
  if (shiftErr) return { error: shiftErr };
  const upd = await db.update(reminders).set({ isDone: done }).where(and(eq(reminders.id, id), tenantWhere(reminders, session))).returning({ id: reminders.id });
  if (upd.length === 0) return { error: "Kayıt bulunamadı." };
  revalidatePath("/hatirlatmalar");
  revalidatePath("/");
  return { success: true };
}

export async function setRecallStatus(
  id: number,
  status: "bekliyor" | "arandi" | "ulasilamadi" | "kapandi",
) {
  const session = await requireWriter();
  const shiftErr = await shiftBlockReason(session);
  if (shiftErr) return { error: shiftErr };
  const upd = await db.update(recalls).set({ status }).where(and(eq(recalls.id, id), tenantWhere(recalls, session))).returning({ id: recalls.id });
  if (upd.length === 0) return { error: "Kayıt bulunamadı." };
  revalidatePath("/tekrar-ara");
  revalidatePath("/");
  return { success: true };
}
