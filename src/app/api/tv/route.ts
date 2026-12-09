import { NextResponse } from "next/server";
import { getTvDashData } from "@/lib/data/tv-dash";

export const dynamic = "force-dynamic";

/**
 * TV panosu veri API'si. TV'de oturum açmak pratik olmadığından yetki,
 * URL token'ıyla verilir: /api/tv?t=<TV_DASH_TOKEN> (veya x-tv-token header).
 * Token .env.prod'daki TV_DASH_TOKEN'dır; proxy.ts bu yolu public bırakır,
 * asıl kontrol buradadır.
 */
export async function GET(req: Request) {
  const token = process.env.TV_DASH_TOKEN;
  if (!token) return NextResponse.json({ error: "server not configured" }, { status: 500 });

  const url = new URL(req.url);
  const sent = req.headers.get("x-tv-token") ?? url.searchParams.get("t") ?? "";
  if (sent !== token) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const data = await getTvDashData();
  return NextResponse.json(data, { headers: { "cache-control": "no-store" } });
}
