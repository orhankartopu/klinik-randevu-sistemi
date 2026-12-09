"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { and, eq, ne, desc, sql, inArray } from "drizzle-orm";
import { tenantWhere } from "@/lib/tenant";

/** Kayıt zamanı: TR duvar-saati (naive), içe aktarılan kayıtlarla tutarlı gösterim için. */
const TR_NOW = sql`timezone('Europe/Istanbul', now())`;
import { db } from "@/lib/db";
import {
  patients,
  appointments,
  interviews,
  recalls,
  inquiries,
  insurances,
  users,
} from "@/lib/db/schema";
import { requireWriter, requireWriterOrLimited, requireHemsireOrAdmin } from "@/lib/auth";
import { logActivity, changeSummary } from "@/lib/log";
import { nurseFollowupSlots } from "@/lib/holidays";
import { publishNtfy, MUKERRER_TOPIC } from "@/lib/ntfy";
import { getActiveBlock } from "@/lib/data/settings";
import { getActiveDayCap, countBookedForDay, getActiveHourWindow } from "@/lib/data/day-caps";
import { canDelete, canSecondDiagnosis, canPickRepresentative, DEFAULT_TREATMENT_ID } from "@/lib/constants";
import {
  resolveKontrolDiagnosis,
  resolveRepresentative,
  checkKontrolSeansRules,
  isKilDonmesiTreatment,
} from "@/lib/appointment-rules";
import { shiftBlockReason } from "@/lib/data/shift";

type PatientType = "turk" | "yabanci";
type CallType = "web" | "telefon" | "whatsapp";

export type PatientFormState = { error?: string };

/**
 * Telefonla mevcut hasta kontrolü — kayıt formunda anlık mükerrer uyarısı için.
 * Son 10 haneye göre eşleştirir (0/+90/boşluk gibi format farklarına dayanıklı).
 */
export async function checkPatientByPhone(phone: string) {
  await requireWriter();
  const digits = (phone || "").replace(/\D/g, "");
  if (digits.length < 10) return { found: false as const };
  const last10 = digits.slice(-10);
  const [p] = await db
    .select({ id: patients.id, fullName: patients.fullName, phone: patients.phone })
    .from(patients)
    .where(
      sql`right(regexp_replace(coalesce(${patients.phone}, ''), '[^0-9]', '', 'g'), 10) = ${last10}`,
    )
    .limit(1);
  return p
    ? { found: true as const, id: p.id, fullName: p.fullName, phone: p.phone }
    : { found: false as const };
}

