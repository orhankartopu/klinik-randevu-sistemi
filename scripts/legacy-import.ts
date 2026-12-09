/**
 * Eski AC randevu (MSSQL) -> yeni ac-randevu (Postgres) veri aktarımı.
 * Kaynak SALT-OKUNUR. Hedef tablolar temizlenip yeniden doldurulur.
 *
 * Kullanım:
 *   pnpm tsx scripts/legacy-import.ts            (tam aktarım)
 *   IMPORT_MAX=3000 pnpm tsx scripts/legacy-import.ts   (test: son 3000 hasta)
 */
import { config as dotenv } from "dotenv";
dotenv({ path: ".env" });
import sql from "mssql";
import { Pool } from "pg";
import bcrypt from "bcryptjs";

const IMPORT_MAX = Number(process.env.IMPORT_MAX ?? 0); // 0 = hepsi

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

/* ------------------------- yardımcılar ------------------------- */

// MSSQL smalldatetime UTC olarak okunur; wall-clock'u korumak için UTC getter kullan.
function dateStr(d: unknown): string | null {
  if (!(d instanceof Date) || isNaN(d.getTime())) return null;
  if (d.getUTCFullYear() < 1902) return null;
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}
function timeStr(d: unknown): string {
  if (!(d instanceof Date) || isNaN(d.getTime())) return "00:00";
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}
function ts(d: unknown): string {
  const ds = dateStr(d);
  if (!ds) return "2020-01-01 00:00:00";
  return `${ds} ${timeStr(d)}:00`;
}
function clean(v: unknown): string | null {
  if (v == null) return null;
  const s = String(v).trim();
  return s === "" ? null : s;
}

