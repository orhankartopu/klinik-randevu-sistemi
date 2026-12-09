import {
  pgTable,
  pgEnum,
  serial,
  text,
  integer,
  boolean,
  timestamp,
  date,
  varchar,
  jsonb,
  primaryKey,
  doublePrecision,
  unique,
  uuid,
  bigserial,
  bigint,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";

/* ------------------------------------------------------------------ */
/*  Multi-tenant temeli (Phase 1)                                     */
/*  Mevcut sistem tek "default tenant" (id=1) altında çalışır.        */
/*  Bu fazda yalnız TEMEL eklenir; izolasyon/RLS YOK (Phase 2).       */
/* ------------------------------------------------------------------ */

/** Mevcut (tek) klinik için sabit default tenant id — migration id=1 garanti eder. */
export const DEFAULT_TENANT_ID = 1;

/* ------------------------------------------------------------------ */
/*  Enums                                                             */
/* ------------------------------------------------------------------ */

export const roleEnum = pgEnum("role", [
  "superadmin",
  "admin",
  "temsilci",
  "doktor",
  "vezne",
  "hemsire",
]);

export const patientTypeEnum = pgEnum("patient_type", ["turk", "yabanci"]);

export const callTypeEnum = pgEnum("call_type", [
  "web",
  "telefon",
  "whatsapp",
  "doktor_sitesi",
  "sosyal_medya",
]);

export const appointmentTypeEnum = pgEnum("appointment_type", [
  "randevu",
  "kontrol",
  "seans",
  "operasyon",
]);

export const appointmentStatusEnum = pgEnum("appointment_status", [
  "bekliyor",
  "geldi",
  "ulasilamadi",
  "gelmedi",
  "iptal",
]);

export const interviewStatusEnum = pgEnum("interview_status", [
  "acik",
  "olumlu",
  "olumsuz",
  "dusunuyor",
  "kapandi",
]);

export const recallStatusEnum = pgEnum("recall_status", [
  "bekliyor",
  "arandi",
  "ulasilamadi",
  "kapandi",
]);

export const waitlistStatusEnum = pgEnum("waitlist_status", [
  "bekliyor", // sırada, uygun slot bekliyor
  "cagrildi", // slot açıldı, hasta arandı/teklif edildi
  "planlandi", // randevu/operasyona bağlandı (karşılandı)
  "iptal", // listeden çıkarıldı
]);

export const inquiryStatusEnum = pgEnum("inquiry_status", [
  "yeni",
  "okundu",
  "randevu",
  "kapandi",
]);

/* ------------------------------------------------------------------ */
/*  Tenants (Phase 1 — çok-kiracılık temeli)                          */
/*  Kiracı/klinik grubu. Mevcut sistem tek "Avrupa Cerrahi" tenant'ı  */
/*  (id=1) altında çalışır. webhook_secret gelecekteki tenant-bazlı   */
/*  webhook için tasarlandı; bu fazda webhook sistemi DEĞİŞTİRİLMEDİ.  */
/* ------------------------------------------------------------------ */

export const tenants = pgTable("tenants", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  slug: varchar("slug", { length: 64 }).notNull().unique(),
  status: varchar("status", { length: 16 }).notNull().default("active"),
  plan: varchar("plan", { length: 32 }).notNull().default("standard"),
  // Gelecekte tenant-bazlı webhook doğrulaması için (bu fazda kullanılmıyor)
  webhookSecret: varchar("webhook_secret", { length: 80 }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

/* ------------------------------------------------------------------ */
/*  Reference tables                                                  */
/* ------------------------------------------------------------------ */

export const centers = pgTable("centers", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  // Phase 1 tenant temeli: Tenant → Center omurgası. default (=1) sayesinde
  // mevcut center insert'leri değişmeden çalışır; center_id değerleri korunur.
  tenantId: integer("tenant_id").notNull().default(DEFAULT_TENANT_ID).references(() => tenants.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const branches = pgTable("branches", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const treatments = pgTable("treatments", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  branchId: integer("branch_id").references(() => branches.id),
  // Kurallar: randevu sonrası bırakılacak boşluk (dk) ve serbest not/uyarı
  bufferMinutes: integer("buffer_minutes").notNull().default(0),
  ruleNote: text("rule_note"),
  // Randevu ekleme listesinde gösterilsin mi (yönetici kontrolü)
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/**
 * Nöbet çizelgesi — tek haftalık sabit desen. Her "slot" (gündüz / her gün gecesi /
 * cumartesi / pazar) bir kullanıcıya atanır. Çizelgede adı geçen kullanıcılar, kendi
 * vardiyaları dışında yazma işlemi yapamaz (yönetici hariç).
 */
export const shiftAssignments = pgTable("shift_assignments", {
  slot: varchar("slot", { length: 16 }).primaryKey(),
  userId: integer("user_id").references(() => users.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

/**
 * Kombinasyon süre kuralları: doktor + tedavi + işlem tipi kombinasyonuna göre
 * işlem süresi (dk) ve not. Her alan boş (null) bırakılabilir = "hepsi".
 * Örn: (Yasir, Hidradenitis, Randevu) → 20 dk;  (Doktor B, Genital Siğil, Operasyon) → 25 dk.
 * En spesifik eşleşen kural uygulanır.
 */
export const treatmentCombos = pgTable("treatment_combos", {
  id: serial("id").primaryKey(),
  doctorId: integer("doctor_id").references(() => doctors.id, { onDelete: "cascade" }),
  treatmentId: integer("treatment_id").references(() => treatments.id, { onDelete: "cascade" }),
  appointmentType: appointmentTypeEnum("appointment_type"),
  durationMinutes: integer("duration_minutes").notNull(),
  note: text("note"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insurances = pgTable("insurances", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/* ------------------------------------------------------------------ */
/*  People                                                            */
/* ------------------------------------------------------------------ */

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  email: varchar("email", { length: 255 }).notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: roleEnum("role").notNull().default("temsilci"),
  // Phase 1 tenant temeli: default (=1) sayesinde mevcut insert'ler değişmeden
  // çalışır; DB'de de DEFAULT 1 + NOT NULL (migration). İzolasyon Phase 2'de.
  tenantId: integer("tenant_id").notNull().default(DEFAULT_TENANT_ID).references(() => tenants.id),
  centerId: integer("center_id").references(() => centers.id),
  doctorId: integer("doctor_id"),
  isActive: boolean("is_active").notNull().default(true),
  // Bot panellerinde (Bot Kayıtları / İçerik Onayı) bu kullanıcının görebileceği
  // diller. Boş [] = hiçbiri. admin/superadmin tümünü görür, bu alana bakılmaz.
  botLangs: jsonb("bot_langs").$type<string[]>().notNull().default([]),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const doctors = pgTable("doctors", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  branchId: integer("branch_id").references(() => branches.id),
  centerId: integer("center_id").references(() => centers.id),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/* ------------------------------------------------------------------ */
/*  Patients                                                          */
/* ------------------------------------------------------------------ */

export const patients = pgTable("patients", {
  id: serial("id").primaryKey(),
  tenantId: integer("tenant_id").notNull().default(DEFAULT_TENANT_ID).references(() => tenants.id),
  fullName: text("full_name").notNull(),
  patientType: patientTypeEnum("patient_type").notNull().default("turk"),
  callType: callTypeEnum("call_type").notNull().default("telefon"),
  tcNo: varchar("tc_no", { length: 50 }),
  phone: varchar("phone", { length: 50 }).notNull(),
  phone2: varchar("phone2", { length: 50 }),
  email: varchar("email", { length: 255 }),
  city: text("city"),
  country: text("country"),
  insuranceId: integer("insurance_id").references(() => insurances.id),
  note: text("note"),
  attentionNote: text("attention_note"),
  representativeId: integer("representative_id").references(() => users.id),
  centerId: integer("center_id").references(() => centers.id),
  // Google Ads offline dönüşüm: reklam tıklaması (gclid) — yalnız reklamdan gelende dolar
  gclid: varchar("gclid", { length: 120 }),
  gclidAt: timestamp("gclid_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/* ------------------------------------------------------------------ */
/*  Appointments                                                      */
/* ------------------------------------------------------------------ */

export const appointments = pgTable("appointments", {
  id: serial("id").primaryKey(),
  tenantId: integer("tenant_id").notNull().default(DEFAULT_TENANT_ID).references(() => tenants.id),
  patientId: integer("patient_id")
    .notNull()
    .references(() => patients.id, { onDelete: "cascade" }),
  doctorId: integer("doctor_id").references(() => doctors.id),
  date: date("date").notNull(),
  time: varchar("time", { length: 8 }).notNull(),
  type: appointmentTypeEnum("type").notNull().default("randevu"),
  treatmentId: integer("treatment_id").references(() => treatments.id),
  // İkincil tanı — yalnızca Vezne'nin operasyon girişinde kullanılır
  treatmentId2: integer("treatment_id2").references(() => treatments.id),
  insuranceId: integer("insurance_id").references(() => insurances.id),
  status: appointmentStatusEnum("status").notNull().default("bekliyor"),
  centerId: integer("center_id").references(() => centers.id),
  representativeId: integer("representative_id").references(() => users.id),
  // Randevuyu FİİLEN oluşturan (giriş yapan) temsilci — 90-gün kuralı bunu EZMEZ.
  // Ortak kredi: kayıt açan (patients.representativeId) + bunu yapan, ikisi de sayılır.
  bookedById: integer("booked_by_id").references(() => users.id),
  note: text("note"),
  // Sistem tarafından otomatik oluşturulan randevu (ör. Genital Siğil kontrol zinciri)
  autoCreated: boolean("auto_created").notNull().default(false),
  // İptal edilme zamanı (TR duvar-saati) — "bugün iptal edilenler" görünürlüğü için
  cancelledAt: timestamp("cancelled_at"),
  // Türk çağrı merkezi: bu randevu için hastaya (WhatsApp/SMS) mesaj atıldı mı?
  messageSent: boolean("message_sent").notNull().default(false),
  messageSentAt: timestamp("message_sent_at"),
  messageSentBy: integer("message_sent_by").references(() => users.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/* ------------------------------------------------------------------ */
/*  Interviews (Görüşmeler)                                           */
/* ------------------------------------------------------------------ */

export const interviews = pgTable("interviews", {
  id: serial("id").primaryKey(),
  tenantId: integer("tenant_id").notNull().default(DEFAULT_TENANT_ID).references(() => tenants.id),
  patientId: integer("patient_id")
    .notNull()
    .references(() => patients.id, { onDelete: "cascade" }),
  representativeId: integer("representative_id").references(() => users.id),
  treatmentId: integer("treatment_id").references(() => treatments.id),
  status: interviewStatusEnum("status").notNull().default("acik"),
  closeStatus: text("close_status"),
  // Temas/arama sonucu: "ulasilamadi" | "bilgi_verildi" (cifte-kredi kapiliyor)
  contactResult: text("contact_result"),
  note: text("note"),
  centerId: integer("center_id").references(() => centers.id),
  // Phase 1.22B: bu AI notu hangi çağrıdan üretildi (AI path forward-fill; manuel INSERT'te NULL)
  callLogId: integer("call_log_id").references(() => callLogs.id, { onDelete: "set null" }),
  // AI çağrı özetinden otomatik oluşturulan görüşme notu (astera)
  aiGenerated: boolean("ai_generated").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/* ------------------------------------------------------------------ */
/*  Online Görüşme (Teletıp) — Faz 1                                   */
/*  Doktor ↔ hasta canlı video. Hasta HESAPSIZ: tek kullanımlık        */
/*  tokenlı linkle (WhatsApp/SMS) tarayıcıdan katılır. Oda + medya      */
/*  self-host Jitsi (JVB = SFU) üzerinde taşınır; bu tablo yalnızca     */
/*  oturum yaşam döngüsünü ve katılım izlerini tutar. DİKKAT: mevcut    */
/*  `interviews` tablosu satış/telefon görüşmesi kaydıdır, bununla      */
/*  karıştırılmamalıdır.                                                */
/* ------------------------------------------------------------------ */

export const videoSessionStatusEnum = pgEnum("video_session_status", [
  "planlandi", // oluşturuldu, hasta linki üretildi
  "hasta_bekliyor", // hasta bekleme odasına girdi → doktora canlı bildirim
  "aktif", // doktor + hasta görüşmede
  "bitti", // normal sonlandı
  "kacirildi", // hasta hiç katılmadı / süre doldu
  "iptal", // iptal edildi
]);

export const videoSessions = pgTable("video_sessions", {
  id: serial("id").primaryKey(),
  tenantId: integer("tenant_id").notNull().default(DEFAULT_TENANT_ID).references(() => tenants.id),
  // Randevuya bağlı (çoğu zaman) ama zorunlu değil — randevusuz hızlı görüşme de olabilir.
  appointmentId: integer("appointment_id").references(() => appointments.id, { onDelete: "set null" }),
  patientId: integer("patient_id").notNull().references(() => patients.id, { onDelete: "cascade" }),
  doctorId: integer("doctor_id").references(() => doctors.id),
  createdById: integer("created_by_id").references(() => users.id),
  // Jitsi oda adı — tahmin edilemez, benzersiz (ör. ac_<24 hex>)
  roomName: varchar("room_name", { length: 80 }).notNull().unique(),
  status: videoSessionStatusEnum("status").notNull().default("planlandi"),
  // Hasta katılım linki tokeni HAM saklanmaz; yalnızca SHA-256 hash tutulur.
  patientTokenHash: varchar("patient_token_hash", { length: 64 }).notNull().unique(),
  // Planlanan görüşme anı (bilgi amaçlı) ve linkin geçerlilik sonu.
  scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
  tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true }).notNull(),
  joinedDoctorAt: timestamp("joined_doctor_at", { withTimezone: true }),
  joinedPatientAt: timestamp("joined_patient_at", { withTimezone: true }),
  endedAt: timestamp("ended_at", { withTimezone: true }),
  centerId: integer("center_id").references(() => centers.id),
  note: text("note"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export type VideoSessionStatus = (typeof videoSessionStatusEnum.enumValues)[number];

/** Kapalı-döngü koçluk: temsilciye AI mikro-hedef + gelişim ölçümü. */
export const repCoaching = pgTable("rep_coaching", {
  id: serial("id").primaryKey(),
  tenantId: integer("tenant_id").notNull().default(DEFAULT_TENANT_ID).references(() => tenants.id),
  repId: integer("rep_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  goal: text("goal").notNull(), // haftalık mikro-hedef
  focusArea: text("focus_area"), // odak alanı (kısa etiket)
  status: varchar("status", { length: 16 }).notNull().default("active"), // active | measured
  baseNote: text("base_note"), // başlangıç gözlemi
  lastScore: integer("last_score"), // son ölçülen odak puanı (1-10)
  lastNote: text("last_note"), // son ölçüm notu
  createdAt: timestamp("created_at").notNull().defaultNow(),
  measuredAt: timestamp("measured_at"),
});

/** Genel AI raporları (satış zekâsı, kapasite, tahmin... — kind ile ayrılır). */
export const aiReports = pgTable("ai_reports", {
  id: serial("id").primaryKey(),
  tenantId: integer("tenant_id").notNull().default(DEFAULT_TENANT_ID).references(() => tenants.id),
  kind: varchar("kind", { length: 40 }).notNull(), // 'sales' | 'capacity' | 'forecast'...
  periodDays: integer("period_days").notNull().default(30),
  content: jsonb("content"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/** Temsilci AI değerlendirmesi (superadmin — deneysel/erken erişim). */
export const repEvaluations = pgTable("rep_evaluations", {
  id: serial("id").primaryKey(),
  tenantId: integer("tenant_id").notNull().default(DEFAULT_TENANT_ID).references(() => tenants.id),
  repId: integer("rep_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  periodDays: integer("period_days").notNull().default(30),
  callCount: integer("call_count").notNull().default(0),
  score: integer("score"), // 1-10 genel puan
  content: jsonb("content"), // { overview, strengths[], weaknesses[], coaching[] }
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/* ------------------------------------------------------------------ */
/*  Reminders (Hatırlatmalar)                                         */
/* ------------------------------------------------------------------ */

export const reminders = pgTable("reminders", {
  id: serial("id").primaryKey(),
  tenantId: integer("tenant_id").notNull().default(DEFAULT_TENANT_ID).references(() => tenants.id),
  patientId: integer("patient_id").references(() => patients.id, {
    onDelete: "cascade",
  }),
  appointmentId: integer("appointment_id").references(() => appointments.id, {
    onDelete: "cascade",
  }),
  representativeId: integer("representative_id").references(() => users.id),
  remindAt: date("remind_at").notNull(),
  note: text("note").notNull(),
  isDone: boolean("is_done").notNull().default(false),
  centerId: integer("center_id").references(() => centers.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/* ------------------------------------------------------------------ */
/*  Recalls (Tekrar Ara)                                              */
/* ------------------------------------------------------------------ */

export const recalls = pgTable("recalls", {
  id: serial("id").primaryKey(),
  tenantId: integer("tenant_id").notNull().default(DEFAULT_TENANT_ID).references(() => tenants.id),
  patientId: integer("patient_id")
    .notNull()
    .references(() => patients.id, { onDelete: "cascade" }),
  representativeId: integer("representative_id").references(() => users.id),
  recallAt: date("recall_at").notNull(),
  status: recallStatusEnum("status").notNull().default("bekliyor"),
  note: text("note"),
  centerId: integer("center_id").references(() => centers.id),
  // Phase 1.22B: hangi AI önerisinden doğdu (NULL = manuel/insan kaynaklı)
  sourceSuggestionId: integer("source_suggestion_id").references(() => callAiSuggestions.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/**
 * Bekleme Listesi (İptal Doldurma) — daha erken tarih/uygun slot isteyen hastalar.
 * Bir randevu iptal olunca boşalan slota (doktor+tarih+tedavi) uyanlar çağrılır.
 */
export const waitlist = pgTable("waitlist", {
  id: serial("id").primaryKey(),
  tenantId: integer("tenant_id").notNull().default(DEFAULT_TENANT_ID).references(() => tenants.id),
  patientId: integer("patient_id")
    .notNull()
    .references(() => patients.id, { onDelete: "cascade" }),
  treatmentId: integer("treatment_id").references(() => treatments.id),
  doctorId: integer("doctor_id").references(() => doctors.id), // tercih; boş = fark etmez
  preferredType: appointmentTypeEnum("preferred_type").notNull().default("operasyon"),
  earliestDate: date("earliest_date"), // boş = hemen
  latestDate: date("latest_date"), // boş = sınırsız
  priority: integer("priority").notNull().default(0), // 0 normal, 1 yüksek, 2 acil
  note: text("note"),
  status: waitlistStatusEnum("status").notNull().default("bekliyor"),
  representativeId: integer("representative_id").references(() => users.id),
  centerId: integer("center_id").references(() => centers.id),
  // Phase 1.22B: hangi AI önerisinden doğdu (NULL = manuel/insan kaynaklı)
  sourceSuggestionId: integer("source_suggestion_id").references(() => callAiSuggestions.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  calledAt: timestamp("called_at"),
});

/* ------------------------------------------------------------------ */
/*  Inquiries (Gelen mesajlar / talepler)                            */
/* ------------------------------------------------------------------ */

export const inquiries = pgTable("inquiries", {
  id: serial("id").primaryKey(),
  tenantId: integer("tenant_id").notNull().default(DEFAULT_TENANT_ID).references(() => tenants.id),
  fullName: text("full_name").notNull(),
  phone: varchar("phone", { length: 32 }),
  patientType: patientTypeEnum("patient_type").notNull().default("turk"),
  branchId: integer("branch_id").references(() => branches.id),
  source: callTypeEnum("source").notNull().default("web"),
  requestNote: text("request_note"),
  status: inquiryStatusEnum("status").notNull().default("yeni"),
  centerId: integer("center_id").references(() => centers.id),
  // Dil/segment (TR/EN/AR/RU...) — talep yönlendirme için
  segment: varchar("segment", { length: 8 }),
  // Dış kaynak kimliği (HubSpot mail Message-ID) — çift kayıt engeli
  extId: varchar("ext_id", { length: 255 }),
  // Google Ads offline dönüşüm: web formuyla gelen gclid (telefonla aynı anda yakalanır)
  gclid: varchar("gclid", { length: 120 }),
  gclidAt: timestamp("gclid_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/* ------------------------------------------------------------------ */
/*  Web sitesi chatbot kayıtları (isimsiz ön değerlendirme)           */
/*  Kaynak: avrupacerrahi.com.tr soru-cevap botu. Kişisel veri YOK:   */
/*  isim/telefon tutulmaz; yalnız sayfa, şikayet, süre ve sonuç.      */
/* ------------------------------------------------------------------ */

/** Botu dolduranın akıbeti: sadece doldurdu / aradı / WhatsApp'a geçti. */
export const botOutcomeEnum = pgEnum("bot_outcome", [
  "dolduruldu",
  "aradi",
  "whatsapp",
]);

export const botLeads = pgTable("bot_leads", {
  id: serial("id").primaryKey(),
  tenantId: integer("tenant_id").notNull().default(DEFAULT_TENANT_ID).references(() => tenants.id),
  // Hangi sayfadan dolduruldu (ör. "/hemoroid-tedavisi" ya da tam URL)
  sourcePage: text("source_page"),
  // Hastanın seçtiği şikayet (ör. "Makattan kanama")
  complaint: text("complaint"),
  // Şikayet süresi (ör. "1-4 haftadır")
  duration: varchar("duration", { length: 64 }),
  // Yönlendirilen bölüm / ilgili tedavi (ör. "Hemoroid Tedavisi")
  section: text("section"),
  // Kısa koşul anahtarı (ör. "hemoroid", "fissur") — raporlamayı kolaylaştırır
  conditionKey: varchar("condition_key", { length: 32 }),
  // Hangi dildeki bot (tr = com.tr, bg = .net/bg ...) — panelde dil menüsü.
  lang: varchar("lang", { length: 8 }).default("tr"),
  // Ziyaretçinin IP'si ve Cloudflare kenarından gelen konumu (şehir/ülke/bölge).
  ip: varchar("ip", { length: 64 }),
  city: text("city"),
  country: varchar("country", { length: 8 }),
  region: text("region"),
  // Reklam/organik kaynak: iniş URL'sinden yakalanan Google Ads tıklaması (gclid)
  // ve utm parametreleri + yönlendiren host. Reklam/organik ayrımı buradan çıkar.
  gclid: varchar("gclid", { length: 200 }),
  utmSource: varchar("utm_source", { length: 80 }),
  utmMedium: varchar("utm_medium", { length: 80 }),
  utmCampaign: varchar("utm_campaign", { length: 160 }),
  referrer: varchar("referrer", { length: 160 }),
  // Sonuç: dolduruldu (varsayılan) | aradi | whatsapp
  outcome: botOutcomeEnum("outcome").notNull().default("dolduruldu"),
  // Aradı / WhatsApp'a geçtiği an
  outcomeAt: timestamp("outcome_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/** Basit anahtar-değer durum saklama (ör. son işlenen HubSpot mail UID'si). */
export const appState = pgTable("app_state", {
  key: varchar("key", { length: 64 }).primaryKey(),
  value: text("value"),
});

export const announcementAcks = pgTable("announcement_acks", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  announcementKey: varchar("announcement_key", { length: 64 }).notNull(),
  ackedAt: timestamp("acked_at").notNull().defaultNow(),
});

export const nurseLocalExams = pgTable("nurse_local_exams", {
  id: serial("id").primaryKey(),
  tenantId: integer("tenant_id").notNull().default(DEFAULT_TENANT_ID).references(() => tenants.id),
  patientId: integer("patient_id").notNull().references(() => patients.id, { onDelete: "cascade" }),
  nurseId: integer("nurse_id").notNull().references(() => users.id),
  note: text("note"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/**
 * Talep yönlendirme: hangi dil/segment hangi temsilci(ler)e gider (yönetici tanımlar).
 * Bir segmente birden çok temsilci atanabilir (ör. TR → Temsilci B, Temsilci C, Temsilci D, Temsilci A).
 */
export const segmentRoutes = pgTable(
  "segment_routes",
  {
    segment: varchar("segment", { length: 8 }).notNull(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (t) => ({ pk: primaryKey({ columns: [t.segment, t.userId] }) }),
);

/* ------------------------------------------------------------------ */
/*  Team messages (İç mesajlaşma / not panosu)                       */
/* ------------------------------------------------------------------ */

export const teamMessages = pgTable("team_messages", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  body: text("body").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/* ------------------------------------------------------------------ */
/*  Cancellation days (İptal Gün Bilgisi)                             */
/* ------------------------------------------------------------------ */

export const cancellationDays = pgTable("cancellation_days", {
  id: serial("id").primaryKey(),
  date: date("date").notNull(),
  title: text("title").notNull(),
  doctorId: integer("doctor_id").references(() => doctors.id),
  note: text("note"),
  centerId: integer("center_id").references(() => centers.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/* ------------------------------------------------------------------ */
/*  Activity logs (İşlem kayıtları — kim ne yaptı)                    */
/* ------------------------------------------------------------------ */

export const activityLogs = pgTable("activity_logs", {
  id: serial("id").primaryKey(),
  tenantId: integer("tenant_id").notNull().default(DEFAULT_TENANT_ID).references(() => tenants.id),
  patientId: integer("patient_id").references(() => patients.id, {
    onDelete: "cascade",
  }),
  userId: integer("user_id").references(() => users.id),
  userName: text("user_name"),
  action: text("action").notNull(),
  detail: text("detail"),
  // İşlem, kullanıcının kendi vardiyası DIŞINDA mı yapıldı? (süperadmin denetimi)
  outOfShift: boolean("out_of_shift").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/**
 * Vardiya dışı çalışma nedeni — temsilci kendi vardiyası dışında HER GİRİŞTE (oturum)
 * nedeni bir kez girer; o oturumun işlemleri bu nedenle ilişkilenir. Gün içinde birden
 * çok oturum → birden çok kayıt (gün-benzersiz DEĞİL).
 */
export const shiftOverrides = pgTable("shift_overrides", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  day: date("day").notNull(),
  reason: text("reason").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/* ------------------------------------------------------------------ */
/*  Calendar blocks (Doktor izin / takvim kapatma)                    */
/* ------------------------------------------------------------------ */

export const calendarBlocks = pgTable("calendar_blocks", {
  id: serial("id").primaryKey(),
  doctorId: integer("doctor_id").references(() => doctors.id), // null = tüm doktorlar
  startDate: date("start_date").notNull(),
  endDate: date("end_date").notNull(),
  reason: text("reason"),
  centerId: integer("center_id").references(() => centers.id),
  createdBy: integer("created_by").references(() => users.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/* ------------------------------------------------------------------ */
/*  İstisna günleri: belirli bir tarihte randevu tipi bazlı GÜNLÜK    */
/*  ÜST SINIR (ör. "10.08.2026'da sadece 10 seans, randevu/kontrol   */
/*  yok"). Takvim kapatmadan farklı — gün tamamen kapanmaz, yalnız    */
/*  o tip için sayı sınırlanır. addAppointment/updateAppointment bu   */
/*  sınırı DB'den okuyup uygular.                                     */
/* ------------------------------------------------------------------ */

export const appointmentDayCaps = pgTable("appointment_day_caps", {
  id: serial("id").primaryKey(),
  date: date("date").notNull(),
  doctorId: integer("doctor_id").references(() => doctors.id), // null = tüm doktorlar
  type: appointmentTypeEnum("type").notNull(),
  maxCount: integer("max_count").notNull(),
  note: text("note"),
  centerId: integer("center_id").references(() => centers.id),
  createdBy: integer("created_by").references(() => users.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const appointmentHourWindows = pgTable("appointment_hour_windows", {
  id: serial("id").primaryKey(),
  date: date("date").notNull(),
  doctorId: integer("doctor_id").references(() => doctors.id), // null = tüm doktorlar
  startTime: text("start_time").notNull(), // "HH:MM" — doktor bu saatten itibaren çalışır
  endTime: text("end_time").notNull(),     // "HH:MM" — bu saate kadar (dahil değil)
  note: text("note"),
  centerId: integer("center_id").references(() => centers.id),
  createdBy: integer("created_by").references(() => users.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const abuseRuns = pgTable("abuse_runs", {
  id: serial("id").primaryKey(),
  runId: text("run_id").notNull(),
  windowDays: integer("window_days").notNull(),
  flagsTotal: integer("flags_total").notNull().default(0),
  repsFlagged: integer("reps_flagged").notNull().default(0),
  aiSummary: text("ai_summary"),
  aiReps: text("ai_reps"), // JSON: [{userId,name,risk,note}]
  createdAt: timestamp("created_at").notNull().defaultNow(),
  createdBy: integer("created_by").references(() => users.id),
});

export const abuseFindings = pgTable("abuse_findings", {
  id: serial("id").primaryKey(),
  runId: text("run_id").notNull(),
  category: text("category").notNull(),
  severity: integer("severity").notNull().default(2),
  userId: integer("user_id"),
  repName: text("rep_name"),
  subject: text("subject"),
  detail: text("detail"),
  eventAt: timestamp("event_at", { withTimezone: true }),
});

export const callQaScores = pgTable("call_qa_scores", {
  id: serial("id").primaryKey(),
  callLogId: integer("call_log_id").notNull().references(() => callLogs.id, { onDelete: "cascade" }),
  agentName: text("agent_name"),
  patientId: integer("patient_id"),
  startedAt: timestamp("started_at"),
  relevant: boolean("relevant").notNull().default(true),
  overall: integer("overall"), // 0-100 (kriter ortalaması x20)
  scores: jsonb("scores"),     // {acilis,kesif,deger,itiraz,kapanis,teyit} 1-5 | 0=N/A
  evidence: jsonb("evidence"), // {crit:{quote,note}}
  takeaway: text("takeaway"),
  summary: text("summary"),
  caba: integer("caba"),
  erkenPes: boolean("erken_pes"),
  etikIhlal: boolean("etik_ihlal"),
  cabaDetay: jsonb("caba_detay"),
  model: text("model"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const repCoachingGoals = pgTable("rep_coaching_goals", {
  id: serial("id").primaryKey(),
  repId: integer("rep_id").notNull(),
  repName: text("rep_name"),
  weekStart: date("week_start").notNull(),
  focusArea: text("focus_area"),
  goal: text("goal"),
  baseNote: text("base_note"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const repCharacter = pgTable("rep_character", {
  id: serial("id").primaryKey(),
  repId: integer("rep_id").notNull().unique(),
  repName: text("rep_name"),
  sampleSize: integer("sample_size"),
  data: jsonb("data"), // {persona, ton_tarz, baski_alti, duygu_yonetimi, ikna_tarzi, dinleme, guclu[], zayif[], kaliplar[], hasta_etkisi, zor_an{durum,tepki,alinti}}
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/* ------------------------------------------------------------------ */
/*  ntfy push bildirim kanalları — her kanalın kendi "konu" (topic)   */
/*  kodu var; kodu bilen (ntfy uygulamasına ekleyen) herkes okuyabilir.*/
/*  Gönderim tamamen manuel: yönetici Bildirimler ekranından ne/ne     */
/*  zaman göndereceğine kendi karar verir (otomatik tetikleyici yok). */
/* ------------------------------------------------------------------ */

export const notificationChannels = pgTable("notification_channels", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  topic: varchar("topic", { length: 64 }).notNull().unique(),
  createdBy: integer("created_by").references(() => users.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const notificationLog = pgTable("notification_log", {
  id: serial("id").primaryKey(),
  channelId: integer("channel_id").references(() => notificationChannels.id, { onDelete: "cascade" }),
  title: text("title"),
  message: text("message").notNull(),
  priority: integer("priority").notNull().default(3),
  sentBy: integer("sent_by").references(() => users.id),
  sentAt: timestamp("sent_at").notNull().defaultNow(),
});

/* ------------------------------------------------------------------ */
/*  Hemşire Kuyruğu: bugün "geldi" olan opr/kontrol/seans için         */
/*  hemşirenin girdiği "bir sonraki işlem" notu — temsilci bunu        */
/*  görüp gerçek randevuyu planlar ve "planlandı" işaretler. Hastanın   */
/*  kontrol serisi bittiyse not yerine kontrolBitti işaretlenir.       */
/* ------------------------------------------------------------------ */

export const nurseFollowupNotes = pgTable("nurse_followup_notes", {
  id: serial("id").primaryKey(),
  tenantId: integer("tenant_id").notNull().default(DEFAULT_TENANT_ID).references(() => tenants.id),
  appointmentId: integer("appointment_id")
    .notNull()
    .references(() => appointments.id, { onDelete: "cascade" }),
  patientId: integer("patient_id")
    .notNull()
    .references(() => patients.id, { onDelete: "cascade" }),
  nurseId: integer("nurse_id").notNull().references(() => users.id),
  note: text("note"),
  kontrolBitti: boolean("kontrol_bitti").notNull().default(false),
  plannedByRepId: integer("planned_by_rep_id").references(() => users.id),
  plannedAt: timestamp("planned_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  // Not planlandıktan sonra (kilitlendikten sonra) hemşirenin eklediği düzeltme —
  // orijinal notu silmez/değiştirmez, ek olarak durur; temsilciye canlı bildirim gider.
  correctionNote: text("correction_note"),
  correctionAt: timestamp("correction_at"),
  correctionAcknowledgedAt: timestamp("correction_acknowledged_at"),
});

/* ------------------------------------------------------------------ */
/*  Call logs (Astera çağrı merkezi)                                  */
/* ------------------------------------------------------------------ */

export const callLogs = pgTable("call_logs", {
  id: serial("id").primaryKey(),
  tenantId: integer("tenant_id").notNull().default(DEFAULT_TENANT_ID).references(() => tenants.id),
  asteraCallId: text("astera_call_id"),
  patientId: integer("patient_id").references(() => patients.id, {
    onDelete: "set null",
  }),
  phone: varchar("phone", { length: 50 }),
  direction: text("direction").notNull().default("inbound"), // inbound | outbound
  agentExtension: text("agent_extension"),
  agentName: text("agent_name"),
  queueName: text("queue_name"),
  durationSec: integer("duration_sec"),
  callResult: text("call_result"), // görüşüldü | ulaşılamadı | ...
  recordingUrl: text("recording_url"),
  status: text("status").notNull().default("started"), // started | ended
  startedAt: timestamp("started_at"),
  endedAt: timestamp("ended_at"),
  raw: jsonb("raw"),
  // AI: ses→metin + özet (astera transkripsiyon/insight)
  transcript: text("transcript"),
  summary: text("summary"),
  aiStatus: text("ai_status"), // null | pending | done | failed | skipped
  aiProcessedAt: timestamp("ai_processed_at"),
  aiAttempts: integer("ai_attempts").notNull().default(0),
  // STT (ses→metin) hata sınıflandırması — yalnız GÜVENLİ kod (bkz. lib/ai/stt-errors.ts).
  // Provider'ın ham hata metni ASLA buraya yazılmaz. Migration:
  // scripts/migrations/20260806_call_logs_stt_error_code.sql (additive, henüz canlıya uygulanmadı).
  sttErrorCode: varchar("stt_error_code", { length: 40 }),
  // Phase 1.22B: AI lifecycle korelasyon kimliği (canonical). DB default gen_random_uuid();
  // astera upsert INSERT'te dolar, UPDATE'te korunur. DB kolonu STEP1 migration'ında eklendi.
  correlationId: uuid("correlation_id").defaultRandom(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/* ------------------------------------------------------------------ */
/*  Relations                                                         */
/* ------------------------------------------------------------------ */

export const patientsRelations = relations(patients, ({ one, many }) => ({
  representative: one(users, {
    fields: [patients.representativeId],
    references: [users.id],
  }),
  center: one(centers, {
    fields: [patients.centerId],
    references: [centers.id],
  }),
  insurance: one(insurances, {
    fields: [patients.insuranceId],
    references: [insurances.id],
  }),
  appointments: many(appointments),
  interviews: many(interviews),
  reminders: many(reminders),
  recalls: many(recalls),
}));

export const appointmentsRelations = relations(appointments, ({ one }) => ({
  patient: one(patients, {
    fields: [appointments.patientId],
    references: [patients.id],
  }),
  doctor: one(doctors, {
    fields: [appointments.doctorId],
    references: [doctors.id],
  }),
  treatment: one(treatments, {
    fields: [appointments.treatmentId],
    references: [treatments.id],
  }),
  insurance: one(insurances, {
    fields: [appointments.insuranceId],
    references: [insurances.id],
  }),
  center: one(centers, {
    fields: [appointments.centerId],
    references: [centers.id],
  }),
  representative: one(users, {
    fields: [appointments.representativeId],
    references: [users.id],
  }),
}));

export const doctorsRelations = relations(doctors, ({ one, many }) => ({
  branch: one(branches, {
    fields: [doctors.branchId],
    references: [branches.id],
  }),
  center: one(centers, {
    fields: [doctors.centerId],
    references: [centers.id],
  }),
  appointments: many(appointments),
}));

export const treatmentsRelations = relations(treatments, ({ one }) => ({
  branch: one(branches, {
    fields: [treatments.branchId],
    references: [branches.id],
  }),
}));

export const interviewsRelations = relations(interviews, ({ one }) => ({
  patient: one(patients, {
    fields: [interviews.patientId],
    references: [patients.id],
  }),
  representative: one(users, {
    fields: [interviews.representativeId],
    references: [users.id],
  }),
  treatment: one(treatments, {
    fields: [interviews.treatmentId],
    references: [treatments.id],
  }),
}));

export const remindersRelations = relations(reminders, ({ one }) => ({
  patient: one(patients, {
    fields: [reminders.patientId],
    references: [patients.id],
  }),
  representative: one(users, {
    fields: [reminders.representativeId],
    references: [users.id],
  }),
}));

export const recallsRelations = relations(recalls, ({ one }) => ({
  patient: one(patients, {
    fields: [recalls.patientId],
    references: [patients.id],
  }),
  representative: one(users, {
    fields: [recalls.representativeId],
    references: [users.id],
  }),
}));

export const usersRelations = relations(users, ({ one }) => ({
  center: one(centers, {
    fields: [users.centerId],
    references: [centers.id],
  }),
}));

/* ------------------------------------------------------------------ */
/*  Inferred types                                                    */
/* ------------------------------------------------------------------ */

export type Tenant = typeof tenants.$inferSelect;
export type Center = typeof centers.$inferSelect;
export type Branch = typeof branches.$inferSelect;
export type Treatment = typeof treatments.$inferSelect;
export type Insurance = typeof insurances.$inferSelect;
/** Google Ads günlük kampanya metrikleri (Ads Script webhook ile beslenir). */
export const adSpend = pgTable(
  "ad_spend",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id").notNull().default(DEFAULT_TENANT_ID).references(() => tenants.id),
    date: date("date").notNull(),
    campaign: text("campaign").notNull().default("(all)"),
    impressions: integer("impressions").notNull().default(0),
    clicks: integer("clicks").notNull().default(0),
    cost: doublePrecision("cost").notNull().default(0), // hesap para birimi (TRY)
    conversions: doublePrecision("conversions").notNull().default(0),
    source: varchar("source", { length: 24 }).notNull().default("google_ads"),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => ({ uq: unique("ad_spend_date_campaign").on(t.date, t.campaign) }),
);

/** Sanal Zorlu Hasta antrenman sonuçları (AI hakem skoru + geri bildirim). */
export const trainingSessions = pgTable("training_sessions", {
  id: serial("id").primaryKey(),
  tenantId: integer("tenant_id").notNull().default(DEFAULT_TENANT_ID).references(() => tenants.id),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  userName: text("user_name"),
  scenario: varchar("scenario", { length: 32 }).notNull(),
  score: integer("score").notNull().default(0),
  turns: integer("turns").notNull().default(0),
  feedback: jsonb("feedback"),
  transcript: jsonb("transcript"), // tam konuşma geçmişi [{role,text}]
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export type User = typeof users.$inferSelect;
export type Doctor = typeof doctors.$inferSelect;
export type Patient = typeof patients.$inferSelect;
export type Appointment = typeof appointments.$inferSelect;
export type Interview = typeof interviews.$inferSelect;
export type Reminder = typeof reminders.$inferSelect;
export type Recall = typeof recalls.$inferSelect;
export type Inquiry = typeof inquiries.$inferSelect;
export type BotLead = typeof botLeads.$inferSelect;
export type BotOutcome = (typeof botOutcomeEnum.enumValues)[number];
export type TeamMessage = typeof teamMessages.$inferSelect;
export type CancellationDay = typeof cancellationDays.$inferSelect;
export type ActivityLog = typeof activityLogs.$inferSelect;
export type CalendarBlock = typeof calendarBlocks.$inferSelect;
export type AppointmentDayCap = typeof appointmentDayCaps.$inferSelect;
export type NotificationChannel = typeof notificationChannels.$inferSelect;
export type NotificationLog = typeof notificationLog.$inferSelect;
export type NurseFollowupNote = typeof nurseFollowupNotes.$inferSelect;
export type CallLog = typeof callLogs.$inferSelect;


/* ------------------------------------------------------------------ */
/*  Rooms — Gözlem Odası (fiziksel oda doluluk krokisi)               */
/* ------------------------------------------------------------------ */
export const rooms = pgTable("rooms", {
  id: integer("id").primaryKey(),
  name: text("name").notNull(),
  status: text("status").notNull().default("bos"),
  blockedUntil: timestamp("blocked_until", { withTimezone: true }),
  updatedAt: timestamp("updated_at"),
  updatedById: integer("updated_by_id"),
  updatedByName: text("updated_by_name"),
});

export type Role = (typeof roleEnum.enumValues)[number];
export type AppointmentType = (typeof appointmentTypeEnum.enumValues)[number];
export type AppointmentStatus =
  (typeof appointmentStatusEnum.enumValues)[number];
export type PatientType = (typeof patientTypeEnum.enumValues)[number];
export type CallType = (typeof callTypeEnum.enumValues)[number];

/**
 * AI Faz 1 — "Çağrı → Aksiyon" önerileri (versiyonlu). Migration:
 * scripts/migrations/20260803_call_ai_suggestions.sql
 * AI önerisi (raw/normalized) ile süperadminin uyguladığı aksiyon AYRI alanlarda.
 */
export const callAiSuggestions = pgTable("call_ai_suggestions", {
  id: serial("id").primaryKey(),
  tenantId: integer("tenant_id").notNull().default(DEFAULT_TENANT_ID).references(() => tenants.id),
  callLogId: integer("call_log_id").notNull().references(() => callLogs.id, { onDelete: "cascade" }),
  patientId: integer("patient_id").references(() => patients.id, { onDelete: "set null" }),

  generationVersion: integer("generation_version").notNull().default(1),
  generationStatus: varchar("generation_status", { length: 20 }).notNull().default("queued"),
  reviewStatus: varchar("review_status", { length: 20 }).notNull().default("pending"),
  gate: varchar("gate", { length: 16 }),

  // AI çıkarımı (güvenilmez taraf)
  summary: text("summary"),
  detectedLanguage: varchar("detected_language", { length: 8 }),
  treatmentRaw: text("treatment_raw"),
  conversationStatus: varchar("conversation_status", { length: 16 }),
  primaryObjection: varchar("primary_objection", { length: 16 }),
  secondaryObjections: jsonb("secondary_objections"),
  facts: jsonb("facts"),
  aiCandidateAction: jsonb("ai_candidate_action"),
  confidenceOverall: doublePrecision("confidence_overall"),
  confidenceAction: doublePrecision("confidence_action"),
  evidence: jsonb("evidence"),
  reviewFlags: jsonb("review_flags"),
  rawStructuredOutput: jsonb("raw_structured_output"),
  invalidReason: text("invalid_reason"),

  // Politika motoru çıktısı (güvenli)
  treatmentId: integer("treatment_id").references(() => treatments.id),
  normalizedSuggestedAction: jsonb("normalized_suggested_action"),
  policyNotes: jsonb("policy_notes"),

  // Uygulanan gerçek aksiyon (AYRI)
  appliedAction: jsonb("applied_action"),
  appliedEntityType: varchar("applied_entity_type", { length: 20 }),
  appliedEntityId: integer("applied_entity_id"),
  editedBeforeApply: boolean("edited_before_apply").notNull().default(false),
  dismissReason: varchar("dismiss_reason", { length: 32 }),
  dismissNote: text("dismiss_note"),

  // Provenance / ölçüm
  modelProvider: varchar("model_provider", { length: 20 }),
  modelName: varchar("model_name", { length: 60 }),
  promptVersion: varchar("prompt_version", { length: 40 }),
  schemaVersion: varchar("schema_version", { length: 16 }),
  inputTokens: integer("input_tokens"),
  outputTokens: integer("output_tokens"),
  sttSeconds: integer("stt_seconds"),
  estimatedCostUsd: doublePrecision("estimated_cost_usd"),
  latencyMs: integer("latency_ms"),

  // Faz C: üretim/idempotency/retry
  inputHash: varchar("input_hash", { length: 64 }),
  redactionVersion: varchar("redaction_version", { length: 20 }),
  attempts: integer("attempts").notNull().default(0),
  lastErrorCode: varchar("last_error_code", { length: 40 }),
  claimedAt: timestamp("claimed_at"),

  // İnceleme / idempotency / versiyonlama
  reviewedBy: integer("reviewed_by").references(() => users.id),
  reviewedAt: timestamp("reviewed_at"),
  appliedBy: integer("applied_by").references(() => users.id),
  appliedAt: timestamp("applied_at"),
  idempotencyKey: varchar("idempotency_key", { length: 80 }),
  supersededAt: timestamp("superseded_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});
export type CallAiSuggestion = typeof callAiSuggestions.$inferSelect;

/**
 * Phase 1.32 — Persistent AI evidence store. Phase 1.31 EvidenceRecord'un DEĞİŞMEZ (append-only)
 * kalıcı karşılığı: decision → outcome bağını saklar ("model doğru" DEMEZ; association ≠ causality).
 * PII/telefon/isim/transcript YOK. IMMATURE↔MATURED farklı evidence_id → ayrı satır (UPDATE yok, history korunur).
 * Idempotency: unique(tenant_id, evidence_id). Migration: scripts/migrations/20260903_ai_evidence.sql.
 * Runtime OTOMATİK YAZMAZ (yalnız dry-run / gelecekteki adapter). Perf index'leri migration'da (drizzle'da değil).
 */
export const aiEvidence = pgTable("ai_evidence", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  tenantId: integer("tenant_id").notNull(),
  evidenceId: text("evidence_id").notNull(),
  evidenceVersion: varchar("evidence_version", { length: 16 }).notNull(),
  correlationId: text("correlation_id"),
  decisionId: text("decision_id").notNull(),
  signalIds: jsonb("signal_ids").$type<string[]>().notNull().default([]),
  entityType: text("entity_type"),
  entityId: integer("entity_id"),
  predictionAt: timestamp("prediction_at", { withTimezone: true }).notNull(),
  outcomeType: text("outcome_type").notNull(),
  outcomeStatus: text("outcome_status").notNull(),
  outcomeFact: text("outcome_fact"),
  outcomeAt: timestamp("outcome_at", { withTimezone: true }),
  leadTimeMs: bigint("lead_time_ms", { mode: "number" }),
  quality: text("quality").notNull(),
  value: doublePrecision("value"),
  provenance: jsonb("provenance").$type<Record<string, unknown>>().notNull().default({}),
  limitations: jsonb("limitations").$type<string[]>().notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  tenantEvidenceKey: uniqueIndex("ai_evidence_tenant_evidence_key").on(t.tenantId, t.evidenceId),
}));
export type AiEvidence = typeof aiEvidence.$inferSelect;
export type NewAiEvidence = typeof aiEvidence.$inferInsert;

/* ------------------------------------------------------------------ */
/*  Canlı Koç (live coach) — çağrı SIRASINDA gerçek-zamanlı yönlendirme */
/*  call_qa_scores ile aynı 6 boyut: acilis/kesif/deger/itiraz/kapanis/teyit */
/* ------------------------------------------------------------------ */

export const liveCoachSessions = pgTable("live_coach_sessions", {
  id: serial("id").primaryKey(),
  callLogId: integer("call_log_id").references(() => callLogs.id, { onDelete: "set null" }),
  agentName: text("agent_name"),
  source: varchar("source", { length: 32 }),            // 'mac-mini' | 'windows' ...
  status: varchar("status", { length: 16 }).notNull().default("active"), // active | ended
  transcript: text("transcript"),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  endedAt: timestamp("ended_at", { withTimezone: true }),
  tenantId: integer("tenant_id").notNull().default(DEFAULT_TENANT_ID),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const liveCoachCues = pgTable("live_coach_cues", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id").notNull().references(() => liveCoachSessions.id, { onDelete: "cascade" }),
  dimension: varchar("dimension", { length: 16 }),      // acilis|kesif|deger|itiraz|kapanis|teyit
  cueText: text("cue_text").notNull(),
  transcriptChunk: text("transcript_chunk"),
  source: varchar("source", { length: 16 }),            // kural | claude | yerel
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  tenantId: integer("tenant_id").notNull().default(DEFAULT_TENANT_ID),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/* ===== Ingilizce asistan icerik onayi (avrupacerrahi.net EN) ===== */
export const kbStatusEnum = pgEnum("kb_status", ["pending", "approved", "needs_revision"]);
export const kbEntries = pgTable("kb_entries", {
  id: text("id").primaryKey(),
  cond: text("cond"),
  aspect: text("aspect"),
  question: text("question").notNull(),
  answer: text("answer").notNull(),
  origAnswer: text("orig_answer").notNull(),
  variants: jsonb("variants").notNull().default([]),
  keywords: jsonb("keywords").notNull().default([]),
  link: text("link"),
  cta: text("cta"),
  // Hangi dilin asistanına ait (en = İngilizce AcAssistant). Panelde dile göre
  // ayrılır; her dil sorumlusu yalnız kendi dilinin cevaplarını görür/onaylar.
  lang: varchar("lang", { length: 8 }).notNull().default("en"),
  status: kbStatusEnum("status").notNull().default("pending"),
  note: text("note"),
  updatedAt: timestamp("updated_at", { withTimezone: true }),
  updatedBy: text("updated_by"),
});
export type KbEntry = typeof kbEntries.$inferSelect;
