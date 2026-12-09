/**
 * Faz 2: mesajlar -> interviews (görüşmeler, hastaID ile bağlı)
 *        randevu  -> inquiries  (gelen talepler)
 * Hastalar/randevular korunur; sadece interviews + inquiries doldurulur.
 */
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
  connectionTimeout: 30000,
  requestTimeout: 180000,
  pool: { max: 5, min: 0, idleTimeoutMillis: 30000 },
};
const pg = new Pool({ connectionString: process.env.DATABASE_URL });

function dateStr(d: unknown): string | null {
  if (!(d instanceof Date) || isNaN(d.getTime()) || d.getUTCFullYear() < 1902) return null;
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}
function ts(d: unknown): string {
  const ds = dateStr(d);
  if (!ds) return "2020-01-01 00:00:00";
  const dd = d as Date;
  return `${ds} ${String(dd.getUTCHours()).padStart(2, "0")}:${String(dd.getUTCMinutes()).padStart(2, "0")}:00`;
}
function clean(v: unknown, max = 0): string | null {
  if (v == null) return null;
  let s = String(v).trim();
  if (s === "") return null;
  if (max && s.length > max) s = s.slice(0, max);
  return s;
}

async function insertBatch(table: string, cols: string[], rows: Record<string, unknown>[]) {
  if (rows.length === 0) return;
  const chunkSize = 1000;
  const client = await pg.connect();
  try {
    for (let i = 0; i < rows.length; i += chunkSize) {
      const chunk = rows.slice(i, i + chunkSize);
      const params: unknown[] = [];
      const tuples: string[] = [];
      let p = 1;
      for (const r of chunk) {
        tuples.push(`(${cols.map(() => `$${p++}`).join(",")})`);
        for (const c of cols) params.push(r[c] ?? null);
      }
      await client.query(
        `INSERT INTO ${table} (${cols.map((c) => `"${c}"`).join(",")}) VALUES ${tuples.join(",")} ON CONFLICT DO NOTHING`,
        params,
      );
    }
  } finally {
    client.release();
  }
}

const IV_STATUS: Record<number, string> = { 1: "acik", 2: "dusunuyor", 3: "kapandi" };
const IQ_STATUS: Record<number, string> = { 1: "yeni", 2: "okundu", 3: "kapandi" };
const SOURCE: Record<number, string> = { 0: "web", 1: "telefon", 2: "whatsapp" };
const PAGE = 20000;

async function loadIntSet(query: string): Promise<Set<number>> {
  const r = await pg.query(query);
  return new Set(r.rows.map((x) => x.id));
}

async function main() {
  console.log("→ Faz 2 aktarımı başlıyor.");
  const ms = await sql.connect(mssqlConfig);

  console.log("→ Postgres referans kümeleri yükleniyor...");
  const patientIds = await loadIntSet("SELECT id FROM patients");
  const userIds = await loadIntSet("SELECT id FROM users");
  const treatmentIds = await loadIntSet("SELECT id FROM treatments");
  const centerIds = await loadIntSet("SELECT id FROM centers");
  console.log(`  ${patientIds.size} hasta, ${userIds.size} kullanıcı, ${treatmentIds.size} tedavi`);

  // kapatDurum haritası
  const kd = (await ms.request().query("SELECT iptalDurumID, iptalDurumu FROM kapatDurum")).recordset;
  const kapatMap = new Map<number, string>(kd.map((k) => [k.iptalDurumID, k.iptalDurumu]));

  await pg.query("TRUNCATE interviews, inquiries RESTART IDENTITY");

  /* ---- mesajlar -> interviews ---- */
  console.log("→ Görüşmeler (mesajlar -> interviews)...");
  const totalM = (await ms.request().query("SELECT COUNT(*) n FROM mesajlar")).recordset[0].n;
  const IV_COLS = ["id", "patient_id", "representative_id", "treatment_id", "status", "close_status", "note", "created_at"];
  let importedIv = 0, skippedIv = 0, off = 0;
  while (true) {
    const rs = (await ms.request().query(
      `SELECT mesajID, hastaID, personelID, tibbiBolumID, durumID, kapatDurumID, hastaNotu, mesajTarihi
       FROM mesajlar ORDER BY mesajID OFFSET ${off} ROWS FETCH NEXT ${PAGE} ROWS ONLY`,
    )).recordset;
    if (rs.length === 0) break;
    const rows: Record<string, unknown>[] = [];
    for (const m of rs) {
      if (!patientIds.has(m.hastaID)) { skippedIv++; continue; }
      rows.push({
        id: m.mesajID,
        patient_id: m.hastaID,
        representative_id: userIds.has(m.personelID) ? m.personelID : null,
        treatment_id: treatmentIds.has(m.tibbiBolumID) ? m.tibbiBolumID : null,
        status: IV_STATUS[m.durumID] ?? "acik",
        close_status: kapatMap.get(m.kapatDurumID) ?? null,
        note: clean(m.hastaNotu),
        created_at: ts(m.mesajTarihi),
      });
    }
    await insertBatch("interviews", IV_COLS, rows);
    importedIv += rows.length;
    off += PAGE;
    process.stdout.write(`\r  ${importedIv}/${totalM}`);
  }
  process.stdout.write("\n");
  await pg.query("SELECT setval(pg_get_serial_sequence('interviews','id'), COALESCE((SELECT MAX(id) FROM interviews),1))");
  console.log(`  ✓ ${importedIv} görüşme (${skippedIv} atlandı - hasta yok)`);

  /* ---- randevu -> inquiries ---- */
  console.log("→ Gelen talepler (randevu -> inquiries)...");
  const totalR = (await ms.request().query("SELECT COUNT(*) n FROM randevu")).recordset[0].n;
  const IQ_COLS = ["id", "full_name", "phone", "patient_type", "source", "request_note", "status", "center_id", "created_at"];
  let importedIq = 0, off2 = 0;
  while (true) {
    const rs = (await ms.request().query(
      `SELECT sirano, tarih, adSoyad, telefon, mesaj, bilgi, durumID, okunduBilgisi, mesajTip, merkez
       FROM randevu ORDER BY sirano OFFSET ${off2} ROWS FETCH NEXT ${PAGE} ROWS ONLY`,
    )).recordset;
    if (rs.length === 0) break;
    const rows = rs.map((r) => ({
      id: r.sirano,
      full_name: clean(r.adSoyad) ?? "İsimsiz",
      phone: clean(r.telefon, 32),
      patient_type: "turk",
      source: SOURCE[r.mesajTip] ?? "web",
      request_note: clean(r.mesaj) ?? clean(r.bilgi),
      status: r.okunduBilgisi ? (IQ_STATUS[r.durumID] ?? "okundu") : (IQ_STATUS[r.durumID] ?? "yeni"),
      center_id: centerIds.has(r.merkez) ? r.merkez : null,
      created_at: ts(r.tarih),
    }));
    await insertBatch("inquiries", IQ_COLS, rows);
    importedIq += rows.length;
    off2 += PAGE;
    process.stdout.write(`\r  ${importedIq}/${totalR}`);
  }
  process.stdout.write("\n");
  await pg.query("SELECT setval(pg_get_serial_sequence('inquiries','id'), COALESCE((SELECT MAX(id) FROM inquiries),1))");
  console.log(`  ✓ ${importedIq} gelen talep`);

  await ms.close();
  await pg.end();
  console.log("\n✓✓ Faz 2 tamamlandı.");
}

main().catch((e) => { console.error("\nHATA:", e.message, e.stack); process.exit(1); });
