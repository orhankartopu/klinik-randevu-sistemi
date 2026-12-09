import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Google Ads offline dönüşüm kaynağı (app → Google).
 * Son 90 günde operasyon (type='operasyon', status='geldi') olan ve gclid'i bilinen
 * hastaları, Google Ads Script'in yükleyeceği formatta döner.
 * gclid: önce patients.gclid, yoksa aynı telefonlu inquiries kaydından (web formu).
 * Yetki: ADS_INGEST_TOKEN (header x-ads-token) — /api/ads/ingest ile aynı.
 */

// Operasyon dönüşüm değeri (TRY). treatments'ta fiyat yok → sabit yüksek değer.
const OPERASYON_DEGERI = Number(process.env.ADS_OPERASYON_VALUE ?? 25000);
const CONVERSION_NAME = "Operasyon (Offline)";

export async function GET(req: Request) {
  const token = process.env.ADS_INGEST_TOKEN;
  if (!token) {
    return NextResponse.json({ error: "server not configured" }, { status: 500 });
  }
  const sent = req.headers.get("x-ads-token") ?? "";
  if (sent !== token) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const url = new URL(req.url);
  const days = Math.min(Math.max(Number(url.searchParams.get("days") ?? 90), 1), 90);
  const cutoff = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);

  const result = await db.execute(sql`
    SELECT COALESCE(p.gclid, ig.gclid)                                   AS gclid,
           ${CONVERSION_NAME}                                            AS "conversionName",
           to_char(a.date, 'YYYY-MM-DD') || ' 12:00:00+03:00'           AS "conversionTime",
           ${OPERASYON_DEGERI}::int                                      AS value,
           'TRY'                                                         AS currency
    FROM appointments a
    JOIN patients p ON p.id = a.patient_id
    LEFT JOIN LATERAL (
      SELECT i.gclid FROM inquiries i
      WHERE i.phone = p.phone AND i.gclid IS NOT NULL
      ORDER BY i.created_at DESC LIMIT 1
    ) ig ON true
    WHERE a.type = 'operasyon'
      AND a.status = 'geldi'
      AND a.date >= ${cutoff}::date
      AND COALESCE(p.gclid, ig.gclid) IS NOT NULL
    ORDER BY a.date DESC
    LIMIT 5000
  `);

  const rows = result.rows;
  return NextResponse.json({ ok: true, count: rows.length, conversions: rows });
}
