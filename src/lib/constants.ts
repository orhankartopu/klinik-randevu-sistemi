import type {
  AppointmentType,
  AppointmentStatus,
  Role,
} from "@/lib/db/schema";

/* ------------------------------------------------------------------ */
/*  Randevu tipi                                                      */
/* ------------------------------------------------------------------ */

export const APPOINTMENT_TYPE_LABELS: Record<AppointmentType, string> = {
  randevu: "Randevu",
  kontrol: "Kontrol",
  seans: "Seans",
  operasyon: "Operasyon",
};

/** Tailwind sınıfları (rozet) — eski sistemdeki renklere yakın */
export const APPOINTMENT_TYPE_BADGE: Record<AppointmentType, string> = {
  randevu: "bg-teal-100 text-teal-700 ring-teal-600/20",
  kontrol: "bg-amber-100 text-amber-700 ring-amber-600/20",
  seans: "bg-indigo-100 text-indigo-700 ring-indigo-600/20",
  operasyon: "bg-rose-100 text-rose-700 ring-rose-600/20",
};

/* ------------------------------------------------------------------ */
/*  Randevu durumu                                                    */
/* ------------------------------------------------------------------ */

export const APPOINTMENT_STATUS_LABELS: Record<AppointmentStatus, string> = {
  bekliyor: "Bekliyor",
  geldi: "Geldi",
  ulasilamadi: "Ulaşılamadı",
  gelmedi: "Gelmedi",
  iptal: "İptal",
};

export const APPOINTMENT_STATUS_DOT: Record<AppointmentStatus, string> = {
  bekliyor: "bg-slate-400",
  geldi: "bg-emerald-500",
  ulasilamadi: "bg-amber-500",
  gelmedi: "bg-rose-500",
  iptal: "bg-slate-500",
};

export const APPOINTMENT_STATUS_TEXT: Record<AppointmentStatus, string> = {
  bekliyor: "text-slate-500",
  geldi: "text-emerald-600",
  ulasilamadi: "text-amber-600",
  gelmedi: "text-rose-600",
  iptal: "text-slate-500",
};

/* ------------------------------------------------------------------ */
/*  Roller                                                            */
/* ------------------------------------------------------------------ */

export const ROLE_LABELS: Record<Role, string> = {
  superadmin: "Süper Admin",
  admin: "Yönetici",
  temsilci: "Müşteri Temsilcisi",
  doktor: "Doktor",
  vezne: "Vezne",
  hemsire: "Hemşire",
};

/**
 * Yönetici düzeyi roller. Superadmin, admin'in TÜM yetkilerine sahiptir
 * (üstüne ileride eklenecek özel yetkiler). Kod içindeki tüm "admin"
 * kontrolleri bunun üzerinden yapılır ki superadmin her yerde admin sayılsın.
 */
export const ADMIN_ROLES: Role[] = ["admin", "superadmin"];
export function isAdmin(role: Role): boolean {
  return ADMIN_ROLES.includes(role);
}

/** Randevu "geldi/gelmedi" durumunu yalnızca bu roller değiştirebilir. */
export const ATTENDANCE_ROLES: Role[] = ["vezne", "admin", "superadmin"];

/**
 * Rolün randevuya atayabileceği durumlar.
 * - Vezne/Yönetici: tüm durumlar (geldi/gelmedi dahil).
 * - Temsilci: yalnızca "Bekliyor" ve "Ulaşılamadı" (geldi/gelmedi giremez; iptali ayrı buton yapar).
 * - Diğerleri (hemşire/doktor): durum değiştiremez.
 */
export function allowedStatusesFor(role: Role): AppointmentStatus[] {
  if (isAdmin(role) || role === "vezne") {
    return ["bekliyor", "geldi", "ulasilamadi", "gelmedi", "iptal"];
  }
  if (role === "temsilci") {
    return ["bekliyor", "ulasilamadi"];
  }
  return [];
}