export async function createPatient(
  _prev: PatientFormState,
  formData: FormData,
): Promise<PatientFormState> {
  const session = await requireWriter();
  const shiftErr = await shiftBlockReason(session);
  if (shiftErr) return { error: shiftErr };

  const fullName = String(formData.get("fullName") ?? "").trim();
  const phone = String(formData.get("phone") ?? "").trim();
  const city = String(formData.get("city") ?? "").trim();
  const country = String(formData.get("country") ?? "").trim();
  const insuranceId = formData.get("insuranceId")
    ? Number(formData.get("insuranceId"))
    : null;

  const patientType = (String(formData.get("patientType") ?? "turk") ||
    "turk") as PatientType;

  // Yönetim kuralı: ad soyad, cep telefonu, il ve sigorta zorunlu
  if (!fullName || !phone) {
    return { error: "Ad soyad ve cep telefonu zorunludur." };
  }
  if (patientType === "turk" && !city) {
    return { error: "İl seçimi zorunludur." };
  }
  if (patientType === "yabanci" && !country) {
    return { error: "Ülke bilgisi zorunludur." };
  }
  if (!insuranceId) {
    return { error: "Sigorta türü zorunludur." };
  }
  const callType = (String(formData.get("callType") ?? "telefon") ||
    "telefon") as CallType;

  // MÜKERRER TELEFON — SERT BLOK: aynı numaradan (son 10 hane) ikinci kayıt açılamaz.
  const last10 = phone.replace(/\D/g, "").slice(-10);
  if (last10.length === 10) {
    const [dup] = await db
      .select({ id: patients.id, fullName: patients.fullName })
      .from(patients)
      .where(
        and(
          sql`right(regexp_replace(coalesce(${patients.phone}, ''), '[^0-9]', '', 'g'), 10) = ${last10}`,
          tenantWhere(patients, session),
        ),
      )
      .limit(1);
    if (dup) {
      // Mükerrer DENEMESİ: kalıcı log + süperadmine anında yüksek-öncelikli push.
      // Her ikisi de best-effort — başarısız olsa da blok mesajı yine döner.
      try {
        await db.execute(sql`
          INSERT INTO dup_block_attempts (rep_id, rep_name, phone, existing_patient_id, existing_name)
          VALUES (${session.id}, ${session.name}, ${phone}, ${dup.id}, ${dup.fullName})
        `);
      } catch {
        /* log yazılamazsa akışı bozma */
      }
      await publishNtfy(MUKERRER_TOPIC, {
        title: "⛔ Mükerrer kayıt denemesi",
        message:
          `${session.name}, ${phone} numarasını İKİNCİ KEZ açmaya çalıştı (engellendi).\n` +
          `Mevcut hasta: ${dup.fullName} (#${dup.id})`,
        priority: 5,
        tags: ["no_entry", "rotating_light"],
      });
      return {
        error: `Bu telefon zaten kayıtlı: ${dup.fullName} (#${dup.id}). Aynı numaradan ikinci kayıt açılamaz — mevcut hastaya gidin.`,
      };
    }
  }

  const [row] = await db
    .insert(patients)
    .values({
      fullName,
      phone,
      patientType,
      callType,
      tcNo: String(formData.get("tcNo") ?? "").trim() || null,
      phone2: String(formData.get("phone2") ?? "").trim() || null,
      email: String(formData.get("email") ?? "").trim() || null,
      city: city || null,
      country: patientType === "yabanci" ? country || null : "Türkiye",
      insuranceId,
      note: String(formData.get("note") ?? "").trim() || null,
      representativeId: session.id,
      centerId: session.centerId,
      tenantId: session.tenantId,
      createdAt: TR_NOW,
    })
    .returning();

  await logActivity(session, row.id, "hasta_ekle", "Hasta kaydı oluşturuldu");
  // Talepten geldiyse ilgili talebi "randevu" (işlendi) olarak kapat
  const inquiryId = formData.get("inquiryId") ? Number(formData.get("inquiryId")) : null;
  if (inquiryId) {
    await db.update(inquiries).set({ status: "randevu" }).where(and(eq(inquiries.id, inquiryId), tenantWhere(inquiries, session)));
    revalidatePath("/mesajlar");
  }
  revalidatePath("/hastalar");
  // ?yeni=1 → detay sayfasında "görüşme girmeden çıkma" uyarısını tetikler
  redirect(`/hastalar/${row.id}?yeni=1`);
}

/**
 * Yalnızca ad soyad + telefon günceller (LIMITED_WRITE_USER_IDS için kısıtlı mini-form).
 * Diğer hasta alanlarına (sigorta, il, not vb.) dokunmaz — updatePatient'ten farklı
 * olarak requireWriterOrLimited() kullanır.
 */
export async function updatePatientNamePhone(patientId: number, formData: FormData) {
  const session = await requireWriterOrLimited();
  const shiftErr = await shiftBlockReason(session);
  if (shiftErr) return { error: shiftErr };

  const fullName = String(formData.get("fullName") ?? "").trim();
  const phone = String(formData.get("phone") ?? "").trim();
  if (!fullName || !phone) {
    return { error: "Ad soyad ve cep telefonu zorunludur." };
  }

  const [before] = await db.select().from(patients).where(and(eq(patients.id, patientId), tenantWhere(patients, session)));
  if (!before) return { error: "Hasta bulunamadı." };

  await db.update(patients).set({ fullName, phone }).where(and(eq(patients.id, patientId), tenantWhere(patients, session)));

  const diff = changeSummary([
    { label: "Ad Soyad", from: before.fullName, to: fullName },
    { label: "Telefon", from: before.phone, to: phone },
  ]);
  await logActivity(session, patientId, "hasta_guncelle", diff || "Ad/telefon güncellendi");

  revalidatePath(`/hastalar/${patientId}`);
  return { success: true };
}

