import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { adSpend } from "@/lib/db/schema";

/**
 * Google Ads Script webhook alıcısı. Ads Script günlük kampanya metriklerini
 * buraya POST eder; (date, campaign) benzersizdir → tekrar gönderim GÜNCELLER (upsert).
 * Yetki: ADS_INGEST_TOKEN (header x-ads-token veya body.token).
 */
export async function POST(req: Request) {
  const token = process.env.ADS_INGEST_TOKEN;
  if (!token) return NextResponse.json({ error: "server not configured" }, { status: 500 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }
  const b = (body ?? {}) as { token?: string; rows?: unknown[] };
  const sent = req.headers.get("x-ads-token") ?? b.token ?? "";
  if (sent !== token) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const rows = Array.isArray(b.rows) ? b.rows : [];
  if (!rows.length) return NextResponse.json({ ok: true, upserted: 0 });

  const N = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  };
  let upserted = 0;
  for (const raw of rows.slice(0, 2000)) {
    const r = (raw ?? {}) as Record<string, unknown>;
    const date = String(r.date ?? "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const campaign = String(r.campaign ?? "(all)").slice(0, 200) || "(all)";
    await db
      .insert(adSpend)
      .values({
        date,
        campaign,
        impressions: Math.round(N(r.impressions)),
        clicks: Math.round(N(r.clicks)),
        cost: N(r.cost),
        conversions: N(r.conversions),
      })
      .onConflictDoUpdate({
        target: [adSpend.date, adSpend.campaign],
        set: {
          impressions: Math.round(N(r.impressions)),
          clicks: Math.round(N(r.clicks)),
          cost: N(r.cost),
          conversions: N(r.conversions),
          updatedAt: sql`now()`,
        },
      });
    upserted++;
  }
  return NextResponse.json({ ok: true, upserted });
}