/** Kayıt silme yetkisi (temsilci silemez; yalnızca vezne/yönetici/superadmin). */
export function canDelete(role: Role): boolean {
  return isAdmin(role) || role === "vezne";
}

/** Operasyonda ikinci tanı ekleme yetkisi (yalnızca vezne/yönetici/superadmin). */
export function canSecondDiagnosis(role: Role): boolean {
  return isAdmin(role) || role === "vezne";
}

/** Randevu/operasyon/kontrol/seans girerken temsilci seçebilme (vezne/yönetici/superadmin). */
export function canPickRepresentative(role: Role): boolean {
  return isAdmin(role) || role === "vezne";
}

/** Genital Siğil tedavisi id — 30 günlük otomatik kontrol operasyonu zinciri için. */
export const GENITAL_SIGIL_TREATMENT_ID = 86;

/** Talep dil/segmentleri — gelen formların yönlendirilmesi için. */
export const INQUIRY_SEGMENTS: { code: string; label: string }[] = [
  { code: "TR", label: "Türkçe" },
  { code: "AR", label: "Arapça" },
  { code: "EN", label: "İngilizce" },
  { code: "FR", label: "Fransızca" },
  { code: "FAR", label: "Farsça" },
  { code: "AZ", label: "Azerice" },
  { code: "GR", label: "Yunanca" },
  { code: "IT", label: "İtalyanca" },
  { code: "RS", label: "Sırpça" },
  { code: "RU", label: "Rusça" },
  { code: "RO", label: "Rumence" },
  { code: "BG", label: "Bulgarca" },
  { code: "ES", label: "İspanyolca" },
];
export const SEGMENT_LABELS: Record<string, string> = Object.fromEntries(
  INQUIRY_SEGMENTS.map((s) => [s.code, s.label]),
);

/** Op. Dr. Yasir Gözü doktor id — özel kontrol kuralları için. */
export const YASIR_DOCTOR_ID = 16;

/**
 * Tani/tedavi secilmeden randevu kaydedilirse dusen varsayilan tedavi ("Genel Cerrahi").
 * Amac: hicbir randevu bos tanili kalmasin (2026-08-05, kullanici karari) - formda
 * zorunlu kilip engellemek yerine sessizce bu deger atanir.
 */
export const DEFAULT_TREATMENT_ID = 44; // "Genel Cerrahi"

/** Bir :30 slotuna izin verilen en fazla kontrol+seans (Yasir her zaman; TR temsilci tüm doktorlar). */
export const YASIR_MAX_KONTROL_PER_HOUR = 4;

/**
 * Salt-okunur roller: sistemi yalnızca görüntüler, hiçbir kayıt oluşturamaz/
 * düzenleyemez/silemez. Hemşire bu gruba dahildir.
 */
export const SERVICE_TIME_USER_IDS: number[] = [26]; // Asistan (asistan) — Süre Takibi

/** Süre Takibi'nde kimin hangi randevu tiplerini işaretleyebileceği: yönetici hepsi, Asistan sadece muayene, hemşire kontrol/seans/operasyon. */
export function serviceTimeTypesFor(userId: number, role: Role): string[] {
  if (isAdmin(role)) return ["randevu", "kontrol", "seans", "operasyon"];
  if (SERVICE_TIME_USER_IDS.includes(userId)) return ["randevu"];
  if (role === "hemsire") return ["kontrol", "seans", "operasyon"];
  return [];
}

export const READONLY_ROLES: Role[] = ["hemsire"];

/** Rolün yazma (ekle/düzenle/sil) yetkisi var mı? */
export function canWrite(role: Role): boolean {
  return !READONLY_ROLES.includes(role);
}

