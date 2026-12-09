import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { videoSessions } from "@/lib/db/schema";
import { findVideoSessionByToken } from "@/lib/data/video";
import { mintJitsiJwt, JITSI_DOMAIN } from "@/lib/video/jitsi";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/* Basit bellek-içi hız sınırı (tek Node süreci varsayımıyla — bkz. hub.ts).
   Oturumsuz uç nokta olduğu için token tahmini/presence spam'ini yavaşlatır. */
const RL_WINDOW_MS = 60_000;
const RL_MAX = 15; // IP başına dakikada 15 istek
const hits = new Map<string, { n: number; reset: number }>();
function rateLimited(ip: string): boolean {
  const now = Date.now();
  const cur = hits.get(ip);
  if (!cur || now > cur.reset) {
    hits.set(ip, { n: 1, reset: now + RL_WINDOW_MS });
    if (hits.size > 5000) for (const [k, v] of hits) if (now > v.reset) hits.delete(k);
    return false;
  }
  cur.n += 1;
  return cur.n > RL_MAX;
}
function clientIp(req: Request): string {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  return req.headers.get("x-real-ip") ?? "unknown";
}

/**
 * Hasta katılımı — OTURUMSUZ. Ham token gövdede gelir.
 * Doğrular → status='hasta_bekliyor' (bekleme odası sinyali doktora SSE ile gider)
 * → hastaya ait (moderator OLMAYAN) Jitsi JWT'si üretip döner.
 */
export async function POST(req: Request) {
  if (rateLimited(clientIp(req))) {
    return NextResponse.json({ error: "Çok fazla deneme. Lütfen biraz bekleyin." }, { status: 429 });
  }

  let token = "";
  try {
    const body = await req.json();
    token = typeof body?.token === "string" ? body.token : "";
  } catch {
    return NextResponse.json({ error: "Geçersiz istek." }, { status: 400 });
  }

  const vs = await findVideoSessionByToken(token);
  if (!vs) return NextResponse.json({ error: "Bağlantı geçersiz." }, { status: 404 });

  if (vs.status === "iptal") return NextResponse.json({ error: "Bu görüşme iptal edildi." }, { status: 410 });
  if (vs.status === "bitti" || vs.status === "kacirildi") {
    return NextResponse.json({ error: "Bu görüşme sona erdi." }, { status: 410 });
  }
  if (new Date(vs.tokenExpiresAt).getTime() < Date.now()) {
    return NextResponse.json({ error: "Bağlantının süresi doldu." }, { status: 410 });
  }

  // Bekleme odasına al (yalnızca ileri yönde: aktif ise dokunma).
  const patch: Record<string, unknown> = {};
  if (vs.status === "planlandi") patch.status = "hasta_bekliyor";
  patch.joinedPatientAt = new Date();
  await db.update(videoSessions).set(patch).where(eq(videoSessions.id, vs.id));

  const jwt = await mintJitsiJwt({
    room: vs.roomName,
    name: vs.patientName ?? "Hasta",
    isModerator: false,
    userId: `p${vs.patientId}`,
    ttlSeconds: 60 * 60 * 2,
  });

  return NextResponse.json({
    domain: JITSI_DOMAIN,
    room: vs.roomName,
    jwt,
    displayName: vs.patientName ?? "Hasta",
    doctorName: vs.doctorName ?? null,
  });
}