async function insertBatch(
  table: string,
  cols: string[],
  rows: Record<string, unknown>[],
) {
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

async function resetSeq(table: string) {
  await pg.query(
    `SELECT setval(pg_get_serial_sequence('${table}','id'), COALESCE((SELECT MAX(id) FROM ${table}), 1))`,
  );
}

/**
 * Re-import sonrası panel özelleştirmelerini geri yükler
 * (TRUNCATE bunları sıfırladığı için). ID'ler legacy sirano ile sabittir.
 */
async function restoreCustomizations(defHash: string) {
  // Randevu Ekle'de görünecek aktif doktorlar (Doktor C / Doktor B / Yasir)
  await pg.query(`UPDATE doctors SET is_active = (id IN (16,32,33))`);
  // Randevu Ekle'de görünecek aktif tedaviler (135 = Cilt Plisi Eksizyonu dahil)
  await pg.query(
    `UPDATE treatments SET is_active = (id IN (17,18,19,22,23,44,85,86,87,116,134,135))`,
  );
  // Tedavi kuralı: Hidradenitis 20 dk boşluk
  await pg.query(
    `UPDATE treatments SET buffer_minutes = 20, rule_note = 'Geldiğinde 20 dk boşluk bırak' WHERE id = 134`,
  );
  // Vezne kullanıcısı (geldi/gelmedi işaretleme yetkisi)
  await pg.query(
    `INSERT INTO users (name, email, password_hash, role, center_id, is_active)
     VALUES ('Vezne', 'vezne@ornek.local', $1, 'vezne', NULL, true)
     ON CONFLICT (email) DO UPDATE SET role = 'vezne', is_active = true`,
    [defHash],
  );
  // Hemşire kullanıcısı (salt-okunur: tüm hastaları görür, ses kaydı dinler)
  await pg.query(
    `INSERT INTO users (name, email, password_hash, role, center_id, is_active)
     VALUES ('Hemşire', 'hemsire@ornek.local', $1, 'hemsire', NULL, true)
     ON CONFLICT (email) DO UPDATE SET role = 'hemsire', is_active = true`,
    [defHash],
  );
  // Tanı düzenlemeleri: Siğil Tedavisi -> Makat Siğili; Cilt Plisi Eksizyonu ekle
  await pg.query(`UPDATE treatments SET name = 'Makat Siğili' WHERE id = 23`);
  await pg.query(
    `INSERT INTO treatments (name, is_active)
     SELECT 'Cilt Plisi Eksizyonu', true
     WHERE NOT EXISTS (SELECT 1 FROM treatments WHERE name = 'Cilt Plisi Eksizyonu')`,
  );
  await pg.query(`UPDATE treatments SET is_active = true WHERE name = 'Cilt Plisi Eksizyonu'`);
  // Kombinasyon süre kuralları (Yasir=16, Doktor B=33; Hidradenit=134, Hemoroid=19, Genital Siğil=86)
  await pg.query(`DELETE FROM treatment_combos`);
  await pg.query(
    `INSERT INTO treatment_combos (doctor_id, treatment_id, appointment_type, duration_minutes, note) VALUES
       (16, 134, 'randevu', 20, 'Yasir hoca hidradenit muayenesi'),
       (16, 19, NULL, 10, 'Yasir hoca hemoroid tedavisi'),
       (33, NULL, 'randevu', 25, 'Doktor B muayene'),
       (33, 86, 'operasyon', 25, 'Doktor B genital siğil operasyonu')`,
  );
  // Takvim izni (yinelenmesin diye varsa ekleme)
  await pg.query(
    `INSERT INTO calendar_blocks (doctor_id, start_date, end_date, reason, center_id, created_by)
     SELECT NULL, '2026-08-10', '2026-08-17', 'Yıllık izin', NULL, 900001
     WHERE NOT EXISTS (
       SELECT 1 FROM calendar_blocks WHERE reason = 'Yıllık izin' AND start_date = '2026-08-10'
     )`,
  );
}

/* ------------------------- ana akış ------------------------- */

// rTip: 1=Randevu, 2=Operasyon, 3=Kontrol, 4=Seans (25.07 ekranıyla kalibre edildi)
const APPT_TYPE: Record<number, string> = { 0: "randevu", 1: "randevu", 2: "operasyon", 3: "kontrol", 4: "seans" };
// geldiGelmedi: 0=bekliyor, 1=gelmedi, 2=geldi, 4=ulaşılamadı. 3 = pasif/silinmiş (import edilmez, aşağıda atlanır).
const APPT_STATUS: Record<number, string> = { 0: "bekliyor", 1: "gelmedi", 2: "geldi", 4: "ulasilamadi" };
const PATIENT_TYPE: Record<number, string> = { 1: "turk", 2: "yabanci" };
const CALL_TYPE: Record<number, string> = { 0: "web", 1: "telefon", 2: "whatsapp" };

async function main() {
  console.log(`→ Aktarım başlıyor. ${IMPORT_MAX ? `TEST modu: son ${IMPORT_MAX} hasta` : "TAM aktarım"}`);
  const ms = await sql.connect(mssqlConfig);
  console.log("✓ MSSQL bağlandı.");

  // Hedefi temizle
  console.log("→ Hedef tablolar temizleniyor...");
  await pg.query(`TRUNCATE
    reminders, recalls, interviews, appointments, inquiries, cancellation_days,
    team_messages, patients, doctors, treatments, branches, insurances, users, centers
    RESTART IDENTITY CASCADE`);

  const defHash = await bcrypt.hash(process.env.IMPORT_DEFAULT_PASSWORD ?? "change-me", 10);

  /* ---- Referans tablolar ---- */
  console.log("→ Referans tablolar...");

  const merkezler = (await ms.request().query("SELECT sirano, merkezAdi FROM merkezler")).recordset;
  await insertBatch("centers", ["id", "name"], merkezler.map((m) => ({ id: m.sirano, name: m.merkezAdi || `Merkez ${m.sirano}` })));
  const centerIds = new Set(merkezler.map((m) => m.sirano));

  const sigorta = (await ms.request().query("SELECT sigortaID, firmaAdi FROM sigortaFirmalari")).recordset;
  await insertBatch("insurances", ["id", "name"], sigorta.map((s) => ({ id: s.sigortaID, name: s.firmaAdi || `Sigorta ${s.sigortaID}` })));
  const insuranceIds = new Set(sigorta.map((s) => s.sigortaID));

  const birimler = (await ms.request().query("SELECT sirano, kisaAd, isim_tr FROM tibbi_birimler")).recordset;
  await insertBatch("treatments", ["id", "name"], birimler.map((b) => ({ id: b.sirano, name: b.isim_tr || b.kisaAd || `Tedavi ${b.sirano}` })));
  const treatmentIds = new Set(birimler.map((b) => b.sirano));

  const hekim = (await ms.request().query("SELECT sirano, unvan_tr, adSoyad, hkm_Status FROM hekimler")).recordset;
  await insertBatch("doctors", ["id", "name", "is_active"], hekim.map((h) => ({
    id: h.sirano,
    name: `${h.unvan_tr ? h.unvan_tr + " " : ""}${h.adSoyad || "Doktor"}`.trim(),
    is_active: true,
  })));
  const doctorIds = new Set(hekim.map((h) => h.sirano));

  const kul = (await ms.request().query("SELECT sirano, isim, eposta, derece FROM randevu_kullanicilar")).recordset;
  const seenEmails = new Set<string>();
  const userRows = kul.map((u) => {
    let email = (u.eposta || "").trim().toLowerCase();
    if (!email || seenEmails.has(email)) email = `kullanici${u.sirano}@ornek.local`;
    seenEmails.add(email);
    return {
      id: u.sirano,
      name: u.isim || `Kullanıcı ${u.sirano}`,
      email,
      password_hash: defHash,
      role: u.derece === 4 ? "admin" : "temsilci",
      is_active: true,
    };
  });
  await insertBatch("users", ["id", "name", "email", "password_hash", "role", "is_active"], userRows);
  const userIds = new Set(kul.map((u) => u.sirano));

  // Yedek admin (eski giriş korunsun)
  seenEmails.add("admin@ornek.local");
  await insertBatch("users", ["id", "name", "email", "password_hash", "role", "is_active"], [
    { id: 900001, name: "Yönetici", email: "admin@ornek.local", password_hash: defHash, role: "admin", is_active: true },
  ]);

  // il haritası
  const iller = (await ms.request().query("SELECT id, sehir FROM iller")).recordset;
  const ilMap = new Map<number, string>(iller.map((i) => [i.id, i.sehir]));

  console.log(`  ✓ ${merkezler.length} merkez, ${sigorta.length} sigorta, ${birimler.length} tedavi, ${hekim.length} doktor, ${userRows.length} kullanıcı`);

  /* ---- Hastalar ---- */
  console.log("→ Hastalar aktarılıyor...");
  const patientIds = new Set<number>();
  let minPatientId = 0;
  const PAGE = 20000;

  const totalP = (await ms.request().query(`SELECT COUNT(*) n FROM hastalar`)).recordset[0].n;
  const patientQuery = IMPORT_MAX
    ? `SELECT TOP ${IMPORT_MAX} * FROM hastalar ORDER BY hastaID DESC`
    : null;

  let importedP = 0;
  if (IMPORT_MAX) {
    const rs = (await ms.request().query(patientQuery!)).recordset;
    const rows = rs.map(mapPatient(ilMap, insuranceIds, userIds));
    rows.forEach((r) => { patientIds.add(r.id as number); });
    minPatientId = Math.min(...rs.map((r) => r.hastaID));
    await insertBatch("patients", PATIENT_COLS, rows);
    importedP = rows.length;
  } else {
    let off = 0;
    while (off < totalP) {
      const rs = (await ms.request().query(
        `SELECT * FROM hastalar ORDER BY hastaID OFFSET ${off} ROWS FETCH NEXT ${PAGE} ROWS ONLY`,
      )).recordset;
      if (rs.length === 0) break;
      const rows = rs.map(mapPatient(ilMap, insuranceIds, userIds));
      rows.forEach((r) => patientIds.add(r.id as number));
      await insertBatch("patients", PATIENT_COLS, rows);
      importedP += rows.length;
      off += PAGE;
      process.stdout.write(`\r  ${importedP}/${totalP}`);
    }
    process.stdout.write("\n");
  }
  await resetSeq("patients");
  console.log(`  ✓ ${importedP} hasta`);

  /* ---- Randevular ---- */
  console.log("→ Randevular aktarılıyor...");
  const totalA = (await ms.request().query(`SELECT COUNT(*) n FROM randevular`)).recordset[0].n;
  let importedA = 0, skippedA = 0;
  const apptWhere = IMPORT_MAX ? `WHERE hastaID >= ${minPatientId}` : "";
  let off = 0;
  while (true) {
    const rs = (await ms.request().query(
      `SELECT * FROM randevular ${apptWhere} ORDER BY randevularID OFFSET ${off} ROWS FETCH NEXT ${PAGE} ROWS ONLY`,
    )).recordset;
    if (rs.length === 0) break;
    const rows: Record<string, unknown>[] = [];
    for (const a of rs) {
      if (!patientIds.has(a.hastaID)) { skippedA++; continue; }
      if (a.geldiGelmedi === 3) { skippedA++; continue; } // pasif/silinmiş kayıt, listeden gizli
      const d = dateStr(a.randevuTarih) ?? dateStr(a.kayitTarihi) ?? "2020-01-01";
      rows.push({
        id: a.randevularID,
        patient_id: a.hastaID,
        doctor_id: doctorIds.has(a.doktorID) ? a.doktorID : null,
        date: d,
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
    importedA += rows.length;
    off += PAGE;
    process.stdout.write(`\r  ${importedA}${IMPORT_MAX ? "" : "/" + totalA}`);
  }
  process.stdout.write("\n");
  await resetSeq("appointments");
  console.log(`  ✓ ${importedA} randevu (${skippedA} atlandı - hasta yok)`);

  /* ---- Hatırlatmalar ---- */
  console.log("→ Hatırlatmalar aktarılıyor...");
  const hat = (await ms.request().query(
    `SELECT hatirlatmaID, personelID, hastaID, htarih, hnot FROM hatirlatmalar ${IMPORT_MAX ? `WHERE hastaID >= ${minPatientId}` : ""}`,
  )).recordset;
  const hatRows = hat
    .filter((h) => patientIds.has(h.hastaID))
    .map((h) => ({
      id: h.hatirlatmaID,
      patient_id: h.hastaID,
      representative_id: userIds.has(h.personelID) ? h.personelID : null,
      remind_at: dateStr(h.htarih) ?? "2020-01-01",
      note: clean(h.hnot) ?? "-",
      is_done: false,
      created_at: ts(h.htarih),
    }));
  await insertBatch("reminders", REM_COLS, hatRows);
  await resetSeq("reminders");
  console.log(`  ✓ ${hatRows.length} hatırlatma`);

  /* ---- Tekrar Ara ---- */
  console.log("→ Tekrar ara aktarılıyor...");
  const tek = (await ms.request().query(
    `SELECT tekrarAraID, personelID, hastaID, tekrarAratarih, tekrarAraNot FROM tekrarAra ${IMPORT_MAX ? `WHERE hastaID >= ${minPatientId}` : ""}`,
  )).recordset;
  const tekRows = tek
    .filter((t) => patientIds.has(t.hastaID))
    .map((t) => ({
      id: t.tekrarAraID,
      patient_id: t.hastaID,
      representative_id: userIds.has(t.personelID) ? t.personelID : null,
      recall_at: dateStr(t.tekrarAratarih) ?? "2020-01-01",
      status: "bekliyor",
      note: clean(t.tekrarAraNot),
      created_at: ts(t.tekrarAratarih),
    }));
  await insertBatch("recalls", REC_COLS, tekRows);
  await resetSeq("recalls");
  await resetSeq("users");
  await resetSeq("doctors");
  await resetSeq("treatments");
  await resetSeq("insurances");
  await resetSeq("centers");
  console.log(`  ✓ ${tekRows.length} tekrar ara`);

  /* ---- Özelleştirmeleri geri yükle ---- */
  // Re-import referans tablolarını sıfırladığı için panel ayarlarını yeniden uygula.
  // (Değiştirmek gerekirse ID listeleri burada güncellenir.)
  console.log("→ Panel özelleştirmeleri geri yükleniyor...");
  await restoreCustomizations(defHash);
  console.log("  ✓ Aktif doktor/tedavi, kurallar, vezne, takvim izni geri yüklendi");

  console.log("→ Performans indeksleri kontrol ediliyor...");
  await ensureIndexes();
  console.log("  ✓ İndeksler hazır");

  await ms.close();
  await pg.end();
  console.log("\n✓✓ Aktarım tamamlandı.");
}

/* ------------------------- eşleme ------------------------- */

const PATIENT_COLS = ["id", "full_name", "patient_type", "call_type", "tc_no", "phone", "phone2", "email", "city", "country", "insurance_id", "note", "representative_id", "created_at"];
const APPT_COLS = ["id", "patient_id", "doctor_id", "date", "time", "type", "treatment_id", "insurance_id", "status", "center_id", "representative_id", "created_at"];
const REM_COLS = ["id", "patient_id", "representative_id", "remind_at", "note", "is_done", "created_at"];
const REC_COLS = ["id", "patient_id", "representative_id", "recall_at", "status", "note", "created_at"];

function mapPatient(
  ilMap: Map<number, string>,
  insuranceIds: Set<number>,
  userIds: Set<number>,
) {
  return (h: Record<string, unknown>) => ({
    id: h.hastaID,
    full_name: clean(h.adSoyad) ?? "İsimsiz",
    patient_type: PATIENT_TYPE[h.hastaTip as number] ?? "turk",
    call_type: CALL_TYPE[(h.mesajTip as number) ?? 0] ?? "web",
    tc_no: clean(h.tc)?.slice(0, 50) ?? null,
    phone: (clean(h.telefon1) ?? "").slice(0, 50),
    phone2: clean(h.telefon2)?.slice(0, 50) ?? null,
    email: clean(h.email),
    city: ilMap.get(h.ilID as number) ?? null,
    country: clean(h.ulke),
    insurance_id: insuranceIds.has(h.sigortaID as number) ? h.sigortaID : null,
    note: clean(h.hNot),
    representative_id: userIds.has(h.personelID as number) ? h.personelID : null,
    created_at: ts(h.kayitTarihi),
  });
}

/**
 * Performans indekslerini garanti eder (idempotent). TRUNCATE indeksleri
 * korur ama sıfırdan kurulumda (drizzle push sonrası) eksik olabilir.
 */
async function ensureIndexes() {
  const stmts = [
    `CREATE EXTENSION IF NOT EXISTS pg_trgm`,
    `CREATE INDEX IF NOT EXISTS idx_appt_date ON appointments(date)`,
    `CREATE INDEX IF NOT EXISTS idx_appt_patient ON appointments(patient_id)`,
    `CREATE INDEX IF NOT EXISTS idx_appt_rep ON appointments(representative_id)`,
    `CREATE INDEX IF NOT EXISTS idx_appt_center ON appointments(center_id)`,
    `CREATE INDEX IF NOT EXISTS idx_appt_date_status ON appointments(date, status)`,
    `CREATE INDEX IF NOT EXISTS idx_pat_rep ON patients(representative_id)`,
    `CREATE INDEX IF NOT EXISTS idx_pat_center ON patients(center_id)`,
    `CREATE INDEX IF NOT EXISTS idx_pat_created ON patients(created_at)`,
    `CREATE INDEX IF NOT EXISTS idx_pat_insurance ON patients(insurance_id)`,
    `CREATE INDEX IF NOT EXISTS idx_pat_city ON patients(city)`,
    `CREATE INDEX IF NOT EXISTS idx_pat_name_trgm ON patients USING gin (full_name gin_trgm_ops)`,
    `CREATE INDEX IF NOT EXISTS idx_pat_phone_trgm ON patients USING gin (phone gin_trgm_ops)`,
    // Telefon son-10-hane eşleştirme (Astera çağrı → hasta) hızlı olsun
    `CREATE INDEX IF NOT EXISTS idx_pat_phone10 ON patients (right(regexp_replace(coalesce(phone,''),'[^0-9]','','g'),10))`,
    `CREATE INDEX IF NOT EXISTS idx_pat_phone2_10 ON patients (right(regexp_replace(coalesce(phone2,''),'[^0-9]','','g'),10))`,
    `CREATE INDEX IF NOT EXISTS idx_iv_patient ON interviews(patient_id)`,
    `CREATE INDEX IF NOT EXISTS idx_iv_rep ON interviews(representative_id)`,
    `CREATE INDEX IF NOT EXISTS idx_iv_created ON interviews(created_at)`,
    `CREATE INDEX IF NOT EXISTS idx_inq_created ON inquiries(created_at)`,
    `CREATE INDEX IF NOT EXISTS idx_inq_status ON inquiries(status)`,
    `CREATE INDEX IF NOT EXISTS idx_inq_center ON inquiries(center_id)`,
    `CREATE INDEX IF NOT EXISTS idx_rem_patient ON reminders(patient_id)`,
    `CREATE INDEX IF NOT EXISTS idx_rem_remindat ON reminders(remind_at)`,
    `CREATE INDEX IF NOT EXISTS idx_rec_patient ON recalls(patient_id)`,
    `CREATE INDEX IF NOT EXISTS idx_act_patient ON activity_logs(patient_id)`,
    `ANALYZE appointments`, `ANALYZE patients`, `ANALYZE interviews`, `ANALYZE inquiries`,
  ];
  for (const s of stmts) await pg.query(s);
}

main().catch((e) => {
  console.error("\nHATA:", e.message, e.stack);
  process.exit(1);
});
