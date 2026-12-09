import { NextResponse } from "next/server";
import { runMailIntake } from "@/lib/mail-intake";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * HubSpot form maillerini Gmail'den çekip "Gelen Talep"e çevirir.
 * Cron ile 1-2 dakikada bir çağrılır. Token ile korunur.
 *   GET /api/mail/pull   Header: x-cron-token: <MAIL_PULL_TOKEN>
 *   (Geriye dönük: ?token=... da kabul edilir ama header tercih edilmeli — URL loglara düşer.)
 */
export async function GET(req: Request) {
  const header = req.headers.get("x-cron-token");
  const bearer = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const query = new URL(req.url).searchParams.get("token");
  const token = header || bearer || query;
  if (!process.env.MAIL_PULL_TOKEN || token !== process.env.MAIL_PULL_TOKEN) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const res = await runMailIntake();
    return NextResponse.json(res, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
