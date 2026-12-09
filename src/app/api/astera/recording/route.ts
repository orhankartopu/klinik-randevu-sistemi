import { NextResponse } from "next/server";
import { writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { sql, and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { callLogs } from "@/lib/db/schema";
import { resolveAsteraTenant } from "@/lib/astera";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DIR = process.env.RECORDINGS_DIR || "/app/recordings";
function safeName(n: string) {
  return n.replace(/[^a-zA-Z0-9._-]/g, "_");
}

/**
 * Köprü, ofisteki ses kaydını (.wav) buraya yükler.
 * multipart: file=<blob>, name=<DosyaAdi>. Tenant, webhook secret'ından (yoksa global
 * token → varsayılan tenant) çözülür. Dosya tenant-prefixli dizine yazılır ve ilgili
 * call_logs kaydının recordingUrl'ü — YALNIZ aynı tenant içinde — güncellenir.
 */
export async function POST(req: Request) {
  const tenantId = await resolveAsteraTenant(req);
  if (!tenantId) return NextResponse.json({ ok: false, error: "Yetkisiz" }, { status: 401 });

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ ok: false, error: "form yok" }, { status: 400 });
  }
  const file = form.get("file");
  const name = String(form.get("name") ?? "").trim();
  if (!(file instanceof Blob) || !name) {
    return NextResponse.json({ ok: false, error: "file/name eksik" }, { status: 400 });
  }

  const fn = safeName(name);
  // Yeni kayıtlar tenant-prefixli dizine (izolasyon); serve iki konumu da dener.
  const tenantDir = join(DIR, `tenant_${tenantId}`);
  await mkdir(tenantDir, { recursive: true });
  const buf = Buffer.from(await file.arrayBuffer());
  await writeFile(join(tenantDir, fn), buf);

  const url = `/api/recording/${encodeURIComponent(fn)}`;
  // DosyaAdi ile eşleşen call_logs kayıtlarının linkini güncelle — YALNIZ bu tenant içinde
  await db
    .update(callLogs)
    .set({ recordingUrl: url })
    .where(
      and(
        sql`${callLogs.recordingUrl} = ${name} OR ${callLogs.recordingUrl} = ${fn}`,
        eq(callLogs.tenantId, tenantId),
      ),
    );

  return NextResponse.json({ ok: true, url });
}
