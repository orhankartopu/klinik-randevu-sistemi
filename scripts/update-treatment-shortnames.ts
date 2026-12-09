/** Tedavi adlarını eski sistemdeki kısa adlarla (tibbi_birimler.kisaAd) günceller. */
import { config as dotenv } from "dotenv";
dotenv({ path: ".env" });
import sql from "mssql";
import { Pool } from "pg";

const mssqlConfig: sql.config = {
  server: process.env.LEGACY_DB_SERVER!,
  database: process.env.LEGACY_DB_NAME!,
  user: process.env.LEGACY_DB_USER!,
  password: process.env.LEGACY_DB_PASS!,
  port: 1433,
  options: { encrypt: false, trustServerCertificate: true, enableArithAbort: true },
  requestTimeout: 120000,
};
const pg = new Pool({ connectionString: process.env.DATABASE_URL });

(async () => {
  const ms = await sql.connect(mssqlConfig);
  const rows = (await ms.request().query("SELECT sirano, kisaAd, isim_tr FROM tibbi_birimler")).recordset;
  let n = 0;
  for (const r of rows) {
    const short = (r.kisaAd || "").trim() || (r.isim_tr || "").trim();
    if (!short) continue;
    const res = await pg.query("UPDATE treatments SET name=$1 WHERE id=$2", [short, r.sirano]);
    n += res.rowCount ?? 0;
  }
  console.log(`✓ ${n} tedavi adı kısa ada güncellendi.`);
  await ms.close();
  await pg.end();
})().catch((e) => { console.error("HATA:", e.message); process.exit(1); });