export async function updatePatient(patientId: number, formData: FormData) {
  const session = await requireWriter();
  const shiftErr = await shiftBlockReason(session);
  if (shiftErr) return { error: shiftErr };

  const fullName = String(formData.get("fullName") ?? "").trim();
  const phone = String(formData.get("phone") ?? "").trim();
  const city = String(formData.get("city") ?? "").trim();
  const country = String(formData.get("country") ?? "").trim();
  const insuranceId = formData.get("insuranceId")
    ? Number(formData.get("insuranceId"))
    : null;
  const patientType = (String(formData.get("patientType") ?? "turk") ||
    "turk") as PatientType;
  const callType = (String(formData.get("callType") ?? "telefon") ||
    "telefon") as CallType;

  if (!fullName || !phone) {
    return { error: "Ad soyad ve cep telefonu zorunludur." };
  }
  if (patientType === "turk" && !city) {
    return { error: "İl seçimi zorunludur." };
  }
  if (patientType === "yabanci" && !country) {
    return { error: "Ülke bilgisi zorunludur." };
  }
  if (!insuranceId) {
    return { error: "Sigorta türü zorunludur." };
  }

  // Değişiklik diff'i için güncelleme ÖNCESİ mevcut değerleri oku (tenant-scoped)
  const [before] = await db
    .select()
    .from(patients)
    .where(and(eq(patients.id, patientId), tenantWhere(patients, session)));
  if (!before) return { error: "Hasta bulunamadı." };

  const newValues = {
    fullName,
    phone,
    patientType,
    callType,
    tcNo: String(formData.get("tcNo") ?? "").trim() || null,
    phone2: String(formData.get("phone2") ?? "").trim() || null,
    email: String(formData.get("email") ?? "").trim() || null,
    city: patientType === "yabanci" ? null : city || null,
    country: patientType === "yabanci" ? country || null : "Türkiye",
    insuranceId,
    note: String(formData.get("note") ?? "").trim() || null,
  };

  await db.update(patients).set(newValues).where(and(eq(patients.id, patientId), tenantWhere(patients, session)));

  // Sigorta id → ad çöz (okunur diff için)
  const insIds = [before?.insuranceId, insuranceId].filter((x): x is number => !!x);
  const insMap = new Map<number, string>();
  if (insIds.length) {
    const rows = await db
      .select({ id: insurances.id, name: insurances.name })
      .from(insurances)
      .where(inArray(insurances.id, insIds));
    rows.forEach((r) => insMap.set(r.id, r.name));
  }
  const insName = (id: number | null | undefined) => (id ? insMap.get(id) ?? `#${id}` : "");
  const TYPE_LBL: Record<string, string> = { turk: "Türk", yabanci: "Yabancı" };

  const diff = before
    ? changeSummary([
        { label: "Ad Soyad", from: before.fullName, to: newValues.fullName },
        { label: "Telefon", from: before.phone, to: newValues.phone },
        { label: "Telefon 2", from: before.phone2, to: newValues.phone2 },
        { label: "TC", from: before.tcNo, to: newValues.tcNo },
        { label: "E-posta", from: before.email, to: newValues.email },
        { label: "İl", from: before.city, to: newValues.city },
        { label: "Ülke", from: before.country, to: newValues.country },
        { label: "Uyruk", from: TYPE_LBL[before.patientType] ?? before.patientType, to: TYPE_LBL[newValues.patientType] ?? newValues.patientType },
        { label: "Sigorta", from: insName(before.insuranceId), to: insName(newValues.insuranceId) },
        { label: "Not", from: before.note, to: newValues.note },
      ])
    : null;

  await logActivity(session, patientId, "hasta_duzenle", diff ?? "Değişiklik yok (kayıt yeniden kaydedildi)");
  revalidatePath(`/hastalar/${patientId}`);
  revalidatePath("/hastalar");
  return { success: true };
}

