"use server";
import { eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { rooms } from "@/lib/db/schema";
import { requireSession } from "@/lib/auth";
import { canManageRooms } from "@/lib/constants";
import { logActivity } from "@/lib/log";
import type { RoomStatus } from "@/lib/data/rooms";

function label(status: RoomStatus): string {
  return status === "dolu" ? "DOLU" : status === "bloke" ? "BLOKE" : "BOŞ";
}

/**
 * Oda durumunu ayarlar: boş | dolu | bloke.
 * "bloke" için untilISO (bugün ilgili saat) verilir; o saat gelince getRooms otomatik boşa döndürür.
 * Yalnız süperadmin + oda yetkili hemşire (Sorumlu hemşire).
 */
export async function setRoomStatus(
  id: number,
  status: RoomStatus,
  untilISO?: string,
): Promise<{ error?: string; status?: RoomStatus }> {
  const session = await requireSession();
  if (!canManageRooms(session.role, session.id)) {
    return { error: "Bu işlemi yapma yetkiniz yok." };
  }

  const [cur] = await db.select({ name: rooms.name }).from(rooms).where(eq(rooms.id, id));
  if (!cur) return { error: "Oda bulunamadı." };

  let blockedUntil: Date | null = null;
  let detailExtra = "";
  if (status === "bloke") {
    const d = untilISO ? new Date(untilISO) : null;
    if (!d || isNaN(d.getTime()) || d.getTime() <= Date.now()) {
      return { error: "Geçerli bir bloke saati seçin." };
    }
    blockedUntil = d;
    detailExtra = ` (${d.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" })}'e kadar)`;
  }

  await db
    .update(rooms)
    .set({
      status,
      blockedUntil,
      updatedAt: sql`timezone('Europe/Istanbul', now())`,
      updatedById: session.id,
      updatedByName: session.name,
    })
    .where(eq(rooms.id, id));

  await logActivity(session, null, "oda_durum", `${cur.name} → ${label(status)}${detailExtra}`);
  return { status };
}

/** Geriye dönük uyumluluk: boş↔dolu çevirir. */
export async function toggleRoom(id: number): Promise<{ error?: string; status?: RoomStatus }> {
  const session = await requireSession();
  if (!canManageRooms(session.role, session.id)) {
    return { error: "Bu işlemi yapma yetkiniz yok." };
  }
  const [cur] = await db.select({ status: rooms.status }).from(rooms).where(eq(rooms.id, id));
  if (!cur) return { error: "Oda bulunamadı." };
  return setRoomStatus(id, cur.status === "dolu" ? "bos" : "dolu");
}