/**
 * Salt-okunur rolde olup istisnai olarak randevu ekleme + hasta isim/telefon
 * düzenleme yetkisi verilen kullanıcılar (kullanıcı id bazlı, role değil).
 * Sorumlu hemşire (hemşire, id 900003) — 2026-08-04. Diğer tüm yazma işlemleri
 * (görüşme/hatırlatma/tekrar-ara ekleme, randevu düzenleme/silme vb.) bu
 * istisnanın KAPSAMI DIŞINDA — hâlâ salt-okunur.
 */
export const LIMITED_WRITE_USER_IDS = new Set<number>([900003]);

export function hasLimitedWriteAccess(userId: number): boolean {
  return LIMITED_WRITE_USER_IDS.has(userId);
}

/**
 * Kullanici bazli ozel bildirim sesi (kisisellestirme). Eslesme yoksa varsayilan
 * kullanilir. Temsilci G (id 43) - 2026-08-05, kendi istegiyle: randevu tipi ozel
 * (kedi sesi), kontrol/seans/operasyon + gelen talep icin Nokia zil sesi.
 */
type SoundOverride = {
  appointment?: string; // kontrol/seans/operasyon (randevu-disi randevu tipleri)
  appointmentByType?: Partial<Record<string, string>>; // belirli randevu tipine ozel
  request?: string;
};
const NOTIFICATION_SOUND_OVERRIDES: Record<number, SoundOverride> = {
  43: {
    appointment: "/sounds/custom-notification.wav",
    appointmentByType: { randevu: "/sounds/custom-randevu.wav" },
    request: "/sounds/custom-notification.wav",
  },
};
const DEFAULT_NOTIFICATION_SOUNDS = {
  appointment: "/sounds/appointment-ding.wav",
  request: "/sounds/request-chime.wav",
};
/** Randevu/işlem bildirimi — tip'e göre (örn. yalnız 'randevu') özel ses seçilebilir. */
export function getAppointmentSound(userId: number | undefined, type: string): string {
  const o = userId ? NOTIFICATION_SOUND_OVERRIDES[userId] : undefined;
  if (o?.appointmentByType?.[type]) return o.appointmentByType[type]!;
  return o?.appointment ?? DEFAULT_NOTIFICATION_SOUNDS.appointment;
}
/** Gelen talep bildirimi sesi. */
export function getRequestSound(userId: number | undefined): string {
  const o = userId ? NOTIFICATION_SOUND_OVERRIDES[userId] : undefined;
  return o?.request ?? DEFAULT_NOTIFICATION_SOUNDS.request;
}

/**
 * Merkez filtresi KAPALI — tek-merkez operasyon. Tüm roller tüm hastaları/randevuları görür.
 * (İleride çok-merkez gerekirse burada role göre kısıtlanabilir.)
 */
export function seesAllCenters(_role: Role): boolean {
  return true;
}

/* ------------------------------------------------------------------ */
/*  Çağrı / kaynak tipi                                               */
/* ------------------------------------------------------------------ */

export const CALL_TYPE_LABELS: Record<string, string> = {
  web: "İnfo",
  telefon: "Telefon",
  whatsapp: "WhatsApp",
  doktor_sitesi: "Doktor Sitesi",
  sosyal_medya: "Sosyal Medya",
};

export const PATIENT_TYPE_LABELS: Record<string, string> = {
  turk: "Türk",
  yabanci: "Yabancı",
};

/* ------------------------------------------------------------------ */
/*  Türkiye illeri                                                    */
/* ------------------------------------------------------------------ */