export async function addAppointment(formData: FormData) {
  const session = await requireWriterOrLimited();
  const shiftErr = await shiftBlockReason(session);
  if (shiftErr) return { error: shiftErr };
  const patientId = Number(formData.get("patientId"));
  const doctorId = formData.get("doctorId") ? Number(formData.get("doctorId")) : null;
  const date = String(formData.get("date") ?? "");
  const time = String(formData.get("time") ?? "");
  const type = String(formData.get("type") ?? "randevu") as
    | "randevu" | "kontrol" | "seans" | "operasyon";
  let treatmentId = formData.get("treatmentId") ? Number(formData.get("treatmentId")) : null;
  let treatmentId2 = formData.get("treatmentId2") ? Number(formData.get("treatmentId2")) : null;
  const insuranceId = formData.get("insuranceId") ? Number(formData.get("insuranceId")) : null;

  if (!patientId || !date || !time) {
    return { error: "Tarih ve saat zorunludur." };
  }

  // Takvim kapatma kontrolü
  const block = await getActiveBlock(date, doctorId);
  if (block) {
    const who = block.doctorName ?? "Tüm doktorlar";
    return {
      error: `Bu tarihte takvim kapalı (${who}${block.reason ? ` – ${block.reason}` : ""}). Randevu eklenemez.`,
    };
  }

  // İstisna günü sınırı: o tarih + tip için yönetimin belirlediği günlük üst sınır.
  const dayCap = await getActiveDayCap(date, doctorId, type);
  if (dayCap) {
    const already = await countBookedForDay(date, doctorId, type);
    if (already >= dayCap.maxCount) {
      return {
        error: `Bu tarihte "${type}" için günlük sınır doldu (${already}/${dayCap.maxCount})${dayCap.note ? ` — ${dayCap.note}` : ""}.`,
      };
    }
  }

  // Doktor çalışma saati penceresi: seçilen saat pencere dışındaysa engelle.
  const hw = await getActiveHourWindow(date, doctorId);
  if (hw && (time < hw.start || time >= hw.end)) {
    return {
      error: `Seçilen saat (${time}) doktorun çalışma saati dışında (${hw.start}–${hw.end}${hw.note ? ` – ${hw.note}` : ""}). Randevu eklenemez.`,
    };
  }

  // Yasir Gözü kontrol kuralları (saat başına 3 sınır + tatil dönüşü ilk gün)
  const slotErr = await checkKontrolSeansRules(doctorId, type, date, time, session.id);
  if (slotErr) return { error: slotErr };

  // İkinci tanı yalnızca Vezne/yönetici + operasyon girişinde geçerli
  if (type !== "operasyon" || !canSecondDiagnosis(session.role)) treatmentId2 = null;

  // Kontrol/Seans: tanı seçilmez; hastanın son operasyonundaki tanı(lar) otomatik atanır
  if (type === "kontrol" || type === "seans") {
    const auto = await resolveKontrolDiagnosis(patientId);
    if (auto) {
      treatmentId = auto.treatmentId;
      treatmentId2 = auto.treatmentId2;
    }
  }

  // 90 gün temsilci atama kuralı (randevu/operasyon → kayıt sahibi; kontrol/seans → o an giren)
  let representativeId = await resolveRepresentative(session, patientId, type);
  let bookedById: number = session.id;

  // OPERASYON kredisi = hastanın randevusunu (muayene) VEREN kişi(ler).
  // Randevunun HEM representative HEM booked_by'ını aynen devral: randevuyu tek temsilci
  // verdiyse operasyon tek kişiye; iki temsilci (rep + ekleyen) verdiyse İKİSİNE birden yazılır.
  // Vezne/admin (Vezne A/Vezne B/Asistan) masada operasyonu girse bile kredi temsilci(ler)de kalır.
  if (type === "operasyon") {
    const [gov] = await db
      .select({ rep: appointments.representativeId, booked: appointments.bookedById })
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
    if (gov?.rep) {
      representativeId = gov.rep;
      bookedById = gov.booked ?? gov.rep;
    }
  }

  // Vezne/yönetici formda temsilci seçtiyse onu kullan (manuel geçersiz kılma — en son söz)
  const pickedRep = formData.get("representativeId") ? Number(formData.get("representativeId")) : null;
  if (pickedRep && canPickRepresentative(session.role)) representativeId = pickedRep;

  // Tani secilmeden kaydedilmeye calisilirsa bos birakma - varsayilana dus
  if (!treatmentId) treatmentId = DEFAULT_TREATMENT_ID;

  try {
    await db.insert(appointments).values({
      patientId,
      doctorId,
      date,
      time,
      type,
      treatmentId,
      treatmentId2,
      insuranceId,
      representativeId,
      // Operasyonda randevuyu veren kişi(ler); diğer tiplerde girişi yapan.
      bookedById,
      centerId: session.centerId,
      tenantId: session.tenantId,
      status: "bekliyor",
      createdAt: TR_NOW,
    });
  } catch {
    // Aynı slota eşzamanlı kayıt (muayene/operasyon unique index veya kontrol/seans yarışı)
    return { error: "Bu saat dolu görünüyor, başka bir slot seçin." };
  }
  await logActivity(session, patientId, "randevu_ekle", `Randevu eklendi: ${date} ${time} (${type})`);
  revalidatePath(`/hastalar/${patientId}`);
  revalidatePath("/randevular");
  return { success: true };
}

