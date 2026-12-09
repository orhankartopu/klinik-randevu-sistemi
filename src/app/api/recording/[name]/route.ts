import { NextResponse } from "next/server";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { callLogs } from "@/lib/db/schema";
import { requireSession } from "@/lib/auth";
import { isPlatformScope } from "@/lib/tenant";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DIR = process.env.RECORDINGS_DIR || "/app/recordings";
function safeName(n: string) {
  return n.replace(/[^a-zA-Z0-9._-]/g, "_");
}

/**
 * Ses kaydını yalnız SAHİBİ tenant'ın giriş yapmış kullanıcısına sunar.
 * recording → call_log → tenant_id, session.tenantId ile eşleşmezse 404 (bilgi sızdırmadan).
 * Superadmin (platform) tüm kayıtlara erişebilir (mevcut davranış korunur).
 */
export async function GET(
  _req: Request,
  ctx: { params: Promise<{ name: string }> },
) {
  const session = await requireSession();
  const { name } = await ctx.params;
  const fn = safeName(decodeURIComponent(name));

  // Bu dosyaya ait call_log'u bul → tenant sahipliği
  const [cl] = await db
    .select({ tenantId: callLogs.tenantId })
    .from(callLogs)
    .where(eq(callLogs.recordingUrl, `/api/recording/${fn}`))
    .limit(1);

  // Kayıt yok VEYA başka tenant'a ait → aynı 404 (cross-tenant bilgi sızdırma yok)
  const allowed = !!cl && (isPlatformScope(session) || cl.tenantId === session.tenantId);
  if (!allowed) {
    return NextResponse.json({ ok: false, error: "kayıt bulunamadı" }, { status: 404 });
  }

  // Depolama: yeni kayıtlar tenant-prefixli (tenant_{id}/), eskiler düz dizinde (geriye uyumlu)
  const candidates = [join(DIR, `tenant_${cl!.tenantId}`, fn), join(DIR, fn)];
  for (const path of candidates) {
    try {
      const buf = await readFile(path);
      const type = /\.mp3$/i.test(fn) ? "audio/mpeg" : "audio/wav";
      return new NextResponse(new Uint8Array(buf), {
        headers: {
          "content-type": type,
          "content-disposition": `inline; filename="${fn}"`,
          "cache-control": "private, max-age=3600",
        },
      });
    } catch {
      // sıradaki konumu dene
    }
  }
  return NextResponse.json({ ok: false, error: "kayıt bulunamadı" }, { status: 404 });
}
