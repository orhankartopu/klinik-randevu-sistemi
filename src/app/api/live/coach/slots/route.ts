import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { appointments, doctors } from "@/lib/db/schema";
import { and, eq, ne } from "drizzle-orm";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Çağrı Koçu kokpiti — bir tarih (+opsiyonel doktorId) için boş muayene saatleri (SALT-OKUNUR).
// Grid: 09:00–18:00, her saat :00 / :15 / :30. İptal edilen randevular slotu DOLDURMAZ.
// ADDITIVE (18.11.2026): yanıta "doluDetay" (her dolu slotun hangi doktorda olduğu) + "doktorlar"
// (aktif doktor listesi) eklendi. Eski "bos"/"dolu" alanları AYNEN korunur (geriye-uyum).
const GRID: string[] = (() => {
  const out: string[] = [];
  for (let h = 9; h <= 17; h++) for (const m of ["00", "15", "30"]) out.push(`${String(h).padStart(2, "0")}:${m}`);
  out.push("18:00");
  return out;
})();

function authed(req: Request): boolean {
  const token =
    req.headers.get("x-coach-token") ||
    (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  return !!process.env.LIVE_COACH_TOKEN && token === process.env.LIVE_COACH_TOKEN;
}

export async function GET(req: Request) {
  if (!authed(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const u = new URL(req.url);
  const tarih = u.searchParams.get("tarih") ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tarih)) {
    return NextResponse.json({ error: "tarih YYYY-AA-GG olmalı" }, { status: 400 });
  }
  const doktorId = Number(u.searchParams.get("doktor")) || null;
  const conds = [eq(appointments.date, tarih), ne(appointments.status, "iptal")];
  if (doktorId) conds.push(eq(appointments.doctorId, doktorId));

  // Randevular (saat + doktor) + aktif doktor listesi (ad çözümü için)
  const rows = await db
    .select({ time: appointments.time, doctorId: appointments.doctorId })
    .from(appointments)
    .where(and(...conds));
  const docRows = await db
    .select({ id: doctors.id, ad: doctors.name, aktif: doctors.isActive })
    .from(doctors);
  const docAd: Record<number, string> = {};
  for (const d of docRows) docAd[d.id] = d.ad;

  // doluDetay: her randevu için { saat, doktorId, doktor(ad) }
  const doluDetay = rows.map((r) => ({
    saat: (r.time ?? "").slice(0, 5),
    doktorId: r.doctorId ?? null,
    doktor: r.doctorId != null ? (docAd[r.doctorId] ?? "—") : "",
  }));
  const dolu = [...new Set(doluDetay.map((d) => d.saat))];
  const bos = GRID.filter((s) => !dolu.includes(s));
  const doktorlar = docRows.filter((d) => d.aktif).map((d) => ({ id: d.id, ad: d.ad }));

  return NextResponse.json({ tarih, doktor: doktorId, bos, dolu, doluDetay, doktorlar });
}
