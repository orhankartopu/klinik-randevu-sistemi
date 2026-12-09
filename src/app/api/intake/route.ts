import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { inquiries } from "@/lib/db/schema";
import type { CallType, PatientType } from "@/lib/db/schema";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Web sitesi iletişim/randevu formlarından gelen talepleri "Gelen Talepler"e
 * (inquiries) kaydeder. Sunucudan-sunucuya çağrı için tasarlandı: gizli token
 * (INTAKE_TOKEN) tarayıcıya değil, sitenin backend'ine konur.
 *
 * POST /api/intake
 *   Header:  x-intake-token: <INTAKE_TOKEN>   (veya Authorization: Bearer <token>)
 *   Body (JSON): { fullName, phone?, note?, source?, patientType?, segment? }
 *   segment (TR/EN/RU...) verilirse talep Talep Yönlendirme'deki temsilcilere düşer
 *   ve canlı bildirim/rozet tetiklenir.
 */

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type, x-intake-token, authorization",
};

const SOURCES: CallType[] = ["web", "telefon", "whatsapp"];

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

export async function POST(req: Request) {
  const configured = process.env.INTAKE_TOKEN;
  if (!configured) {
    return NextResponse.json(
      { ok: false, error: "INTAKE_TOKEN yapılandırılmamış." },
      { status: 500, headers: CORS },
    );
  }

  // Token doğrulama
  const header = req.headers.get("x-intake-token");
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

  const fullName = String(body.fullName ?? body.name ?? "").trim();
  if (!fullName) {
    return NextResponse.json(
      { ok: false, error: "fullName zorunludur." },
      { status: 422, headers: CORS },
    );
  }

  const phoneRaw = String(body.phone ?? body.telefon ?? "").trim();
  const phone = phoneRaw ? phoneRaw.slice(0, 32) : null;

  const note = String(body.note ?? body.message ?? body.mesaj ?? "").trim() || null;

  const sourceRaw = String(body.source ?? "web").toLowerCase();
  const source = (SOURCES as string[]).includes(sourceRaw)
    ? (sourceRaw as CallType)
    : "web";

  const patientTypeRaw = String(body.patientType ?? "turk").toLowerCase();
  const patientType: PatientType =
    patientTypeRaw === "yabanci" ? "yabanci" : "turk";

  const segmentRaw = String(body.segment ?? "").trim().toUpperCase();
  const segment = /^[A-Z]{2,8}$/.test(segmentRaw) ? segmentRaw : null;

  const centerId = process.env.INTAKE_CENTER_ID
    ? Number(process.env.INTAKE_CENTER_ID)
    : null;

  // Google Ads gclid (reklam tıklaması) — web formu gönderirse yakala
  const gclidRaw = String(body.gclid ?? "").trim();
  const gclid = /^[\w.-]{10,120}$/.test(gclidRaw) ? gclidRaw.slice(0, 120) : null;

  const [row] = await db
    .insert(inquiries)
    .values({
      fullName: fullName.slice(0, 200),
      phone,
      requestNote: note,
      source,
      patientType,
      status: "yeni",
      segment,
      centerId: Number.isFinite(centerId as number) ? centerId : null,
      gclid,
      gclidAt: gclid ? sql`timezone('Europe/Istanbul', now())` : null,
      createdAt: sql`timezone('Europe/Istanbul', now())`,
    })
    .returning({ id: inquiries.id });

  return NextResponse.json(
    { ok: true, id: row.id },
    { status: 201, headers: CORS },
  );
}