export async function addInterview(formData: FormData) {
  const session = await requireWriter();
  const shiftErr = await shiftBlockReason(session);
  if (shiftErr) return { error: shiftErr };
  const patientId = Number(formData.get("patientId"));
  const treatmentId = formData.get("treatmentId") ? Number(formData.get("treatmentId")) : null;
  const status = String(formData.get("status") ?? "acik") as
    | "acik" | "olumlu" | "olumsuz" | "dusunuyor" | "kapandi";
  const note = String(formData.get("note") ?? "").trim();
  const contactResult = String(formData.get("contactResult") ?? "").trim() || null;

  if (!patientId) return { error: "Hata." };

  await db.insert(interviews).values({
    patientId,
    treatmentId,
    status,
    closeStatus: String(formData.get("closeStatus") ?? "").trim() || null,
    contactResult,
    note: note || null,
    representativeId: session.id,
    centerId: session.centerId,
    tenantId: session.tenantId,
    createdAt: TR_NOW,
  });
  await logActivity(session, patientId, "gorusme_ekle", `Görüşme eklendi (${status})`);
  revalidatePath(`/hastalar/${patientId}`);
  return { success: true };
}

export async function addRecall(formData: FormData) {
  const session = await requireWriter();
  const shiftErr = await shiftBlockReason(session);
  if (shiftErr) return { error: shiftErr };
  const patientId = Number(formData.get("patientId"));
  const recallAt = String(formData.get("recallAt") ?? "");
  const note = String(formData.get("note") ?? "").trim();

  if (!patientId || !recallAt) return { error: "Tarih zorunludur." };

  await db.insert(recalls).values({
    patientId,
    recallAt,
    note: note || null,
    representativeId: session.id,
    centerId: session.centerId,
    tenantId: session.tenantId,
    status: "bekliyor",
    createdAt: TR_NOW,
  });
  await logActivity(session, patientId, "tekrar_ara_ekle", `Tekrar ara eklendi: ${recallAt}`);
  revalidatePath(`/hastalar/${patientId}`);
  return { success: true };
}

export async function deleteInterview(id: number, patientId: number) {
  const session = await requireWriter();
  if (!canDelete(session.role)) return { error: "Silme yetkiniz yok." };
  const del = await db.delete(interviews).where(and(eq(interviews.id, id), tenantWhere(interviews, session))).returning({ id: interviews.id });
  if (del.length === 0) return { error: "Kayıt bulunamadı." };
  await logActivity(session, patientId, "gorusme_sil", "Görüşme silindi");
  revalidatePath(`/hastalar/${patientId}`);
  return { success: true };
}

export async function deleteAppointment(id: number, patientId: number) {
  const session = await requireWriter();
  if (!canDelete(session.role)) return { error: "Silme yetkiniz yok." };
  const del = await db.delete(appointments).where(and(eq(appointments.id, id), tenantWhere(appointments, session))).returning({ id: appointments.id });
  if (del.length === 0) return { error: "Kayıt bulunamadı." };
  await logActivity(session, patientId, "randevu_sil", "Randevu silindi");
  revalidatePath(`/hastalar/${patientId}`);
  revalidatePath("/randevular");
  return { success: true };
}

export async function deleteRecall(id: number, patientId: number) {
  const session = await requireWriter();
  if (!canDelete(session.role)) return { error: "Silme yetkiniz yok." };
  const del = await db.delete(recalls).where(and(eq(recalls.id, id), tenantWhere(recalls, session))).returning({ id: recalls.id });
  if (del.length === 0) return { error: "Kayıt bulunamadı." };
  await logActivity(session, patientId, "tekrar_ara_sil", "Tekrar ara silindi");
  revalidatePath(`/hastalar/${patientId}`);
  return { success: true };
}


