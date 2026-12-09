"use server";

import { revalidatePath } from "next/cache";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { announcementAcks, appState } from "@/lib/db/schema";
import { requireSession } from "@/lib/auth";
import { announcementToShow } from "@/lib/data/announcements";
import { SECOND_CALL_REP_IDS } from "@/lib/constants";
import { publishNtfy, MUKERRER_TOPIC } from "@/lib/ntfy";

const TR_REP_IDS = [...SECOND_CALL_REP_IDS]; // Temsilci B, Temsilci A, Temsilci C, Temsilci D

/** 4 TR temsilcinin HEPSİ bu duyuruyu onayladıysa (ve daha önce bildirilmediyse) süperadmine ntfy. */
async function notifyIfAllTrAcked(key: string) {
  const rows = await db
    .select({ userId: announcementAcks.userId })
    .from(announcementAcks)
    .where(and(eq(announcementAcks.announcementKey, key), inArray(announcementAcks.userId, TR_REP_IDS)));
  const distinct = new Set(rows.map((r) => r.userId));
  if (distinct.size < TR_REP_IDS.length) return;

  const flagKey = `ann_${key}_trnotified`;
  const [f] = await db.select({ value: appState.value }).from(appState).where(eq(appState.key, flagKey)).limit(1);
  if (f?.value === "1") return; // zaten bildirildi
  await db
    .insert(appState)
    .values({ key: flagKey, value: "1" })
    .onConflictDoUpdate({ target: appState.key, set: { value: "1" } });
  await publishNtfy(MUKERRER_TOPIC, {
    title: "📢 Duyuru tüm TR temsilcilerce onaylandı",
    message: "Temsilci B, Temsilci A, Temsilci C ve Temsilci D — hepsi duyuruyu okuyup onayladı.",
    priority: 4,
    tags: ["white_check_mark"],
  });
}

/** İstemci yoklaması: oturumdaki kullanıcıya gösterilecek duyuru anahtarı (yoksa null).
 *  Açık sekmelerin yenileme beklemeden popup'ı anlık göstermesi için. */
export async function pendingAnnouncement(): Promise<string | null> {
  const session = await requireSession();
  return announcementToShow(session);
}

/** Kullanıcı duyuruyu okuyup onayladı → ack kaydı (tekrar gösterilmez). */
export async function acknowledgeAnnouncement(key: string) {
  const session = await requireSession();
  if (!key) return { error: "Geçersiz duyuru." };
  await db
    .insert(announcementAcks)
    .values({ userId: session.id, announcementKey: key })
    .onConflictDoNothing();
  // TR temsilciyse ve hepsi onayladıysa süperadmine bildir (best-effort).
  if (TR_REP_IDS.includes(session.id)) {
    try {
      await notifyIfAllTrAcked(key);
    } catch {
      /* bildirim hatası akışı bozmasın */
    }
  }
  revalidatePath("/", "layout");
  return { success: true };
}
