import { NextResponse } from "next/server";
import { scoreUnscored, scoreEffort } from "@/lib/ai/call-qa";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * QA karnesi toplu işleme (cron).
 *   Header: x-cron-token: <QA_SCORE_TOKEN>   ?limit=20&mode=qa|effort
 *   mode=qa (varsayılan): 6 kriterli karne. mode=effort: ikna çabası denetimi.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const token =
    req.headers.get("x-cron-token") ||
    (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "") ||
    url.searchParams.get("token");
  if (!process.env.QA_SCORE_TOKEN || token !== process.env.QA_SCORE_TOKEN) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const limit = Number(url.searchParams.get("limit")) || 20;
  const mode = url.searchParams.get("mode") === "effort" ? "effort" : "qa";
  const r = mode === "effort" ? await scoreEffort(limit) : await scoreUnscored(limit);
  return NextResponse.json({ ok: true, mode, ...r });
}
