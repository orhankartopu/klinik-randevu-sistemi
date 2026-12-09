import { NextResponse } from "next/server";
import { and, isNotNull, ne, notLike, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { callLogs } from "@/lib/db/schema";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Köprünün geçmiş ses yüklemesi için: henüz buluta yüklenmemiş (recordingUrl
 * hâlâ dosya adı olan), bir hastaya eşleşmiş çağrıların kayıt adlarını döndürür.
 *   POST /api/astera/pending-recordings?days=90&limit=200
 *   Header: x-clinic-token
 */
export async function POST(req: Request) {
  const token = process.env.ASTERA_TOKEN;
  if (!token) return NextResponse.json({ ok: false, error: "ASTERA_TOKEN yok" }, { status: 500 });
  if (req.headers.get("x-clinic-token") !== token) {
    return NextResponse.json({ ok: false, error: "Yetkisiz" }, { status: 401 });
  }
  const url = new URL(req.url);
  const days = Math.min(3650, Math.max(1, Number(url.searchParams.get("days") ?? 90)));
  const limit = Math.min(500, Math.max(1, Number(url.searchParams.get("limit") ?? 200)));
  // Sayfalama imleci: bu tarihten ESKİ kayıtlar (köprü, yükleyemediklerine takılmadan geçer).
  const before = url.searchParams.get("before"); // 'YYYY-MM-DDTHH:MM:SS'
  const sinceStr = new Date(Date.now() - days * 86400000)
    .toISOString()
    .slice(0, 19);

  // Tekil kayıt adı + o kaydın en yeni tarihi (imleç için). En yeniden eskiye.
  const rows = await db
    .select({
      name: callLogs.recordingUrl,
      ts: sql<string>`to_char(max(${callLogs.startedAt}), 'YYYY-MM-DD"T"HH24:MI:SS')`,
    })
    .from(callLogs)
    .where(
      and(
        isNotNull(callLogs.patientId),
        isNotNull(callLogs.recordingUrl),
        ne(callLogs.recordingUrl, ""),
        notLike(callLogs.recordingUrl, "/api/%"),
        sql`${callLogs.startedAt} >= ${sinceStr}::timestamp`,
        before ? sql`${callLogs.startedAt} < ${before}::timestamp` : undefined,
      ),
    )
    .groupBy(callLogs.recordingUrl)
    .orderBy(sql`max(${callLogs.startedAt}) desc`)
    .limit(limit);

  const names = rows.map((r) => r.name).filter((n): n is string => !!n);
  const next = rows.length ? rows[rows.length - 1].ts : null; // sonraki sayfa imleci
  return NextResponse.json({ ok: true, names, count: names.length, next });
}
