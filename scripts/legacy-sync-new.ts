/**
 * ARTIMLI sync: MSSQL kaynağından yalnızca YENİ kayıtları çeker (insert-only).
 * TRUNCATE YOK — mevcut hastalar/randevular/kullanıcılar/şifreler/özelleştirmeler korunur.
 * Her tabloda Postgres'teki max id'den büyük kaynak kayıtları eklenir (ON CONFLICT DO NOTHING).
 *
 * Kullanım: pnpm tsx scripts/legacy-sync-new.ts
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
function timeStr(d: unknown): string {
  if (!(d instanceof Date) || isNaN(d.getTime())) return "00:00";
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}
function ts(d: unknown): string {
  const ds = dateStr(d);
  return ds ? `${ds} ${timeStr(d)}:00` : "2020-01-01 00:00:00";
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
  const client = await pg.connect();
  try {
    for (let i = 0; i < rows.length; i += 1000) {
      const chunk = rows.slice(i, i + 1000);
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

async function pgMax(table: string): Promise<number> {
  const r = await pg.query(`SELECT COALESCE(MAX(id),0)::int m FROM ${table}`);
  return r.rows[0].m as number;
}
async function pgIdSet(query: string): Promise<Set<number>> {
  const r = await pg.query(query);
  return new Set(r.rows.map((x) => x.id as number));
}
async function resetSeq(table: string) {
  await pg.query(`SELECT setval(pg_get_serial_sequence('${table}','id'), COALESCE((SELECT MAX(id) FROM ${table}),1))`);
}

const APPT_TYPE: Record<number, string> = { 0: "randevu", 1: "randevu", 2: "operasyon", 3: "kontrol", 4: "seans" };
const APPT_STATUS: Record<number, string> = { 0: "bekliyor", 1: "gelmedi", 2: "geldi", 4: "ulasilamadi" };
const PATIENT_TYPE: Record<number, string> = { 1: "turk", 2: "yabanci" };
const CALL_TYPE: Record<number, string> = { 0: "web", 1: "telefon", 2: "whatsapp" };
const IV_STATUS: Record<number, string> = { 1: "acik", 2: "dusunuyor", 3: "kapandi" };
const IQ_STATUS: Record<number, string> = { 1: "yeni", 2: "okundu", 3: "kapandi" };
const SOURCE: Record<number, string> = { 0: "web", 1: "telefon", 2: "whatsapp" };

const PATIENT_COLS = ["id", "full_name", "patient_type", "call_type", "tc_no", "phone", "phone2", "email", "city", "country", "insurance_id", "note", "representative_id", "created_at"];
const APPT_COLS = ["id", "patient_id", "doctor_id", "date", "time", "type", "treatment_id", "insurance_id", "status", "center_id", "representative_id", "created_at"];
const REM_COLS = ["id", "patient_id", "representative_id", "remind_at", "note", "is_done", "created_at"];
const REC_COLS = ["id", "patient_id", "representative_id", "recall_at", "status", "note", "created_at"];
const IV_COLS = ["id", "patient_id", "representative_id", "treatment_id", "status", "close_status", "note", "created_at"];
const IQ_COLS = ["id", "full_name", "phone", "patient_type", "source", "request_note", "status", "center_id", "created_at"];

async function main() {
  console.log("→ ARTIMLI sync başlıyor (insert-only, TRUNCATE yok).");
  const ms = await sql.connect(mssqlConfig);
  console.log("✓ MSSQL bağlandı.");

  // Referans/geçerlilik kümeleri (PG'den)
  const insuranceIds = await pgIdSet("SELECT id FROM insurances");
  const userIds = await pgIdSet("SELECT id FROM users");
  const treatmentIds = await pgIdSet("SELECT id FROM treatments");
  const doctorIds = await pgIdSet("SELECT id FROM doctors");
  const centerIds = await pgIdSet("SELECT id FROM centers");
  const patientIds = await pgIdSet("SELECT id FROM patients");

  const iller = (await ms.request().query("SELECT id, sehir FROM iller")).recordset;
  const ilMap = new Map<number, string>(iller.map((i) => [i.id, i.sehir]));

  /* ---- Yeni hastalar ---- */
  const maxP = await pgMax("patients");
  const newP = (await ms.request().query(`SELECT * FROM hastalar WHERE hastaID > ${maxP} ORDER BY hastaID`)).recordset;
  const pRows = newP.map((h) => ({
    id: h.hastaID,
    full_name: clean(h.adSoyad) ?? "İsimsiz",
    patient_type: PATIENT_TYPE[h.hastaTip as number] ?? "turk",
    call_type: CALL_TYPE[(h.mesajTip as number) ?? 0] ?? "web",
    tc_no: clean(h.tc, 50),
    phone: (clean(h.telefon1) ?? "").slice(0, 50),
    phone2: clean(h.telefon2, 50),
    email: clean(h.email),
    city: ilMap.get(h.ilID as number) ?? null,
    country: clean(h.ulke),
    insurance_id: insuranceIds.has(h.sigortaID as number) ? h.sigortaID : null,
    note: clean(h.hNot),
    representative_id: userIds.has(h.personelID as number) ? h.personelID : null,
    created_at: ts(h.kayitTarihi),
  }));
  await insertBatch("patients", PATIENT_COLS, pRows);
  pRows.forEach((r) => patientIds.add(r.id as number));
  await resetSeq("patients");
  console.log(`  ✓ ${pRows.length} yeni hasta (id > ${maxP})`);

  /* ---- Yeni randevular ---- */
  const maxA = await pgMax("appointments");
  let newAppts = 0, skipA = 0, off = 0;
  while (true) {
    const rs = (await ms.request().query(
      `SELECT * FROM randevular WHERE randevularID > ${maxA} ORDER BY randevularID OFFSET ${off} ROWS FETCH NEXT 20000 ROWS ONLY`,
    )).recordset;
    if (rs.length === 0) break;
    const rows: Record<string, unknown>[] = [];
    for (const a of rs) {
      if (a.geldiGelmedi === 3) { skipA++; continue; }
      if (!patientIds.has(a.hastaID)) { skipA++; continue; }
      rows.push({
        id: a.randevularID,
        patient_id: a.hastaID,
        doctor_id: doctorIds.has(a.doktorID) ? a.doktorID : null,
        date: dateStr(a.randevuTarih) ?? dateStr(a.kayitTarihi) ?? "2020-01-01",
        time: timeStr(a.randevuTarih),
        type: APPT_TYPE[a.rTip] ?? "randevu",
        treatment_id: treatmentIds.has(a.tibbi_birimID) ? a.tibbi_birimID : null,
        insurance_id: null,
        status: APPT_STATUS[a.geldiGelmedi] ?? "bekliyor",
        center_id: centerIds.has(a.merkezID) ? a.merkezID : null,
        representative_id: userIds.has(a.personelID) ? a.personelID : null,
        created_at: ts(a.kayitTarihi),
      });
    }
    await insertBatch("appointments", APPT_COLS, rows);
    newAppts += rows.length;
    off += 20000;
  }
  await resetSeq("appointments");
  console.log(`  ✓ ${newAppts} yeni randevu (id > ${maxA}, ${skipA} atlandı)`);

  /* ---- Yeni hatırlatmalar ---- */
  const maxR = await pgMax("reminders");
  const nh = (await ms.request().query(`SELECT hatirlatmaID, personelID, hastaID, htarih, hnot FROM hatirlatmalar WHERE hatirlatmaID > ${maxR}`)).recordset;
  const hRows = nh.filter((h) => patientIds.has(h.hastaID)).map((h) => ({
    id: h.hatirlatmaID, patient_id: h.hastaID,
    representative_id: userIds.has(h.personelID) ? h.personelID : null,
    remind_at: dateStr(h.htarih) ?? "2020-01-01", note: clean(h.hnot) ?? "-", is_done: false, created_at: ts(h.htarih),
  }));
  await insertBatch("reminders", REM_COLS, hRows);
  await resetSeq("reminders");
  console.log(`  ✓ ${hRows.length} yeni hatırlatma (id > ${maxR})`);

  /* ---- Yeni tekrar ara ---- */
  const maxRec = await pgMax("recalls");
  const nt = (await ms.request().query(`SELECT tekrarAraID, personelID, hastaID, tekrarAratarih, tekrarAraNot FROM tekrarAra WHERE tekrarAraID > ${maxRec}`)).recordset;
  const tRows = nt.filter((t) => patientIds.has(t.hastaID)).map((t) => ({
    id: t.tekrarAraID, patient_id: t.hastaID,
    representative_id: userIds.has(t.personelID) ? t.personelID : null,
    recall_at: dateStr(t.tekrarAratarih) ?? "2020-01-01", status: "bekliyor", note: clean(t.tekrarAraNot), created_at: ts(t.tekrarAratarih),
  }));
  await insertBatch("recalls", REC_COLS, tRows);
  await resetSeq("recalls");
  console.log(`  ✓ ${tRows.length} yeni tekrar ara (id > ${maxRec})`);

  /* ---- Yeni görüşmeler (mesajlar -> interviews) ---- */
  const kd = (await ms.request().query("SELECT iptalDurumID, iptalDurumu FROM kapatDurum")).recordset;
  const kapatMap = new Map<number, string>(kd.map((k) => [k.iptalDurumID, k.iptalDurumu]));
  const maxIv = await pgMax("interviews");
  let newIv = 0, offIv = 0;
  while (true) {
    const rs = (await ms.request().query(
      `SELECT mesajID, hastaID, personelID, tibbiBolumID, durumID, kapatDurumID, hastaNotu, mesajTarihi FROM mesajlar WHERE mesajID > ${maxIv} ORDER BY mesajID OFFSET ${offIv} ROWS FETCH NEXT 20000 ROWS ONLY`,
    )).recordset;
    if (rs.length === 0) break;
    const rows = rs.filter((m) => patientIds.has(m.hastaID)).map((m) => ({
      id: m.mesajID, patient_id: m.hastaID,
      representative_id: userIds.has(m.personelID) ? m.personelID : null,
      treatment_id: treatmentIds.has(m.tibbiBolumID) ? m.tibbiBolumID : null,
      status: IV_STATUS[m.durumID] ?? "acik", close_status: kapatMap.get(m.kapatDurumID) ?? null,
      note: clean(m.hastaNotu), created_at: ts(m.mesajTarihi),
    }));
    await insertBatch("interviews", IV_COLS, rows);
    newIv += rows.length;
    offIv += 20000;
  }
  await resetSeq("interviews");
  console.log(`  ✓ ${newIv} yeni görüşme (id > ${maxIv})`);

  /* ---- Yeni gelen talepler (randevu -> inquiries) ---- */
  const maxIq = await pgMax("inquiries");
  let newIq = 0, offIq = 0;
  while (true) {
    const rs = (await ms.request().query(
      `SELECT sirano, tarih, adSoyad, telefon, mesaj, bilgi, durumID, okunduBilgisi, mesajTip, merkez FROM randevu WHERE sirano > ${maxIq} ORDER BY sirano OFFSET ${offIq} ROWS FETCH NEXT 20000 ROWS ONLY`,
    )).recordset;
    if (rs.length === 0) break;
    const rows = rs.map((r) => ({
      id: r.sirano, full_name: clean(r.adSoyad) ?? "İsimsiz", phone: clean(r.telefon, 32),
      patient_type: "turk", source: SOURCE[r.mesajTip] ?? "web",
      request_note: clean(r.mesaj) ?? clean(r.bilgi),
      status: r.okunduBilgisi ? (IQ_STATUS[r.durumID] ?? "okundu") : (IQ_STATUS[r.durumID] ?? "yeni"),
      center_id: centerIds.has(r.merkez) ? r.merkez : null, created_at: ts(r.tarih),
    }));
    await insertBatch("inquiries", IQ_COLS, rows);
    newIq += rows.length;
    offIq += 20000;
  }
  await resetSeq("inquiries");
  console.log(`  ✓ ${newIq} yeni gelen talep (id > ${maxIq})`);

  await ms.close();
  await pg.end();
  console.log("\n✓✓ Artımlı sync tamamlandı — mevcut veriler/şifreler korundu.");
}

main().catch((e) => { console.error("\nHATA:", e.message, e.stack); process.exit(1); });
