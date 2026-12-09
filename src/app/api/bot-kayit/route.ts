import { NextResponse } from "next/server";
import { sql, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { botLeads } from "@/lib/db/schema";
import type { BotOutcome } from "@/lib/db/schema";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * avrupacerrahi.com.tr soru-cevap botunun kayıtlarını saklar.
 * KİŞİSEL VERİ YOK: isim/telefon alınmaz; yalnız sayfa, şikayet, süre, sonuç.
 *
 * Bot tarayıcıda çalıştığı için token tarayıcıya konmaz. Çağrı com.tr sitesinin
 * kendi backend proxy'sinden (sunucudan-sunucuya) gelir; gizli token (BOT_INTAKE_TOKEN)
 * yalnız orada durur. Bu, /api/intake ile aynı güvenlik desenidir.
 *
 * POST /api/bot-kayit
 *   Header: x-bot-token: <BOT_INTAKE_TOKEN>
 *
 *   Yeni kayıt   Body: { sourcePage?, complaint?, duration?, section?, conditionKey? }
 *                -> 201 { ok: true, id }
 *
 *   Sonuç güncelle Body: { id, outcome: "aradi" | "whatsapp" }
 *                -> 200 { ok: true }
 */

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type, x-bot-token, authorization",
};

const OUTCOMES: BotOutcome[] = ["dolduruldu", "aradi", "whatsapp"];

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

export async function POST(req: Request) {
  const configured = process.env.BOT_INTAKE_TOKEN;
  if (!configured) {
    return NextResponse.json(
      { ok: false, error: "BOT_INTAKE_TOKEN yapılandırılmamış." },
      { status: 500, headers: CORS },
    );
  }

  // Token doğrulama
  const header = req.headers.get("x-bot-token");
  const bearer = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  const token = header || bearer;
  if (token !== configured) {
    return NextResponse.json(
      { ok: false, error: "Yetkisiz." },
      { status: 401, headers: CORS },
    );
  }

  // Gövde
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "Geçersiz JSON." },
      { status: 400, headers: CORS },
    );
  }

  // --- Sonuç güncelleme (aradı / whatsapp) ---
  if (body.id != null) {
    const id = Number(body.id);
    const outcomeRaw = String(body.outcome ?? "").toLowerCase();
    if (!Number.isInteger(id) || id <= 0) {
      return NextResponse.json(
        { ok: false, error: "Geçersiz id." },
        { status: 422, headers: CORS },
      );
    }
    if (outcomeRaw === "dolduruldu" || !(OUTCOMES as string[]).includes(outcomeRaw)) {
      return NextResponse.json(
        { ok: false, error: "Geçersiz outcome." },
        { status: 422, headers: CORS },
      );
    }
    await db
      .update(botLeads)
      .set({
        outcome: outcomeRaw as BotOutcome,
        outcomeAt: sql`timezone('Europe/Istanbul', now())`,
      })
      .where(eq(botLeads.id, id));
    return NextResponse.json({ ok: true }, { status: 200, headers: CORS });
  }

  // --- Yeni kayıt ---
  const clip = (v: unknown, n: number) => {
    const s = String(v ?? "").trim();
    return s ? s.slice(0, n) : null;
  };

  const ip = clip(body.ip, 64);
  let city = clip(body.city, 120);
  let country = clip(body.country, 8);
  const region = clip(body.region, 120);

  // Sehir Cloudflare basligindan gelmediyse IP'den cozulur. Dis geo servisine
  // yalniz IP gider; yavas/basarisizsa kayit yine girer (kisa zaman asimi).
  if (ip && !city) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 2500);
      const geoRes = await fetch(`https://ipwho.is/${encodeURIComponent(ip)}`, {
        signal: ctrl.signal,
        headers: { "user-agent": "ac-randevu-bot-intake" },
      });
      clearTimeout(timer);
      const geo = (await geoRes.json().catch(() => null)) as
        | { success?: boolean; city?: string; country_code?: string }
        | null;
      if (geo && geo.success) {
        if (geo.city) city = geo.city.slice(0, 120);
        if (!country && geo.country_code) country = geo.country_code.slice(0, 8);
      }
    } catch {
      /* geo cozulemezse onemli degil, kayit devam eder */
    }
  }

  const [row] = await db
    .insert(botLeads)
    .values({
      sourcePage: clip(body.sourcePage, 500),
      complaint: clip(body.complaint, 300),
      duration: clip(body.duration, 64),
      section: clip(body.section, 300),
      conditionKey: clip(body.conditionKey, 32),
      ip,
      city,
      country,
      region,
      gclid: clip(body.gclid, 200),
      utmSource: clip(body.utmSource, 80),
      utmMedium: clip(body.utmMedium, 80),
      utmCampaign: clip(body.utmCampaign, 160),
      referrer: clip(body.referrer, 160),
      lang: clip(body.lang, 8) ?? "tr",
      outcome: "dolduruldu",
      createdAt: sql`timezone('Europe/Istanbul', now())`,
    })
    .returning({ id: botLeads.id });

  return NextResponse.json(
    { ok: true, id: row.id },
    { status: 201, headers: CORS },
  );
}
