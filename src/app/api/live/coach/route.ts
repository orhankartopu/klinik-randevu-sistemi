import { NextResponse } from "next/server";
import { startSession, coachTurn, endSession } from "@/lib/ai/live-coach";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Canlı Koç ucu — Mac Mini (STT) buraya konuşma parçası gönderir, cue döner.
 * Auth: "Authorization: Bearer <LIVE_COACH_TOKEN>" veya "x-coach-token".
 * POST body:
 *   { action: "start", agentName?, source?, callLogId? } -> { ok, sessionId }
 *   { action: "turn",  sessionId, text }                 -> { ok, cues: [...] }
 *   { action: "end",   sessionId }                       -> { ok }
 */
function authed(req: Request): boolean {
  const token =
    req.headers.get("x-coach-token") ||
    (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  return !!process.env.LIVE_COACH_TOKEN && token === process.env.LIVE_COACH_TOKEN;
}

export async function POST(req: Request) {
  if (!authed(req)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  let body: { action?: string; sessionId?: number; text?: string; agentName?: string; source?: string; callLogId?: number };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "bad json" }, { status: 400 });
  }

  try {
    switch (body.action) {
      case "start": {
        const sessionId = await startSession({
          agentName: body.agentName ?? null,
          source: body.source ?? null,
          callLogId: body.callLogId ?? null,
        });
        return NextResponse.json({ ok: true, sessionId });
      }
      case "turn": {
        if (!body.sessionId || typeof body.text !== "string") {
          return NextResponse.json({ error: "sessionId ve text gerekli" }, { status: 400 });
        }
        const cues = await coachTurn({ sessionId: Number(body.sessionId), text: body.text });
        return NextResponse.json({ ok: true, cues });
      }
      case "end": {
        if (!body.sessionId) {
          return NextResponse.json({ error: "sessionId gerekli" }, { status: 400 });
        }
        await endSession(Number(body.sessionId));
        return NextResponse.json({ ok: true });
      }
      default:
        return NextResponse.json({ error: "bilinmeyen action" }, { status: 400 });
    }
  } catch (e) {
    return NextResponse.json(
      { error: "server", detail: e instanceof Error ? e.message : String(e) },
      { status: 500 },
    );
  }
}
