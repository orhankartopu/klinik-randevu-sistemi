import { NextResponse } from "next/server";
import { runAbuseAudit } from "@/lib/ai/abuse-audit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Günlük AI suistimal denetimi (cron).
 *   Header: x-cron-token: <ABUSE_AUDIT_TOKEN>
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const token =
    req.headers.get("x-cron-token") ||
    (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "") ||
    url.searchParams.get("token");
  if (!process.env.ABUSE_AUDIT_TOKEN || token !== process.env.ABUSE_AUDIT_TOKEN) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const windowDays = Number(url.searchParams.get("days")) || 30;
  const r = await runAbuseAudit(windowDays, null);
  return NextResponse.json({ ok: true, ...r });
}
