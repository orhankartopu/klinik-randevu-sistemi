import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { canViewRooms } from "@/lib/constants";
import { getRooms } from "@/lib/data/rooms";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Gözlem Odası canlı durum beslemesi (polling). */
export async function GET() {
  const session = await getSession();
  if (!session || !canViewRooms(session.role, session.id)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const data = await getRooms();
  return NextResponse.json({ rooms: data }, { headers: { "Cache-Control": "no-store" } });
}
