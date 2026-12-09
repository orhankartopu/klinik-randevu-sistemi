import { NextResponse } from "next/server";
import { transcribeBuffer, coachTurn, appendTranscript } from "@/lib/ai/live-coach";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Canlı ses ucu — Windows yakalama istemcisi ham WAV parçası yollar.
 * Sunucu: OpenAI ile metne çevirir → (müşteriyse) Claude cue üretir → döndürür + loglar.
 * Auth: Bearer <LIVE_COACH_TOKEN>.  POST ?sessionId=1&who=musteri|temsilci  (body: WAV baytları)
 */
function authed(req: Request): boolean {
  const token =
    req.headers.get("x-coach-token") ||
    (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  return !!process.env.LIVE_COACH_TOKEN && token === process.env.LIVE_COACH_TOKEN;
}

export async function POST(req: Request) {
  if (!authed(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const url = new URL(req.url);
  const sessionId = Number(url.searchParams.get("sessionId"));
  const who = url.searchParams.get("who") === "temsilci" ? "temsilci" : "musteri";
  if (!sessionId) return NextResponse.json({ error: "sessionId gerekli" }, { status: 400 });

  const buf = Buffer.from(await req.arrayBuffer());
  if (buf.length < 1200) return NextResponse.json({ ok: true, transcript: "", cues: [] }); // çok kısa/sessiz

  try {
    const text = await transcribeBuffer(buf, "proktoloji genel cerrahi randevu hattı");
    if (!text) return NextResponse.json({ ok: true, transcript: "", cues: [] });
    if (who === "temsilci") {
      await appendTranscript(sessionId, "Temsilci: " + text);
      return NextResponse.json({ ok: true, who, transcript: text, cues: [] });
    }
    const cues = await coachTurn({ sessionId, text: "Müşteri: " + text });
    return NextResponse.json({ ok: true, who, transcript: text, cues });
  } catch (e) {
    return NextResponse.json(
      { error: "server", detail: e instanceof Error ? e.message : String(e) },
      { status: 500 },
    );
  }
}
