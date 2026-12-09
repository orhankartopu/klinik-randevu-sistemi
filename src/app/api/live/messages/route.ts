import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getMessagesSnapshot } from "@/lib/live/hub";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Canlı "Gelen Talep" beslemesi (tek seferlik kesit). Asıl canlı akış artık
 * /api/live/messages/stream (SSE); bu route geriye dönük uyumluluk + ilk-yükleme
 * fallback'i için duruyor. Sorgu mantığı hub.ts'te ortak.
 */
export async function GET() {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const data = await getMessagesSnapshot(session);
  return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
}
