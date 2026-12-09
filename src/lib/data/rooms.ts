import "server-only";
import { asc, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { rooms } from "@/lib/db/schema";

export type RoomStatus = "bos" | "dolu" | "bloke";
export type RoomRow = {
  id: number;
  name: string;
  status: RoomStatus;
  blockedUntil: Date | null;
  updatedByName: string | null;
  updatedAt: Date | null;
};

function normStatus(s: string): RoomStatus {
  return s === "dolu" ? "dolu" : s === "bloke" ? "bloke" : "bos";
}

export async function getRooms(): Promise<RoomRow[]> {
  // Süresi dolan blokeleri otomatik boşa döndür (tembel temizlik)
  await db.execute(
    sql`update rooms set status = 'bos', blocked_until = null
        where status = 'bloke' and blocked_until is not null and blocked_until <= now()`,
  );

  const rows = await db.select().from(rooms).orderBy(asc(rooms.id));
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    status: normStatus(r.status),
    blockedUntil: r.blockedUntil ?? null,
    updatedByName: r.updatedByName ?? null,
    updatedAt: r.updatedAt ?? null,
  }));
}
