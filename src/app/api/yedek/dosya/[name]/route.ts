import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { getSession } from "@/lib/auth";
import { backupDir } from "@/lib/data/backups";
import { logActivity } from "@/lib/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SAFE = /^[A-Za-z0-9._-]+\.sql\.gz$/;

/** Mount edilmiş dizindeki belirli bir otomatik yedeği indir (süperadmin). */
export async function GET(_req: Request, { params }: { params: Promise<{ name: string }> }) {
  const session = await getSession();
  if (!session || session.role !== "superadmin") {
    return new Response("Yetkisiz", { status: 403 });
  }

  const { name } = await params;
  const base = path.basename(name); // segment ayrıştırma güvenliği
  if (!SAFE.test(base)) return new Response("Geçersiz dosya adı", { status: 400 });

  const dir = path.resolve(backupDir());
  const full = path.join(dir, base);
  if (full !== path.join(dir, base) || !full.startsWith(dir + path.sep)) {
    return new Response("Geçersiz yol", { status: 400 });
  }

  let s;
  try {
    s = await stat(full);
  } catch {
    return new Response("Dosya bulunamadı", { status: 404 });
  }
  if (!s.isFile()) return new Response("Dosya bulunamadı", { status: 404 });

  await logActivity(session, null, "db_yedek_indir", `Otomatik yedek indirildi: ${base}`);

  return new Response(Readable.toWeb(createReadStream(full)) as ReadableStream, {
    headers: {
      "content-type": "application/gzip",
      "content-disposition": `attachment; filename="${base}"`,
      "content-length": String(s.size),
      "cache-control": "no-store",
    },
  });
}
