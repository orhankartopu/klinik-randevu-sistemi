import { NextResponse } from "next/server";
import { checkRepScoreChanges } from "@/lib/data/rep-score-watch";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * Temsilci çağrı-kalite puanı değişim takibi (haftalık cron).
 *   Header: x-cron-token: <QA_SCORE_TOKEN>
 * Güncel puanları önceki snapshot'la karşılaştırır; değişen temsilciler için
 * yönetici/süperadmin ntfy kanalına ("📊 Temsilci Puan") bildirim gönderir.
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
  const r = await checkRepScoreChanges();
  return NextResponse.json({ ok: true, ...r });
}
