import "server-only";
import { and, asc, desc, eq, gt, gte, ne, ilike, isNull, isNotNull, or, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { appointments, patients, calendarBlocks, users, interviews, treatments } from "@/lib/db/schema";
import type { SessionUser } from "@/lib/auth";
import type { AppointmentType } from "@/lib/db/schema";
import {
  GENITAL_SIGIL_TREATMENT_ID,
  YASIR_DOCTOR_ID,
  YASIR_MAX_KONTROL_PER_HOUR,
  canUseSecondCall,
} from "@/lib/constants";
import { nextChainDate } from "@/lib/holidays";

/** "YYYY-MM-DD" tarihine gün ekler/çıkarır. */
function shiftDate(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

/**
 * Kontrol / seans slot kuralları. Eklenemezse hata mesajı, uygunsa null döner.
 *
 * İki şema vardır (kontrol/seans için):
 *  - YARIM SAAT (:30 × en fazla 4, kontrol+seans BİRLİKTE): Yasir Gözü'nde HER ZAMAN,
 *    ayrıca randevuyu veren kişi TR temsilciyse (canUseSecondCall) TÜM doktorlarda.
 *  - ESKİ (tip başına slot başına 1, seçilen saatte): diğer tüm durumlar. Bu şema
 *    eskiden DB unique index ile korunuyordu; kontrol/seans index'ten çıkarıldığı için
 *    (tüm doktorlarda 3'e izin vermek üzere) tekil kural artık burada uygulanır.
 *
 * Tatil dönüşü ilk gün kuralı yalnızca Yasir için geçerlidir.
 */
export async function checkKontrolSeansRules(
  doctorId: number | null,
  type: AppointmentType,
  date: string,
  time: string,
  bookerId: number | null,
  excludeAppointmentId?: number,
): Promise<string | null> {
  if ((type !== "kontrol" && type !== "seans") || !date || !time) return null;

  const isYasir = doctorId === YASIR_DOCTOR_ID;
  const isTrRep = bookerId != null && canUseSecondCall(bookerId);
  const halfHour = isYasir || isTrRep; // :30 × 3 şeması

  const doctorCond = doctorId != null ? eq(appointments.doctorId, doctorId) : isNull(appointments.doctorId);

  // (1) Tatil dönüşü ilk gün — yalnızca Yasir
  if (isYasir) {
    const prevDay = shiftDate(date, -1);
    const tatil = await db
      .select({ id: calendarBlocks.id })
      .from(calendarBlocks)
      .where(
        and(
          or(eq(calendarBlocks.doctorId, YASIR_DOCTOR_ID), isNull(calendarBlocks.doctorId)),
          eq(calendarBlocks.endDate, prevDay),
          // Yokluk/izin blokları: "tatil" veya "...yok" (ör. "Dr bey yok") — dönüş günü kontrol/seans alınmaz.
          or(ilike(calendarBlocks.reason, "%tatil%"), ilike(calendarBlocks.reason, "%yok%")),
        ),
      )
      .limit(1);
    if (tatil.length > 0) {
      return "Op. Dr. Yasir Gözü tatil dönüşündeki ilk gün kontrol/seans eklenemez.";
    }
  }

  if (halfHour) {
    // (2) Yalnızca saat başlarının yarımında (XX:30)
    if (time.slice(3) !== "30") {
      return isYasir
        ? "Op. Dr. Yasir Gözü için kontrol ve seans yalnızca saatlerin yarımında (ör. 10:30) verilebilir."
        : "Kontrol ve seans yalnızca saatlerin yarımında (ör. 10:30) verilebilir.";
    }
    // (3) Aynı :30 saatine en fazla 4 (kontrol + seans BİRLİKTE, doktor bazında)
    if (doctorId != null) {
      const rows = await db
        .select({ id: appointments.id, time: appointments.time })
        .from(appointments)
        .where(
          and(
            doctorCond,
            or(eq(appointments.type, "kontrol"), eq(appointments.type, "seans")),
            eq(appointments.date, date),
            ne(appointments.status, "iptal"), // iptal edilenler limite sayılmaz
            excludeAppointmentId ? ne(appointments.id, excludeAppointmentId) : undefined,
          ),
        );
      const sameSlot = rows.filter((r) => r.time === time).length;
      if (sameSlot >= YASIR_MAX_KONTROL_PER_HOUR) {
        return `${time} saatine en fazla ${YASIR_MAX_KONTROL_PER_HOUR} kontrol/seans eklenebilir.`;
      }
    }
    return null;
  }

  // ESKİ ŞEMA: aynı doktor+tarih+saat+tip için tek kayıt (DB index'in bıraktığı boşluğu doldurur).
  if (doctorId != null) {
    const dup = await db
      .select({ id: appointments.id })
      .from(appointments)
      .where(
        and(
          doctorCond,
          eq(appointments.type, type),
          eq(appointments.date, date),
          eq(appointments.time, time),
          ne(appointments.status, "iptal"),
          excludeAppointmentId ? ne(appointments.id, excludeAppointmentId) : undefined,
        ),
      )
      .limit(1);
    if (dup.length > 0) {
      return "Bu saat dolu görünüyor, başka bir slot seçin.";
    }
  }

  return null;
}

/**
 * Kontrol randevusunda tanı otomatik: hastanın en son operasyonundaki tanı(lar).
 * Operasyon yoksa null döner (form tanısı kullanılır).
 */
/**
 * Bu tedavi "Kıl Dönmesi" mi? (ad bazlı, büyük/küçük harf duyarsız — ör. "Ameliyatsız
 * Kıl Dönmesi Tedavisi" de eşleşir). Hemşire işlemlerinde Kıl Dönmesi KONTROL, diğer
 * tüm tanılar SEANS olarak işlenir.
 */
export async function isKilDonmesiTreatment(treatmentId: number | null): Promise<boolean> {
  if (!treatmentId) return false;
  const [t] = await db
    .select({ name: treatments.name })
    .from(treatments)
    .where(eq(treatments.id, treatmentId))
    .limit(1);
  return !!t?.name && t.name.toLowerCase().includes("kıl dönmesi");
}

export async function resolveKontrolDiagnosis(
  patientId: number,
): Promise<{ treatmentId: number | null; treatmentId2: number | null } | null> {
  const [op] = await db
    .select({ t1: appointments.treatmentId, t2: appointments.treatmentId2 })
    .from(appointments)
    .where(and(eq(appointments.patientId, patientId), eq(appointments.type, "operasyon")))
    .orderBy(desc(appointments.date), desc(appointments.id))
    .limit(1);
  if (!op) return null;
  return { treatmentId: op.t1 ?? null, treatmentId2: op.t2 ?? null };
}

/**
 * 90 gün temsilci atama kuralı:
 * - randevu / operasyon: hasta kaydı 90 günden yeniyse kaydı AÇAN temsilciye atanır.
 * - kontrol / seans: her zaman o an giriş yapan kişiye atanır.
 */
export async function resolveRepresentative(
  session: SessionUser,
  patientId: number,
  type: AppointmentType,
): Promise<number> {
  if (type !== "randevu" && type !== "operasyon") return session.id;

  // OPERASYON → randevuyu (muayeneyi) yapan TEMSİLCİye otomatik gider; vezne/admin
  // (Vezne A/Vezne B/Asistan) masada operasyonu girse bile kredi temsilcide kalır.
  // Hastanın en son iptal olmayan randevusunu açan temsilci alınır (çifte randevuda
  // en güncel muayeneyi yapan). Temsilci randevusu yoksa aşağıdaki genel kurala düşer.
  if (type === "operasyon") {
    const [rr] = await db
      .select({ repId: appointments.representativeId })
      .from(appointments)
      .innerJoin(users, eq(users.id, appointments.representativeId))
      .where(
        and(
          eq(appointments.patientId, patientId),
          eq(appointments.type, "randevu"),
          ne(appointments.status, "iptal"),
          eq(users.role, "temsilci"),
        ),
      )
      .orderBy(desc(appointments.date), desc(appointments.createdAt))
      .limit(1);
    if (rr?.repId) return rr.repId;
  }

  // ERTELEME TESPİTİ: Aynı hastaya, aynı tipte, BUGÜN (İstanbul) iptal edilmiş bir
  // randevu varsa bu bir tarih/saat değişikliğidir (iptal et + yeni aç). Bu durumda
  // yeni randevu ORİJİNAL temsilcide kalır (zincirdeki en eski oluşturulan kayıt) —
  // ertelemeyi yapan (ör. o an nöbetçi/gündüzçü) temsilci OLMAZ.
  const [resch] = await db
    .select({ repId: appointments.representativeId })
    .from(appointments)
    .where(
      and(
        eq(appointments.patientId, patientId),
        eq(appointments.type, type),
        eq(appointments.status, "iptal"),
        isNotNull(appointments.representativeId),
        gte(
          appointments.cancelledAt,
          sql`(now() at time zone 'Europe/Istanbul')::date`,
        ),
      ),
    )
    .orderBy(asc(appointments.createdAt))
    .limit(1);
  if (resch?.repId) return resch.repId;

  // Normal 90 gün kuralı: hasta kaydından sonraki 90 gün → orijinal temsilci
  const [pt] = await db
    .select({ createdAt: patients.createdAt, repId: patients.representativeId })
    .from(patients)
    .where(eq(patients.id, patientId));
  if (!pt || !pt.repId) return session.id;
  const ageDays = (Date.now() - new Date(pt.createdAt).getTime()) / 86_400_000;
  if (ageDays > 90) return session.id;
  // Çifte-kredi kapısı: kaydeden temsilcinin (A) bu hastaya son TEMAS görüşmesi
  // "ulaşılamadı" ise A çifte-kredi DIŞI → kredi randevuyu fiilen verene (session) gider.
  // "bilgi verildi" veya kayıt yoksa A kalır (90-gün sahipliği).
  const [cr] = await db
    .select({ contactResult: interviews.contactResult })
    .from(interviews)
    .where(
      and(
        eq(interviews.patientId, patientId),
        eq(interviews.representativeId, pt.repId),
        isNotNull(interviews.contactResult),
      ),
    )
    .orderBy(desc(interviews.createdAt))
    .limit(1);
  if (canUseSecondCall(pt.repId) && cr?.contactResult === "ulasilamadi") return session.id;
  return pt.repId;
}

/**
 * Genital Siğil operasyonu "Geldi" işaretlenince, +30 gün sonrasına (Pazar/tatil kuralına
 * göre ayarlanmış) otomatik bir kontrol operasyonu oluşturur. Çift kayıt engellenir.
 */
export async function chainGenitalOpIfNeeded(appointmentId: number): Promise<void> {
  const [appt] = await db
    .select({
      patientId: appointments.patientId,
      type: appointments.type,
      status: appointments.status,
      treatmentId: appointments.treatmentId,
      treatmentId2: appointments.treatmentId2,
      date: appointments.date,
      time: appointments.time,
      doctorId: appointments.doctorId,
      insuranceId: appointments.insuranceId,
      representativeId: appointments.representativeId,
      centerId: appointments.centerId,
    })
    .from(appointments)
    .where(eq(appointments.id, appointmentId));

  if (!appt || appt.type !== "operasyon" || appt.status !== "geldi") return;
  const isGenital =
    appt.treatmentId === GENITAL_SIGIL_TREATMENT_ID ||
    appt.treatmentId2 === GENITAL_SIGIL_TREATMENT_ID;
  if (!isGenital) return;

  // Bu operasyondan sonrasına daha önce otomatik operasyon eklenmişse tekrar ekleme
  const existing = await db
    .select({ id: appointments.id })
    .from(appointments)
    .where(
      and(
        eq(appointments.patientId, appt.patientId),
        eq(appointments.type, "operasyon"),
        eq(appointments.autoCreated, true),
        gt(appointments.date, appt.date),
      ),
    )
    .limit(1);
  if (existing.length > 0) return;

  const nextDate = nextChainDate(appt.date, 30);
  await db.insert(appointments).values({
    patientId: appt.patientId,
    doctorId: appt.doctorId,
    date: nextDate,
    time: appt.time || "09:00",
    type: "operasyon",
    treatmentId: appt.treatmentId,
    treatmentId2: appt.treatmentId2,
    insuranceId: appt.insuranceId,
    representativeId: appt.representativeId,
    centerId: appt.centerId,
    status: "bekliyor",
    autoCreated: true,
    createdAt: sql`timezone('Europe/Istanbul', now())`,
    note: "Otomatik oluşturuldu: Genital Siğil kontrol operasyonu (+30 gün, Pazar/resmi tatil kuralına göre ayarlandı).",
  });
}
