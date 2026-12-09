import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getUpdatesSnapshot } from "@/lib/live/hub";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Canlı bildirim beslemesi (tek seferlik kesit) — "bugün eklenen" randevu/işlem kayıtları.
 * Asıl canlı akış artık /api/live/updates/stream (SSE); bu route geriye dönük
 * uyumluluk + ilk-yükleme fallback'i için duruyor. Sorgu mantığı hub.ts'te ortak.
 */
export async function GET() {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const data = await getUpdatesSnapshot(session);
  return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
}
