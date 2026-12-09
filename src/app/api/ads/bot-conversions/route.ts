import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Google Ads offline dönüşüm kaynağı — BOT NİYET (app → Google).
 *
 * avrupacerrahi.com.tr / .net soru-cevap botunda kullanıcı WhatsApp'a geçti
 * (outcome='whatsapp') veya aradı (outcome='aradi') VE iniş URL'sinden gclid
 * yakalandıysa, bunu Google Ads'e offline dönüşüm olarak gönderilebilir formatta döner.
 *
 * Bu, operasyon boru hattının (/api/ads/offline-conversions) ikizidir; aynı
 * ADS_INGEST_TOKEN ve aynı Google Ads Script bulkUpload deseni kullanılır.
 *
 * ÇİFTE SAYIM NOTU: Google Ads'te "Bot Niyet (Offline)" dönüşümü İKİNCİL
 * (gözlem) olarak kurulmalıdır; site genelindeki Whatsapp-XX / Telefon-XX
 * birincil dönüşümleriyle teklifte çakışmaması için. Buradaki değer, hastalığa
 * göre ağırlıklandırılmış niyet değeridir (value-based raporlama/analiz için).
 *
 * Yetki: ADS_INGEST_TOKEN (header x-ads-token).
 * GET /api/ads/bot-conversions?days=90
 */

const CONVERSION_NAME = "Bot Niyet (Offline)";

// Hastalığın operasyona dönüşme olasılığına göre niyet değeri (TRY).
// Operasyon değeri (~25.000) x tahmini dönüşüm olasılığı. Env ile ezilebilir.
const V_YUKSEK = Number(process.env.ADS_BOT_VALUE_YUKSEK ?? 2500); // cerrahi niyeti yüksek
const V_ORTA = Number(process.env.ADS_BOT_VALUE_ORTA ?? 1500);
const V_DUSUK = Number(process.env.ADS_BOT_VALUE_DUSUK ?? 750);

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
    SELECT bl.gclid                                                      AS gclid,
           ${CONVERSION_NAME}                                            AS "conversionName",
           to_char(COALESCE(bl.outcome_at, bl.created_at),
                   'YYYY-MM-DD HH24:MI:SS') || '+03:00'                  AS "conversionTime",
           CASE
             WHEN bl.condition_key IN
                  ('fistul','fissur','hemoroid','hemoroid_fissur','prolapsus','apse')
               THEN ${V_YUKSEK}
             WHEN bl.condition_key IN ('kil','kopekmemesi','sigil')
               THEN ${V_ORTA}
             ELSE ${V_DUSUK}
           END::int                                                      AS value,
           'TRY'                                                         AS currency,
           bl.condition_key                                             AS "conditionKey",
           bl.outcome::text                                             AS outcome
    FROM bot_leads bl
    WHERE bl.outcome::text IN ('whatsapp','aradi')
      AND bl.gclid IS NOT NULL
      AND bl.gclid <> ''
      AND COALESCE(bl.outcome_at, bl.created_at) >= ${cutoff}::date
    ORDER BY COALESCE(bl.outcome_at, bl.created_at) DESC
    LIMIT 5000
  `);

  const rows = result.rows;
  return NextResponse.json({ ok: true, count: rows.length, conversions: rows });
}
