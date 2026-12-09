import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { verifyPassword } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Çağrı Koçu kokpiti — temsilci girişi (e-posta + şifre doğrular, OTURUM AÇMAZ).
// Auth: Bearer <LIVE_COACH_TOKEN> (makine) + kullanıcının e-posta/şifresi (kimlik).
// Dönen: { ok, repId, ad, rol } — kokpit bu repId'yi sonraki API çağrılarında kullanır.
function authed(req: Request): boolean {
  const token =
    req.headers.get("x-coach-token") ||
    (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  return !!process.env.LIVE_COACH_TOKEN && token === process.env.LIVE_COACH_TOKEN;
}

export async function POST(req: Request) {
  if (!authed(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  let body: { email?: string; sifre?: string } = {};
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, hata: "geçersiz istek" }, { status: 400 });
  }
  const email = String(body.email ?? "").toLowerCase().trim();
  const sifre = String(body.sifre ?? "");
  if (!email || !sifre) return NextResponse.json({ ok: false, hata: "e-posta ve şifre gerekli" }, { status: 400 });
  const [u] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  if (!u || !u.isActive) return NextResponse.json({ ok: false, hata: "kullanıcı bulunamadı" });
  const dogru = await verifyPassword(sifre, u.passwordHash);
  if (!dogru) return NextResponse.json({ ok: false, hata: "şifre hatalı" });
  return NextResponse.json({ ok: true, repId: u.id, ad: u.name, rol: u.role });
}
