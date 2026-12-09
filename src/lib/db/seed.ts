import { config } from "dotenv";
config({ path: ".env" });

import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import bcrypt from "bcryptjs";
import * as schema from "./schema";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const db = drizzle(pool, { schema });

const DEFAULT_PASSWORD = process.env.SEED_PASSWORD ?? "ornek-parola";

async function main() {
  console.log("→ Seed başlıyor...");

  // Temizlik (bağımlılık sırasına göre)
  await db.delete(schema.reminders);
  await db.delete(schema.recalls);
  await db.delete(schema.interviews);
  await db.delete(schema.appointments);
  await db.delete(schema.inquiries);
  await db.delete(schema.cancellationDays);
  await db.delete(schema.teamMessages);
  await db.delete(schema.patients);
  await db.delete(schema.doctors);
  await db.delete(schema.treatments);
  await db.delete(schema.branches);
  await db.delete(schema.insurances);
  await db.delete(schema.users);
  await db.delete(schema.centers);

  /* ---------------- Merkezler ---------------- */
  const [levent, kadikoy] = await db
    .insert(schema.centers)
    .values([{ name: "Levent" }, { name: "Kadıköy" }])
    .returning();

  /* ---------------- Branşlar ---------------- */
  const [proktoloji, genelCerrahi] = await db
    .insert(schema.branches)
    .values([{ name: "Proktoloji" }, { name: "Genel Cerrahi" }])
    .returning();

  /* ---------------- Tedaviler / Hastalıklar ---------------- */
  const treatmentRows = await db
    .insert(schema.treatments)
    .values([
      { name: "Hemoroid", branchId: proktoloji.id },
      { name: "Fistül", branchId: proktoloji.id },
      { name: "Anal Fissür", branchId: proktoloji.id },
      { name: "Fissür", branchId: proktoloji.id },
      { name: "Kıl Dönmesi", branchId: proktoloji.id },
      { name: "Makat Apsesi", branchId: proktoloji.id },
      { name: "Perianal Apse", branchId: proktoloji.id },
      { name: "Hidradenitis Suppurativa", branchId: proktoloji.id },
      { name: "Fıtık", branchId: genelCerrahi.id },
      { name: "Safra Kesesi", branchId: genelCerrahi.id },
    ])
    .returning();
  const T = Object.fromEntries(treatmentRows.map((t) => [t.name, t.id]));

  /* ---------------- Sigortalar ---------------- */
  const insuranceRows = await db
    .insert(schema.insurances)
    .values([
      { name: "SGK" },
      { name: "Allianz" },
      { name: "Axa" },
      { name: "Özel" },
      { name: "Yok" },
    ])
    .returning();
  const I = Object.fromEntries(insuranceRows.map((i) => [i.name, i.id]));

  /* ---------------- Kullanıcılar ---------------- */
  const hash = await bcrypt.hash(DEFAULT_PASSWORD, 10);
  const userRows = await db
    .insert(schema.users)
    .values([
      { name: "Yönetici", email: "admin@ornek.local", passwordHash: hash, role: "admin", centerId: levent.id },
      { name: "Temsilci 1", email: "temsilci1@ornek.local", passwordHash: hash, role: "temsilci", centerId: levent.id },
      { name: "Temsilci 2", email: "temsilci2@ornek.local", passwordHash: hash, role: "temsilci", centerId: levent.id },
      { name: "Temsilci 3", email: "temsilci3@ornek.local", passwordHash: hash, role: "temsilci", centerId: levent.id },
      { name: "Temsilci 4", email: "temsilci4@ornek.local", passwordHash: hash, role: "temsilci", centerId: levent.id },
      { name: "Temsilci 5", email: "temsilci5@ornek.local", passwordHash: hash, role: "temsilci", centerId: levent.id },
      { name: "Temsilci 6", email: "temsilci6@ornek.local", passwordHash: hash, role: "temsilci", centerId: levent.id },
      { name: "Avrupa Cerrahi", email: "merkez@ornek.local", passwordHash: hash, role: "temsilci", centerId: levent.id },
      { name: "Yönetici 2", email: "yonetici2@ornek.local", passwordHash: hash, role: "admin", centerId: levent.id },
      { name: "Temsilci 7", email: "temsilci7@ornek.local", passwordHash: hash, role: "temsilci", centerId: levent.id },
    ])
    .returning();
  const U = Object.fromEntries(userRows.map((u) => [u.name, u.id]));

  /* ---------------- Doktorlar ---------------- */
  const doctorRows = await db
    .insert(schema.doctors)
    .values([
      { name: "Doktor A", branchId: proktoloji.id, centerId: levent.id },
      { name: "Doktor B", branchId: proktoloji.id, centerId: levent.id },
      { name: "Doktor C", branchId: genelCerrahi.id, centerId: levent.id },
    ])
    .returning();
  const D = Object.fromEntries(doctorRows.map((d) => [d.name, d.id]));

  /* ---------------- Hastalar ---------------- */
  type P = {
    fullName: string;
    phone: string;
    rep: string;
    type?: "turk" | "yabanci";
    call?: "web" | "telefon" | "whatsapp";
    city?: string;
    country?: string;
    ins?: string;
    createdAt?: Date;
    note?: string;
  };
  const patientData: P[] = [
    { fullName: "Örnek Hasta 01", phone: "5550000001", rep: "Temsilci 1", city: "İSTANBUL", ins: "SGK", note: "Örnek not" },
    { fullName: "Örnek Hasta 02", phone: "5550000002", rep: "Temsilci 2", city: "İSTANBUL", ins: "SGK" },
    { fullName: "Örnek Hasta 03", phone: "5550000003", rep: "Avrupa Cerrahi", city: "İSTANBUL", ins: "SGK", note: "Örnek not" },
    { fullName: "Örnek Hasta 04", phone: "5550000004", rep: "Avrupa Cerrahi", city: "İSTANBUL", ins: "SGK" },
    { fullName: "Örnek Hasta 05", phone: "5550000005", rep: "Avrupa Cerrahi", city: "İSTANBUL", ins: "Allianz", note: "Örnek not" },
    { fullName: "Örnek Hasta 06", phone: "5550000006", rep: "Temsilci 3", city: "İSTANBUL", ins: "SGK" },
    { fullName: "Örnek Hasta 07", phone: "5550000007", rep: "Temsilci 2", city: "İSTANBUL", ins: "SGK" },
    { fullName: "Örnek Hasta 08", phone: "5550000008", rep: "Avrupa Cerrahi", city: "İSTANBUL", ins: "SGK" },
    { fullName: "Örnek Hasta 09", phone: "5550000009", rep: "Avrupa Cerrahi", city: "İSTANBUL", ins: "SGK" },
    { fullName: "Örnek Hasta 10", phone: "5550000010", rep: "Temsilci 1", city: "İSTANBUL", ins: "SGK", createdAt: new Date("2026-07-25T23:38:00") },
    { fullName: "Örnek Hasta 11", phone: "5550000011", rep: "Temsilci 1", city: "İSTANBUL", ins: "SGK", createdAt: new Date("2026-07-25T23:37:00") },
    { fullName: "Örnek Hasta 12", phone: "5550000012", rep: "Temsilci 1", city: "İSTANBUL", ins: "SGK", createdAt: new Date("2026-07-25T21:40:00") },
    { fullName: "Örnek Hasta 13", phone: "+990000000013", rep: "Temsilci 4", type: "yabanci", country: "Özbekistan", ins: "Özel", createdAt: new Date("2026-07-25T16:16:00") },
    { fullName: "Örnek Hasta 14", phone: "5550000014", rep: "Temsilci 2", city: "İSTANBUL", ins: "SGK", createdAt: new Date("2026-07-25T15:13:00") },
    { fullName: "Örnek Hasta 15", phone: "5550000015", rep: "Temsilci 2", city: "İSTANBUL", ins: "SGK", createdAt: new Date("2026-07-25T14:05:00") },
    { fullName: "Örnek Hasta 16", phone: "+990000000016", rep: "Temsilci 5", type: "yabanci", country: "İtalya", ins: "Özel", createdAt: new Date("2026-07-25T13:27:00") },
    { fullName: "Örnek Hasta 17", phone: "5550000017", rep: "Temsilci 2", city: "İSTANBUL", ins: "SGK", createdAt: new Date("2026-07-25T13:16:00") },
    { fullName: "Örnek Hasta 18", phone: "+990000000018", rep: "Temsilci 4", type: "yabanci", country: "Kırgızistan", ins: "Özel", createdAt: new Date("2026-07-25T10:21:00") },
    { fullName: "Örnek Hasta 19", phone: "+990000000019", rep: "Temsilci 6", type: "yabanci", country: "Kuzey Makedonya", ins: "Özel", createdAt: new Date("2026-07-25T09:36:00") },
  ];

  const patientRows = await db
    .insert(schema.patients)
    .values(
      patientData.map((p) => ({
        fullName: p.fullName,
        phone: p.phone,
        patientType: p.type ?? "turk",
        callType: p.call ?? "telefon",
        city: p.city ?? null,
        country: p.country ?? (p.type === "yabanci" ? null : "Türkiye"),
        insuranceId: p.ins ? I[p.ins] : null,
        representativeId: U[p.rep],
        centerId: levent.id,
        note: p.note ?? null,
        createdAt: p.createdAt ?? new Date("2026-07-25T12:00:00"),
      })),
    )
    .returning();
  const PID = Object.fromEntries(patientRows.map((p) => [p.fullName, p.id]));

  /* ---------------- Randevular (25.07.2026) ---------------- */
  const appt = (
    patient: string,
    doctor: string,
    time: string,
    type: "randevu" | "kontrol" | "seans" | "operasyon",
    treatment: string,
    ins: string,
    rep: string,
    status: "bekliyor" | "geldi" | "ulasilamadi" | "gelmedi" | "iptal",
  ) => ({
    patientId: PID[patient],
    doctorId: D[doctor],
    date: "2026-07-26",
    time,
    type,
    treatmentId: T[treatment],
    insuranceId: I[ins],
    status,
    centerId: levent.id,
    representativeId: U[rep],
  });

  const apptRows = await db
    .insert(schema.appointments)
    .values([
      appt("Örnek Hasta 01", "Doktor C", "09:30", "kontrol", "Fistül", "SGK", "Temsilci 1", "geldi"),
      appt("Örnek Hasta 02", "Doktor B", "10:00", "randevu", "Hemoroid", "SGK", "Temsilci 2", "ulasilamadi"),
      appt("Örnek Hasta 03", "Doktor B", "10:00", "seans", "Hidradenitis Suppurativa", "SGK", "Avrupa Cerrahi", "geldi"),
      appt("Örnek Hasta 04", "Doktor B", "10:10", "seans", "Fistül", "SGK", "Avrupa Cerrahi", "geldi"),
      appt("Örnek Hasta 05", "Doktor B", "10:30", "kontrol", "Kıl Dönmesi", "Allianz", "Avrupa Cerrahi", "geldi"),
      appt("Örnek Hasta 06", "Doktor B", "11:00", "seans", "Makat Apsesi", "SGK", "Temsilci 3", "geldi"),
      appt("Örnek Hasta 07", "Doktor B", "11:05", "randevu", "Hemoroid", "SGK", "Temsilci 2", "geldi"),
      appt("Örnek Hasta 08", "Doktor B", "11:10", "seans", "Kıl Dönmesi", "SGK", "Avrupa Cerrahi", "geldi"),
      appt("Örnek Hasta 09", "Doktor C", "12:20", "kontrol", "Kıl Dönmesi", "SGK", "Avrupa Cerrahi", "geldi"),
      // Örnek Hasta 10 — gelecek randevu (4.08.2026)
      {
        patientId: PID["Örnek Hasta 10"],
        doctorId: D["Doktor A"],
        date: "2026-08-04",
        time: "11:20",
        type: "randevu" as const,
        treatmentId: T["Fissür"],
        insuranceId: I["SGK"],
        status: "bekliyor" as const,
        centerId: levent.id,
        representativeId: U["Temsilci 1"],
      },
    ])
    .returning();

  /* ---------------- Hatırlatmalar ---------------- */
  await db.insert(schema.reminders).values([
    {
      patientId: PID["Örnek Hasta 01"],
      appointmentId: apptRows[0].id,
      representativeId: U["Temsilci 1"],
      remindAt: "2025-10-30",
      note: "Örnek hatırlatma notu",
    },
    {
      patientId: PID["Örnek Hasta 01"],
      appointmentId: apptRows[0].id,
      representativeId: U["Temsilci 2"],
      remindAt: "2025-11-07",
      note: "Örnek hatırlatma notu",
    },
    {
      patientId: PID["Örnek Hasta 04"],
      appointmentId: apptRows[3].id,
      representativeId: U["Avrupa Cerrahi"],
      remindAt: "2026-07-25",
      note: "Seans sonrası kontrol için ara.",
    },
    {
      patientId: PID["Örnek Hasta 08"],
      appointmentId: apptRows[7].id,
      representativeId: U["Avrupa Cerrahi"],
      remindAt: "2026-07-26",
      note: "Pansuman randevusu hatırlat.",
    },
  ]);

  /* ---------------- Görüşmeler ---------------- */
  await db.insert(schema.interviews).values([
    {
      patientId: PID["Örnek Hasta 10"],
      representativeId: U["Temsilci 1"],
      treatmentId: T["Fissür"],
      status: "olumlu",
      closeStatus: "Randevu verildi",
      note: "Randevu oluşturuldu, 4 Ağustos.",
      centerId: levent.id,
    },
    {
      patientId: PID["Örnek Hasta 02"],
      representativeId: U["Temsilci 2"],
      treatmentId: T["Hemoroid"],
      status: "dusunuyor",
      note: "Fiyat bilgisi verildi, düşünüyor.",
      centerId: levent.id,
    },
  ]);

  /* ---------------- Tekrar Ara ---------------- */
  await db.insert(schema.recalls).values([
    {
      patientId: PID["Örnek Hasta 02"],
      representativeId: U["Temsilci 2"],
      recallAt: "2026-07-28",
      status: "bekliyor",
      note: "Ulaşılamadı, tekrar aranacak.",
      centerId: levent.id,
    },
    {
      patientId: PID["Örnek Hasta 14"],
      representativeId: U["Temsilci 2"],
      recallAt: "2026-07-27",
      status: "bekliyor",
      note: "Bilgi almak istedi.",
      centerId: levent.id,
    },
  ]);

  /* ---------------- Gelen mesajlar (talepler) ---------------- */
  await db.insert(schema.inquiries).values([
    { fullName: "Örnek Talep 1", phone: "5550000101", branchId: proktoloji.id, source: "web", requestNote: "Hemoroid için bilgi almak istiyorum.", status: "yeni", centerId: levent.id },
    { fullName: "Örnek Talep 2", phone: "5550000102", branchId: proktoloji.id, source: "whatsapp", requestNote: "Kıl dönmesi ameliyat fiyatı?", status: "yeni", centerId: levent.id },
    { fullName: "Örnek Talep 3", phone: "5550000103", branchId: genelCerrahi.id, source: "web", requestNote: "Fıtık muayenesi randevusu.", status: "okundu", centerId: levent.id },
  ]);

  /* ---------------- Ekip mesajları (not panosu) ---------------- */
  await db.insert(schema.teamMessages).values([
    { userId: U["Yönetici 2"], body: "Birbirinize not bırakmak isterseniz bu alanı kullanabilirsiniz. Yeni sistem hayırlı olsun.", createdAt: new Date("2026-06-01T10:30:00") },
    { userId: U["Yönetici 2"], body: "Hasta ekleme bölümünde alanlar zorunlu oldu: cep telefonu, ad soyad, il ve sigorta.", createdAt: new Date("2026-06-05T22:01:00") },
    { userId: U["Temsilci 7"], body: "Teyitleri yaparken ana sayfada randevu / kontrol / randevu iptal mi değil mi hepsini görebilirsek çok iyi olur.", createdAt: new Date("2026-06-10T21:12:00") },
    { userId: U["Temsilci 7"], body: "Kaç kontrol, kaç randevu, kaç operasyon var toplam sayıda görünsün istiyoruz.", createdAt: new Date("2026-06-10T21:16:00") },
  ]);

  /* ---------------- İptal gün bilgisi ---------------- */
  await db.insert(schema.cancellationDays).values([
    { date: "2026-07-02", title: "9 doktor yok", doctorId: null, note: "Tüm doktorlar izinli", centerId: levent.id },
    { date: "2026-07-03", title: "Doktor A yok", doctorId: D["Doktor A"], note: "Doktor A izinli", centerId: levent.id },
    { date: "2026-07-04", title: "1 doktor yok", doctorId: D["Doktor C"], note: "", centerId: levent.id },
  ]);

  console.log("✓ Seed tamamlandı.");
  console.log(`  Merkez: ${levent.name}, ${kadikoy.name}`);
  console.log(`  ${userRows.length} kullanıcı, ${doctorRows.length} doktor, ${patientRows.length} hasta, ${apptRows.length} randevu`);
  console.log(`  Giriş: admin@ornek.local / ${DEFAULT_PASSWORD}`);

  await pool.end();
}

main().catch((err) => {
  console.error("Seed hatası:", err);
  process.exit(1);
});
