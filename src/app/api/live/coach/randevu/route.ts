import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { patients, appointments } from "@/lib/db/schema";
import { sql } from "drizzle-orm";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Çağrı Koçu kokpiti — randevu oluştur (YAZMA). Hasta yoksa (ad ile) açar, sonra randevu yazar.
// Auth: Bearer <LIVE_COACH_TOKEN>. Kayıtlar note="Çağrı Koçu kokpiti" ile işaretlenir.
function authed(req: Request): boolean {
  const token =
    req.headers.get("x-coach-token") ||
    (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  return !!process.env.LIVE_COACH_TOKEN && token === process.env.LIVE_COACH_TOKEN;
}

export async function POST(req: Request) {
  if (!authed(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  let b: {
    tel?: string;
    ad?: string;
    tarih?: string;
    saat?: string;
    doktorId?: number;
    repId?: number;
  } = {};
  try {
    b = await req.json();
  } catch {
    return NextResponse.json({ ok: false, hata: "geçersiz istek" }, { status: 400 });
  }
  const tel = String(b.tel ?? "").replace(/\D/g, "");
  const tarih = String(b.tarih ?? "");
  const saat = String(b.saat ?? "");
  if (tel.length < 10 || !/^\d{4}-\d{2}-\d{2}$/.test(tarih) || !/^\d{2}:\d{2}$/.test(saat)) {
    return NextResponse.json({ ok: false, hata: "tel / tarih / saat gerekli" }, { status: 400 });
  }
  const doktorId = Number(b.doktorId) || null;
  const repId = Number(b.repId) || null;

  const last10 = tel.slice(-10);
  const mevcut = await db
    .select({ id: patients.id })
    .from(patients)
    .where(sql`right(regexp_replace(coalesce(${patients.phone}, ''), '[^0-9]', '', 'g'), 10) = ${last10}`)
    .limit(1);
  let patientId = mevcut[0]?.id;
  if (!patientId) {
    const ad = String(b.ad ?? "").trim();
    if (!ad) return NextResponse.json({ ok: false, hata: "yeni hasta için ad gerekli" }, { status: 400 });
    const [np] = await db
      .insert(patients)
      .values({ fullName: ad, phone: tel, representativeId: repId })
      .returning({ id: patients.id });
    patientId = np.id;
  }

  const [a] = await db
    .insert(appointments)
    .values({
      patientId,
      doctorId: doktorId,
      date: tarih,
      time: saat,
      type: "randevu",
      status: "bekliyor",
      representativeId: repId,
      bookedById: repId,
      note: "Çağrı Koçu kokpiti",
    })
    .returning({ id: appointments.id });

  return NextResponse.json({ ok: true, randevuId: a.id, patientId });
}