export const TR_CITIES = [
  "ADANA", "ADIYAMAN", "AFYONKARAHİSAR", "AĞRI", "AKSARAY", "AMASYA",
  "ANKARA", "ANTALYA", "ARDAHAN", "ARTVİN", "AYDIN", "BALIKESİR",
  "BARTIN", "BATMAN", "BAYBURT", "BİLECİK", "BİNGÖL", "BİTLİS",
  "BOLU", "BURDUR", "BURSA", "ÇANAKKALE", "ÇANKIRI", "ÇORUM",
  "DENİZLİ", "DİYARBAKIR", "DÜZCE", "EDİRNE", "ELAZIĞ", "ERZİNCAN",
  "ERZURUM", "ESKİŞEHİR", "GAZİANTEP", "GİRESUN", "GÜMÜŞHANE",
  "HAKKARİ", "HATAY", "IĞDIR", "ISPARTA", "İSTANBUL", "İZMİR",
  "KAHRAMANMARAŞ", "KARABÜK", "KARAMAN", "KARS", "KASTAMONU",
  "KAYSERİ", "KİLİS", "KIRIKKALE", "KIRKLARELİ", "KIRŞEHİR",
  "KOCAELİ", "KONYA", "KÜTAHYA", "MALATYA", "MANİSA", "MARDİN",
  "MERSİN", "MUĞLA", "MUŞ", "NEVŞEHİR", "NİĞDE", "ORDU", "OSMANİYE",
  "RİZE", "SAKARYA", "SAMSUN", "SİİRT", "SİNOP", "SİVAS",
  "ŞANLIURFA", "ŞIRNAK", "TEKİRDAĞ", "TOKAT", "TRABZON", "TUNCELİ",
  "UŞAK", "VAN", "YALOVA", "YOZGAT", "ZONGULDAK",
] as const;

/* ------------------------------------------------------------------ */
/*  Ülkeler (yabancı hasta için — Türkçe)                            */
/* ------------------------------------------------------------------ */

export const COUNTRIES = [
  "Afganistan", "Almanya", "Amerika Birleşik Devletleri", "Andorra", "Angola",
  "Antigua ve Barbuda", "Arjantin", "Arnavutluk", "Avustralya", "Avusturya",
  "Azerbaycan", "Bahamalar", "Bahreyn", "Bangladeş", "Barbados", "Belçika",
  "Belize", "Benin", "Beyaz Rusya", "Bhutan", "Birleşik Arap Emirlikleri",
  "Birleşik Krallık", "Bolivya", "Bosna-Hersek", "Botsvana", "Brezilya",
  "Brunei", "Bulgaristan", "Burkina Faso", "Burundi", "Cape Verde",
  "Cezayir", "Cibuti", "Çad", "Çekya", "Çin", "Danimarka", "Doğu Timor",
  "Dominik Cumhuriyeti", "Dominika", "Ekvador", "Ekvator Ginesi",
  "El Salvador", "Endonezya", "Eritre", "Ermenistan", "Estonya", "Esvatini",
  "Etiyopya", "Fas", "Fiji", "Fildişi Sahili", "Filipinler", "Filistin",
  "Finlandiya", "Fransa", "Gabon", "Gambiya", "Gana", "Gine", "Gine-Bissau",
  "Granada", "Guatemala", "Guyana", "Güney Afrika", "Güney Kore",
  "Güney Sudan", "Gürcistan", "Haiti", "Hindistan", "Hırvatistan",
  "Hollanda", "Honduras", "Irak", "İran", "İrlanda", "İspanya", "İsrail",
  "İsveç", "İsviçre", "İtalya", "İzlanda", "Jamaika", "Japonya", "Kamboçya",
  "Kamerun", "Kanada", "Karadağ", "Katar", "Kazakistan", "Kenya", "Kıbrıs",
  "Kırgızistan", "Kiribati", "Kolombiya", "Komorlar", "Kongo",
  "Kongo Demokratik Cumhuriyeti", "Kosta Rika", "Kosova", "Kuveyt",
  "Kuzey Kore", "Kuzey Makedonya", "Küba", "Laos", "Lesotho", "Letonya",
  "Liberya", "Libya", "Lihtenştayn", "Litvanya", "Lübnan", "Lüksemburg",
  "Macaristan", "Madagaskar", "Malavi", "Maldivler", "Malezya", "Mali",
  "Malta", "Marshall Adaları", "Meksika", "Mısır", "Mikronezya", "Moğolistan",
  "Moldova", "Monako", "Moritanya", "Mauritius", "Mozambik", "Myanmar",
  "Namibya", "Nauru", "Nepal", "Nijer", "Nijerya", "Nikaragua", "Norveç",
  "Orta Afrika Cumhuriyeti", "Özbekistan", "Pakistan", "Palau", "Panama",
  "Papua Yeni Gine", "Paraguay", "Peru", "Polonya", "Portekiz", "Romanya",
  "Ruanda", "Rusya", "Saint Kitts ve Nevis", "Saint Lucia",
  "Saint Vincent ve Grenadinler", "Samoa", "San Marino",
  "Sao Tome ve Principe", "Senegal", "Seyşeller", "Sırbistan", "Sierra Leone",
  "Singapur", "Slovakya", "Slovenya", "Solomon Adaları", "Somali", "Sri Lanka",
  "Sudan", "Suriye", "Suudi Arabistan", "Şili", "Tacikistan", "Tanzanya",
  "Tayland", "Tayvan", "Togo", "Tonga", "Trinidad ve Tobago", "Tunus",
  "Türkiye", "Türkmenistan", "Tuvalu", "Uganda", "Ukrayna", "Umman",
  "Ürdün", "Uruguay", "Vanuatu", "Vatikan", "Venezuela", "Vietnam", "Yemen",
  "Yeni Zelanda", "Yunanistan", "Zambiya", "Zimbabve",
] as const;


