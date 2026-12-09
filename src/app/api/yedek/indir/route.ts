import { spawn } from "node:child_process";
import { Readable } from "node:stream";
import { createGzip } from "node:zlib";
import { getSession } from "@/lib/auth";
import { logActivity } from "@/lib/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Anlık veritabanı yedeği indir (süperadmin). pg_dump ile taze dump üretir,
 * gzip'ler ve tarayıcıya .sql.gz olarak akıtır. Şifre argv'ye değil PG* env'e verilir.
 */
export async function GET() {
  const session = await getSession();
  if (!session || session.role !== "superadmin") {
    return new Response("Yetkisiz", { status: 403 });
  }

  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) return new Response("DATABASE_URL tanımsız", { status: 500 });

  let u: URL;
  try {
    u = new URL(dbUrl);
  } catch {
    return new Response("DATABASE_URL geçersiz", { status: 500 });
  }

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PGHOST: u.hostname,
    PGPORT: u.port || "5432",
    PGUSER: decodeURIComponent(u.username),
    PGPASSWORD: decodeURIComponent(u.password),
    PGDATABASE: u.pathname.replace(/^\//, ""),
  };

  const dump = spawn("pg_dump", ["--no-owner", "--no-privileges", "--clean", "--if-exists"], { env });
  const gzip = createGzip();

  // pg_dump hatalarını yakala (stderr) ve akışı düzgün sonlandır
  let stderr = "";
  dump.stderr.on("data", (d) => { stderr += String(d).slice(0, 2000); });
  dump.on("error", (e) => gzip.destroy(e));
  dump.on("close", (code) => {
    if (code !== 0) gzip.destroy(new Error(stderr || `pg_dump çıkış kodu ${code}`));
  });
  dump.stdout.pipe(gzip);

  // Dosya adı: acrandevu-YYYYMMDD-HHMM.sql.gz (TR saati)
  const now = new Date();
  const tr = new Date(now.toLocaleString("en-US", { timeZone: "Europe/Istanbul" }));
  const p2 = (n: number) => String(n).padStart(2, "0");
  const fname = `acrandevu-${tr.getFullYear()}${p2(tr.getMonth() + 1)}${p2(tr.getDate())}-${p2(tr.getHours())}${p2(tr.getMinutes())}.sql.gz`;

  await logActivity(session, null, "db_yedek_indir", `Manuel DB yedeği indirildi: ${fname}`);

  return new Response(Readable.toWeb(gzip) as ReadableStream, {
    headers: {
      "content-type": "application/gzip",
      "content-disposition": `attachment; filename="${fname}"`,
      "cache-control": "no-store",
    },
  });
}
