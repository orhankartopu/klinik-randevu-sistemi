import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { patients, appointments } from "@/lib/db/schema";
import { sql, eq, desc } from "drizzle-orm";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Çağrı Koçu kokpiti — telefonla hasta sorgusu (SALT-OKUNUR).
// Auth: Bearer <LIVE_COACH_TOKEN>. GET ?tel=05xx...
function authed(req: Request): boolean {
  const token =
    req.headers.get("x-coach-token") ||
    (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  return !!process.env.LIVE_COACH_TOKEN && token === process.env.LIVE_COACH_TOKEN;
}

export async function GET(req: Request) {
  if (!authed(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const tel = (new URL(req.url).searchParams.get("tel") ?? "").replace(/\D/g, "");
  if (tel.length < 10) return NextResponse.json({ bulundu: false, no: tel });
  const last10 = tel.slice(-10);
  const [p] = await db
    .select()
    .from(patients)
    .where(sql`right(regexp_replace(coalesce(${patients.phone}, ''), '[^0-9]', '', 'g'), 10) = ${last10}`)
    .limit(1);
  if (!p) return NextResponse.json({ bulundu: false, no: tel });
  const randevular = await db
    .select({
      date: appointments.date,
      time: appointments.time,
      type: appointments.type,
      status: appointments.status,
    })
    .from(appointments)
    .where(eq(appointments.patientId, p.id))
    .orderBy(desc(appointments.date))
    .limit(8);
  return NextResponse.json({
    bulundu: true,
    no: tel,
    hasta: {
      id: p.id,
      ad: p.fullName,
      tip: p.patientType,
      sehir: p.city,
      not: p.note,
      dikkat: p.attentionNote,
    },
    randevular,
  });
}