/* ---- Gözlem Odası yetkileri ---- */
/** Odaları dolu/boş yapabilen ÖZEL kullanıcılar (rolden bağımsız). 900003 = Sorumlu hemşire (sorumlu hemşire). */
export const ROOM_MANAGER_USER_IDS = new Set<number>([900003]);
/** Gözlem Odası sayfasını GÖREBİLENLER: süperadmin + yönetici + vezne + oda yetkili hemşire. */
export function canViewRooms(role: Role, userId: number): boolean {
  return role === "superadmin" || role === "admin" || role === "vezne" || ROOM_MANAGER_USER_IDS.has(userId);
}
/** Odaları DEĞİŞTİREBİLENLER: süperadmin + oda yetkili hemşire (Sorumlu hemşire). */
export function canManageRooms(role: Role, userId: number): boolean {
  return role === "superadmin" || ROOM_MANAGER_USER_IDS.has(userId);
}

/* ---- 2. Arama (Türk çağrı merkezi) yetkileri ---- */
/** 2. Arama kuyruğunu KULLANAN (arama yapan) temsilciler: Temsilci B, Temsilci A, Temsilci C, Temsilci D. */
export const SECOND_CALL_REP_IDS = new Set<number>([1051, 22, 1105, 24]);
/** 2. Arama kuyruğunu kullanabilen (arama yapabilen) kişi mi? */
export function canUseSecondCall(userId: number): boolean {
  return SECOND_CALL_REP_IDS.has(userId);
}

/* ---- Mükerrer Takip paneli yetkileri ---- */
/** Mükerrer telefon raporu panelini görebilen ÖZEL kullanıcılar. 44=Temsilci J, 35=Vezne B. */
export const DUP_REPORT_USER_IDS = new Set<number>([44, 35]);
/** Mükerrer Takip sayfasını GÖREBİLENLER: yalnız süperadmin + Temsilci J + Vezne B. */
export function canViewDupReport(role: Role, userId: number): boolean {
  return isAdmin(role) || DUP_REPORT_USER_IDS.has(userId);
}

/* ---- AI Suistimal Denetimi paneli yetkileri (aynı kitle) ---- */
/** Suistimal Denetimi panelini görebilen/çalıştırabilen: süperadmin + Temsilci J + Vezne B. */
export function canViewAbuseAudit(role: Role, userId: number): boolean {
  return isAdmin(role) || DUP_REPORT_USER_IDS.has(userId);
}
