import { NextResponse } from "next/server";
import { generateMotivation } from "@/lib/ai/rep-motivation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Motivasyon koçu ucu — bir temsilci için lider mesajı + sayılar.
 * Auth: Bearer <LIVE_COACH_TOKEN> veya x-coach-token.  GET ?repId=123
 * (/api/live/coach altında olduğu için middleware PUBLIC_PATHS zaten kapsar.)
 */
function authed(req: Request): boolean {
  const token =
    req.headers.get("x-coach-token") ||
    (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  return !!process.env.LIVE_COACH_TOKEN && token === process.env.LIVE_COACH_TOKEN;
}

export async function GET(req: Request) {
  if (!authed(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const repId = Number(new URL(req.url).searchParams.get("repId"));
  if (!repId) return NextResponse.json({ error: "repId gerekli" }, { status: 400 });
  try {
    const r = await generateMotivation(repId);
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    return NextResponse.json(
      { error: "server", detail: e instanceof Error ? e.message : String(e) },
      { status: 500 },
    );
  }
}