/**
 * Hasta "Dikkat" notu — sıkıntılı hastalar için uyarı. Kaydedince profil her
 * açıldığında popup olarak öne çıkar. Boş gönderilirse not temizlenir.
 */
export async function setAttentionNote(patientId: number, note: string) {
  const session = await requireWriter();
  const clean = (note ?? "").trim().slice(0, 1000);
  const upd = await db
    .update(patients)
    .set({ attentionNote: clean || null })
    .where(and(eq(patients.id, patientId), tenantWhere(patients, session)))
    .returning({ id: patients.id });
  if (upd.length === 0) return { error: "Hasta bulunamadı." };
  await logActivity(
    session,
    patientId,
    "dikkat_notu",
    clean ? `Dikkat notu güncellendi: ${clean.slice(0, 120)}` : "Dikkat notu temizlendi",
  );
  revalidatePath(`/hastalar/${patientId}`);
  return { success: true };
}

/**
 * Hemşire — hastaya doğrudan KONTROL/SEANS randevusu ver (sonraki işlem).
 * addAppointment ile aynı kuralları uygular (takvim kapalı, günlük sınır, çalışma saati,
 * Yasir :30/3 kuralı). Slot çakışması DB unique kısıtıyla yakalanır. Yalnızca hemşire/yönetici.
 */
export async function nurseBookFollowup(
  patientId: number,
  doctorId: number | null,
  date: string,
  time: string,
) {
  const session = await requireHemsireOrAdmin();
  if (!patientId || !date || !time) return { error: "Tarih ve saat zorunludur." };

  // Tanıyı (son operasyondan) çöz. Hemşirenin girdiği işlemin TİPİ tanıya göre
  // OTOMATİK belirlenir ve hemşirenin seçimini EZER:
  //   • Kıl Dönmesi  → KONTROL
  //   • diğer tüm tanılar → SEANS
  let treatmentId: number | null = DEFAULT_TREATMENT_ID;
  let treatmentId2: number | null = null;
  const auto = await resolveKontrolDiagnosis(patientId);
  if (auto) { treatmentId = auto.treatmentId; treatmentId2 = auto.treatmentId2; }
  const type: "kontrol" | "seans" = (await isKilDonmesiTreatment(treatmentId)) ? "kontrol" : "seans";

  {
    const slots = nurseFollowupSlots(date);
    if (slots.length === 0) return { error: "Bu gün (Pazar/resmi tatil) kontrol/seans verilemez." };
    if (!slots.includes(time)) return { error: `Bu gün için geçerli saat değil (${slots[0]}–${slots[slots.length - 1]}).` };
  }

  const block = await getActiveBlock(date, doctorId);
  if (block) {
    const who = block.doctorName ?? "Tüm doktorlar";
    return { error: `Bu tarihte takvim kapalı (${who}${block.reason ? ` – ${block.reason}` : ""}). Randevu eklenemez.` };
  }
  const dayCap = await getActiveDayCap(date, doctorId, type);
  if (dayCap) {
    const already = await countBookedForDay(date, doctorId, type);
    if (already >= dayCap.maxCount) return { error: `Bu tarihte "${type}" için günlük sınır doldu (${already}/${dayCap.maxCount}).` };
  }
  const hw = await getActiveHourWindow(date, doctorId);
  if (hw && (time < hw.start || time >= hw.end)) {
    return { error: `Seçilen saat (${time}) doktorun çalışma saati dışında (${hw.start}–${hw.end}).` };
  }
  const slotErr = await checkKontrolSeansRules(doctorId, type, date, time, session.id);
  if (slotErr) return { error: slotErr };

  try {
    await db.insert(appointments).values({
      patientId, doctorId, date, time, type,
      treatmentId, treatmentId2,
      representativeId: null,
      bookedById: session.id,
      centerId: session.centerId,
      tenantId: session.tenantId,
      status: "bekliyor",
      createdAt: TR_NOW,
    });
  } catch {
    return { error: "Bu saat dolu görünüyor, başka bir slot seçin." };
  }
  await logActivity(session, patientId, "randevu_ekle", `Randevu eklendi (hemşire): ${date} ${time} (${type})`);
  revalidatePath(`/hastalar/${patientId}`);
  revalidatePath("/hemsire/islemler");
  revalidatePath("/randevular");
  return { success: true, date, time, type };
}
