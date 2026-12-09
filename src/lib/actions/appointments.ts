"use server";

import { revalidatePath } from "next/cache";
import { eq, ne, sql, gte, lte, isNull, or } from "drizzle-orm";
import { db } from "@/lib/db";
import { appointments, reminders } from "@/lib/db/schema";
import { and } from "drizzle-orm";
import { requireSession, requireWriter } from "@/lib/auth";
import { tenantWhere } from "@/lib/tenant";
import { logActivity } from "@/lib/log";
import { getPatientReminders, getTypeBreakdown } from "@/lib/data/appointments";
import { matchWaitlistForSlot } from "@/lib/data/waitlist";
import { getActiveBlock, getBlocksInRange } from "@/lib/data/settings";
import { nurseFollowupSlots } from "@/lib/holidays";
import { getActiveDayCap, countBookedForDay, getActiveHourWindow } from "@/lib/data/day-caps";
import {
  APPOINTMENT_STATUS_LABELS,
  ATTENDANCE_ROLES,
  allowedStatusesFor,
  canSecondDiagnosis,
  canPickRepresentative,
  DEFAULT_TREATMENT_ID,
  YASIR_DOCTOR_ID,
  YASIR_MAX_KONTROL_PER_HOUR,
  canUseSecondCall,
  isAdmin,
} from "@/lib/constants";
import {
  chainGenitalOpIfNeeded,
  resolveKontrolDiagnosis,
  checkKontrolSeansRules,
} from "@/lib/appointment-rules";
import { shiftBlockReason, isOnDutyNow } from "@/lib/data/shift";
import type { AppointmentStatus, AppointmentType } from "@/lib/db/schema";

export async function fetchPatientReminders(patientId: number) {
  await requireSession();
  return getPatientReminders(patientId);
}

/** Randevular sayfası karşılaştırma paneli: bir tarih aralığının TİP kırılımı. */
export async function fetchTypeBreakdown(from: string, to: string) {
  const session = await requireSession();
  const re = /^\d{4}-\d{2}-\d{2}$/;
  if (!re.test(from) || !re.test(to)) return { error: "Geçerli tarih girin (YYYY-AA-GG)." };
  const [lo, hi] = from <= to ? [from, to] : [to, from]; // ters aralığı düzelt
  return { data: await getTypeBreakdown(session, lo, hi) };
}

/** Seçili doktor + tarih için: dolu saatler ve varsa takvim kapatma bilgisi */
export async function getSlotInfo(
  doctorId: number | null,
  date: string,
): Promise<{
  booked: string[];
  bookedByType: Record<string, string[]>;
  blocked: string | null;
  hours: { start: string; end: string; note: string | null } | null;
}> {
  await requireSession();
  if (!date) return { booked: [], bookedByType: {}, blocked: null, hours: null };

  const block = await getActiveBlock(date, doctorId);
  const hours = await getActiveHourWindow(date, doctorId);
  // İptal edilen randevular slotu DOLDURMAZ — saat yeniden verilebilir.
  const conds = [eq(appointments.date, date), ne(appointments.status, "iptal")];
  if (doctorId) conds.push(eq(appointments.doctorId, doctorId));
  const rows = await db
    .select({ time: appointments.time, type: appointments.type })
    .from(appointments)
    .where(and(...conds));

  // Saatleri TİPE GÖRE grupla — yalnızca AYNI tip birbirini engellesin (muayene≠seans çakışmaz).
  const bookedByType: Record<string, string[]> = {};
  for (const r of rows) (bookedByType[r.type] ??= []).push(r.time);

  return {
    booked: rows.map((r) => r.time),
    bookedByType,
    blocked: block ? `${block.doctorName ?? "Tüm doktorlar"}${block.reason ? ` – ${block.reason}` : ""}` : null,
    hours,
  };
}

/**
 * Hemşire takvimi: bir ayın her günü için doluluk (kontrol/seans).
 * Kapasite = o günün çalışılan :30 slot sayısı × slot kapasitesi (Yasir=3, diğer=1).
 * Yasir'de kontrol+seans BİRLİKTE sayılır; diğer doktorlarda yalnız seçili tip.
 * Dönen: date -> { booked, capacity, closed (Pazar/resmi tatil), blocked (takvim kapalı) }.
 */
export async function getMonthDayLoad(
  doctorId: number | null,
  type: "kontrol" | "seans",
  ym: string, // "YYYY-MM"
): Promise<
  Record<string, { booked: number; capacity: number; closed: boolean; blocked: boolean }>
> {
  await requireSession();
  const [yStr, mStr] = (ym ?? "").split("-");
  const year = Number(yStr);
  const month = Number(mStr); // 1-based
  if (!year || !month) return {};
  const pad = (n: number) => String(n).padStart(2, "0");
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const from = `${year}-${pad(month)}-01`;
  const to = `${year}-${pad(month)}-${pad(lastDay)}`;

  const isYasir = Number(doctorId) === YASIR_DOCTOR_ID;
  const cap = isYasir ? YASIR_MAX_KONTROL_PER_HOUR : 1;

  // Bir gün öncesini "YYYY-MM-DD" olarak döndürür (tatil dönüşü için ay başından önceki bloğu da yakala).
  const prevOf = (ds: string) => {
    const [y, m, dd] = ds.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, dd - 1)).toISOString().slice(0, 10);
  };
  // Yokluk/izin bloğu mu? ("tatil" veya "...yok", ör. "Dr bey yok") — Yasir'in dönüş günü kontrol/seans alınmaz.
  const isAbsence = (reason: string | null) => !!reason && /tatil|yok/i.test(reason);

  const conds = [gte(appointments.date, from), lte(appointments.date, to), ne(appointments.status, "iptal")];
  if (doctorId) conds.push(eq(appointments.doctorId, doctorId));
  const rows = await db
    .select({ date: appointments.date, type: appointments.type })
    .from(appointments)
    .where(and(...conds));

  // Ay başından bir gün önceyi de kapsa (önceki ay biten bir blok, ayın 1'ini dönüş günü yapabilir).
  const blocks = await getBlocksInRange(prevOf(from), to);
  const forThisDoctor = (b: { doctorId: number | null }) => b.doctorId == null || b.doctorId === doctorId;

  const count: Record<string, number> = {};
  for (const r of rows) {
    const relevant = isYasir ? r.type === "kontrol" || r.type === "seans" : r.type === type;
    if (relevant) count[r.date] = (count[r.date] ?? 0) + 1;
  }

  const out: Record<string, { booked: number; capacity: number; closed: boolean; blocked: boolean }> = {};
  for (let d = 1; d <= lastDay; d++) {
    const date = `${year}-${pad(month)}-${pad(d)}`;
    const slots = nurseFollowupSlots(date);
    // Blok yalnızca TÜM doktorlar (doctorId null) veya SEÇİLİ doktor içinse geçerli (başka doktorun bloğu sayılmaz).
    const dayBlocked = blocks.some((b) => forThisDoctor(b) && b.startDate <= date && date <= b.endDate);
    // Yasir tatil/yokluk dönüşü ilk gün: bir önceki gün biten yokluk bloğu varsa kontrol/seans kapalı.
    const returnDay =
      isYasir && blocks.some((b) => forThisDoctor(b) && isAbsence(b.reason) && b.endDate === prevOf(date));
    out[date] = {
      booked: count[date] ?? 0,
      capacity: slots.length * cap,
      closed: slots.length === 0,
      blocked: dayBlocked || returnDay,
    };
  }
  return out;
}

/**
 * Beta kapasite ipucu: son 60 günün saat-bazlı gelmeme (no-show) oranı (klinik geneli).
 * Randevu ekranında riskli saatleri işaretlemek için kullanılır.
 */
export async function getHourlyNoShow(): Promise<{ hour: string; rate: number; sample: number }[]> {
  await requireSession();
  const res = await db.execute(sql`
    select left(time,2) as hh, count(*)::int sample,
      count(*) filter (where status in ('gelmedi','ulasilamadi'))::int kacti
    from appointments
    where date >= now()::date - 60 and status <> 'iptal'
    group by 1 order by 1`);
  const rows = ((res as unknown as { rows?: Record<string, unknown>[] }).rows) ?? [];
  return rows.map((r) => {
    const sample = Number(r.sample) || 0;
    return {
      hour: String(r.hh ?? ""),
      sample,
      rate: sample ? Math.round(((Number(r.kacti) || 0) / sample) * 100) : 0,
    };
  });
}

const VALID_STATUS: AppointmentStatus[] = [
  "bekliyor",
  "geldi",
  "ulasilamadi",
  "gelmedi",
  "iptal",
];

export async function updateAppointmentStatus(
  id: number,
  status: AppointmentStatus,
) {
  const session = await requireWriter();
  const shiftErr = await shiftBlockReason(session);
  if (shiftErr) return { error: shiftErr };
  if (!VALID_STATUS.includes(status)) {
    return { error: "Geçersiz durum." };
  }
  if (!allowedStatusesFor(session.role).includes(status)) {
    return { error: "Bu durumu değiştirme yetkiniz yok." };
  }
  const [row] = await db
    .update(appointments)
    .set({
      status,
      // İptale geçişte zaman damgası; iptalden çıkışta temizlenir
      cancelledAt:
        status === "iptal" ? sql`timezone('Europe/Istanbul', now())` : null,
    })
    .where(and(eq(appointments.id, id), tenantWhere(appointments, session)))
    .returning({ patientId: appointments.patientId });
  if (!row) return { error: "Randevu bulunamadı." };
  if (row) {
    await logActivity(
      session,
      row.patientId,
      "durum_degistir",
      `Randevu durumu: ${APPOINTMENT_STATUS_LABELS[status]}`,
    );
    // Genital Siğil operasyonu "Geldi" → +30 gün otomatik kontrol operasyonu
    if (status === "geldi") await chainGenitalOpIfNeeded(id);
  }
  revalidatePath("/randevular");
  revalidatePath("/");
  return { success: true };
}

/**
 * Türk çağrı merkezi: randevu satırındaki "Mesaj atıldı mı?" kutusunu aç/kapat.
 * Yalnız 4 TR temsilci (Temsilci B/Temsilci A/Temsilci C/Temsilci D) ve yöneticiler değiştirebilir.
 */
export async function setAppointmentMessageSent(id: number, sent: boolean) {
  const session = await requireSession();
  if (!(canUseSecondCall(session.id) || isAdmin(session.role))) {
    return { error: "Bu işlem yalnız Türk çağrı merkezi ekibine açıktır." };
  }
  const [row] = await db
    .update(appointments)
    .set({
      messageSent: sent,
      messageSentAt: sent ? sql`timezone('Europe/Istanbul', now())` : null,
      messageSentBy: sent ? session.id : null,
    })
    .where(and(eq(appointments.id, id), tenantWhere(appointments, session)))
    .returning({ patientId: appointments.patientId });
  if (!row) return { error: "Randevu bulunamadı." };
  await logActivity(
    session,
    row.patientId,
    "mesaj_durumu",
    sent ? "Hastaya mesaj atıldı olarak işaretlendi" : "Mesaj işareti kaldırıldı",
  );
  revalidatePath("/randevular");
  return { success: true };
}

/**
 * Randevu iptal — silmez, durumu "iptal" yapar (kayıt/rapor korunur).
 * Yetki: randevuyu OLUŞTURAN temsilci, ŞU AN NÖBETÇİ (gündüzçü) temsilci ya da Vezne/yönetici.
 * Başkasının verdiği randevu iptal edilirken NOT zorunludur; not randevuya + kayıt geçmişine işlenir.
 */
export async function cancelAppointment(id: number, note?: string) {
  const session = await requireWriter();
  const shiftErr = await shiftBlockReason(session);
  if (shiftErr) return { error: shiftErr };
  const [appt] = await db
    .select({
      representativeId: appointments.representativeId,
      patientId: appointments.patientId,
      status: appointments.status,
      note: appointments.note,
      doctorId: appointments.doctorId,
      date: appointments.date,
      time: appointments.time,
      type: appointments.type,
      treatmentId: appointments.treatmentId,
      centerId: appointments.centerId,
    })
    .from(appointments)
    .where(and(eq(appointments.id, id), tenantWhere(appointments, session)));

  if (!appt) return { error: "Randevu bulunamadı." };

  const isOwner = appt.representativeId === session.id;
  const canAttend = ATTENDANCE_ROLES.includes(session.role);
  const onDuty = await isOnDutyNow(session);
  if (!isOwner && !canAttend && !onDuty) {
    return {
      error:
        "Bu randevuyu yalnızca oluşturan temsilci, o an nöbetçi temsilci veya Vezne iptal edebilir.",
    };
  }

  // İptal nedeni her durumda zorunlu (randevu/kontrol/operasyon/seans silinmez, nedenle iptal edilir)
  const trimmed = (note ?? "").trim();
  if (!trimmed) {
    return { error: "İptal nedeni (not) zorunludur.", needNote: true };
  }

  if (appt.status === "iptal") return { success: true };

  // Notu randevuya kalıcı işle
  let newNote = appt.note ?? null;
  if (trimmed) {
    const stamp = `[İptal notu — ${session.name}]: ${trimmed}`;
    newNote = appt.note ? `${appt.note}\n${stamp}` : stamp;
  }

  await db
    .update(appointments)
    .set({
      status: "iptal",
      note: newNote,
      cancelledAt: sql`timezone('Europe/Istanbul', now())`,
    })
    .where(and(eq(appointments.id, id), tenantWhere(appointments, session)));
  await logActivity(
    session,
    appt.patientId,
    "randevu_iptal",
    trimmed ? `Randevu iptal edildi — ${trimmed}` : "Randevu iptal edildi",
  );
  revalidatePath(`/hastalar/${appt.patientId}`);
  revalidatePath("/randevular");
  revalidatePath("/");

  // İPTAL DOLDURMA: boşalan slota uyan bekleyen hastaları bul (temsilci hemen arasın)
  let waitMatches: Array<{ id: number; patientId: number; patientName: string; phone: string | null; priority: number }> = [];
  try {
    const m = await matchWaitlistForSlot({
      doctorId: appt.doctorId,
      treatmentId: appt.treatmentId,
      date: String(appt.date),
      centerId: appt.centerId,
      limit: 8,
    });
    waitMatches = m.map((w) => ({ id: w.id, patientId: w.patientId, patientName: w.patientName, phone: w.phone, priority: w.priority }));
  } catch {
    /* eşleştirme akışı iptali bozmamalı */
  }

  return {
    success: true,
    freedSlot: { doctorId: appt.doctorId, date: String(appt.date), time: appt.time },
    waitMatches,
  };
}

const VALID_TYPE: AppointmentType[] = ["randevu", "kontrol", "seans", "operasyon"];

/** Randevu düzenle / ertele (doktor, tarih, saat, tip, tedavi, durum). */
export async function updateAppointment(id: number, formData: FormData) {
  const session = await requireWriter();
  const shiftErr = await shiftBlockReason(session);
  if (shiftErr) return { error: shiftErr };
  const patientId = Number(formData.get("patientId")) || null;
  const doctorId = formData.get("doctorId") ? Number(formData.get("doctorId")) : null;
  const date = String(formData.get("date") ?? "");
  const time = String(formData.get("time") ?? "");
  const type = String(formData.get("type") ?? "randevu") as AppointmentType;
  let treatmentId = formData.get("treatmentId") ? Number(formData.get("treatmentId")) : null;
  let treatmentId2 = formData.get("treatmentId2") ? Number(formData.get("treatmentId2")) : null;
  const insuranceId = formData.get("insuranceId") ? Number(formData.get("insuranceId")) : null;
  const status = String(formData.get("status") ?? "bekliyor") as AppointmentStatus;

  if (!date || !time) return { error: "Tarih ve saat zorunludur." };
  if (!VALID_TYPE.includes(type)) return { error: "Geçersiz randevu tipi." };
  if (!VALID_STATUS.includes(status)) return { error: "Geçersiz durum." };

  // Kontrol/seans slot kuralları (bu randevu hariç sayılır; TR temsilci → tüm doktorlar :30×3)
  const slotErr = await checkKontrolSeansRules(doctorId, type, date, time, session.id, id);
  if (slotErr) return { error: slotErr };

  // Rolün bu durumu atama yetkisi var mı? (Temsilci: bekliyor/ulaşılamadı; Vezne/yönetici: tümü)
  const canSetStatus = allowedStatusesFor(session.role).includes(status);

  // İkinci tanı yalnızca Vezne/yönetici + operasyon
  if (type !== "operasyon" || !canSecondDiagnosis(session.role)) treatmentId2 = null;

  // Kontrol/Seans: tanı hastanın son operasyonundan otomatik atanır
  if ((type === "kontrol" || type === "seans") && patientId) {
    const auto = await resolveKontrolDiagnosis(patientId);
    if (auto) {
      treatmentId = auto.treatmentId;
      treatmentId2 = auto.treatmentId2;
    }
  }

  // Takvim kapatma kontrolü (iptal edilen randevu için engelleme yapma)
  if (status !== "iptal") {
    const block = await getActiveBlock(date, doctorId);
    if (block) {
      const who = block.doctorName ?? "Tüm doktorlar";
      return {
        error: `Bu tarihte takvim kapalı (${who}${block.reason ? ` – ${block.reason}` : ""}). Randevu güncellenemez.`,
      };
    }

    // İstisna günü sınırı: bu randevu hariç sayılır (kendi slotunu kendine karşı saymasın).
    const dayCap = await getActiveDayCap(date, doctorId, type);
    if (dayCap) {
      const already = await countBookedForDay(date, doctorId, type, id);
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
        error: `Seçilen saat (${time}) doktorun çalışma saati dışında (${hw.start}–${hw.end}${hw.note ? ` – ${hw.note}` : ""}). Randevu güncellenemez.`,
      };
    }
  }

  // 90 GÜN KURALI — TARİH/SAAT DEĞİŞTİRME: Düzenleme (erteleme) temsilciyi
  // DEĞİŞTİRMEZ. Randevu ilk kime aitse (orijinal — ör. Aslı) onda kalır;
  // düzenleyen (ör. o an nöbetçi/gündüzçü Temsilci C) temsilci olmaz.
  const [cur] = await db
    .select({ repId: appointments.representativeId, status: appointments.status, date: appointments.date, time: appointments.time })
    .from(appointments)
    .where(and(eq(appointments.id, id), tenantWhere(appointments, session)));
  if (!cur) return { error: "Randevu bulunamadı." };
  let keepRep = cur?.repId ?? null;
  // Vezne/yönetici formda temsilci seçtiyse orijinali koruma kuralını geçersiz kılar
  const pickedRep = formData.get("representativeId") ? Number(formData.get("representativeId")) : null;
  if (pickedRep && canPickRepresentative(session.role)) keepRep = pickedRep;

  // KURTARMA KREDİSİ (ortak kredi): önceki durum Ulaşılamadı/Gelmedi idi, yeni durum bundan
  // farklıysa (biri gerçekten hastaya ulaşıp süreci ilerletti) VE düzenleyen randevunun mevcut
  // sahibi değilse → bookedById o kişiye geçer. representativeId (90-gün sahipliği) DEĞİŞMEZ —
  // rutin erteleme koruması bozulmaz, yalnız gerçek kurtarma ayrıca ödüllendirilir.
  const wasUnreached = cur?.status === "ulasilamadi" || cur?.status === "gelmedi";
  const statusRescued =
    canSetStatus &&
    wasUnreached &&
    status !== cur?.status &&
    status !== "ulasilamadi" &&
    status !== "gelmedi" &&
    session.id !== keepRep;

  // Tani secilmeden kaydedilmeye calisilirsa bos birakma - varsayilana dus
  if (!treatmentId) treatmentId = DEFAULT_TREATMENT_ID;

  const setValues = canSetStatus
    ? {
        doctorId, date, time, type, treatmentId, treatmentId2, insuranceId, status,
        representativeId: keepRep,
        // İptale geçişte zaman damgası; iptalden çıkışta temizlenir
        cancelledAt:
          status === "iptal" ? sql`timezone('Europe/Istanbul', now())` : null,
        ...(statusRescued ? { bookedById: session.id } : {}),
      }
    : { doctorId, date, time, type, treatmentId, treatmentId2, insuranceId, representativeId: keepRep };

  const [row] = await db
    .update(appointments)
    .set(setValues)
    .where(and(eq(appointments.id, id), tenantWhere(appointments, session)))
    .returning({ patientId: appointments.patientId });
  if (!row) return { error: "Randevu bulunamadı." };

  if (row) {
    await logActivity(
      session,
      row.patientId,
      "randevu_duzenle",
      `Randevu güncellendi: ${date} ${time} (${type}${canSetStatus ? `, ${APPOINTMENT_STATUS_LABELS[status]}` : ""})` +
        (statusRescued ? " — kurtarma kredisi bu düzenleyene verildi (ortak kredi)" : "") +
        // Tarih değiştiyse eski tarihi de logla — "ertelendi" (bir güne planlıyken
        // başka güne taşınma) raporları bunu geriye dönük ancak bu satırdan
        // itibaren tespit edebilir (eski kayıtlarda önceki tarih tutulmuyordu).
        (cur?.date && cur.date !== date ? ` — önceki tarih: ${cur.date} ${cur.time ?? ""}`.trimEnd() : ""),
    );
    // Genital Siğil operasyonu "Geldi" → +30 gün otomatik kontrol operasyonu
    if (canSetStatus && status === "geldi") await chainGenitalOpIfNeeded(id);
    revalidatePath(`/hastalar/${row.patientId}`);
  }
  revalidatePath("/randevular");
  revalidatePath("/");
  return { success: true };
}

export async function addReminderForPatient(formData: FormData) {
  const session = await requireWriter();
  const shiftErr = await shiftBlockReason(session);
  if (shiftErr) return { error: shiftErr };
  const patientId = Number(formData.get("patientId"));
  const note = String(formData.get("note") ?? "").trim();
  const remindAt = String(formData.get("remindAt") ?? "");
  const appointmentId = formData.get("appointmentId")
    ? Number(formData.get("appointmentId"))
    : null;

  if (!patientId || !note || !remindAt) {
    return { error: "Tarih ve not gereklidir." };
  }

  await db.insert(reminders).values({
    patientId,
    appointmentId,
    remindAt,
    note,
    representativeId: session.id,
    centerId: session.centerId,
    tenantId: session.tenantId,
    createdAt: sql`timezone('Europe/Istanbul', now())`,
  });
  await logActivity(session, patientId, "hatirlatma_ekle", `Hatırlatma: ${remindAt} — ${note.slice(0, 60)}`);
  revalidatePath("/randevular");
  revalidatePath("/hastalar");
  return { success: true };
}

/**
 * Hemsire hizli butonlari icin: fromDate tarihinden ITIBAREN kurallara uygun EN ERKEN bos
 * kontrol/seans slotunu bulur. Istenen gun (off=0) kullanilamazsa NEDENI (baseReason) doner;
 * kullanilabiliyorsa baseReason=null. Kurallar: Pazar/resmi tatil, takvim blogu (Dr yok),
 * Yasir tatil-donusu, :30 + slot kapasitesi (Yasir 3, diger 1), calisma saati penceresi.
 */
export async function findEarliestNurseSlot(
  doctorId: number | null,
  type: "kontrol" | "seans",
  fromDate: string,
): Promise<{ date: string; time: string; baseReason: string | null } | null> {
  const session = await requireSession();
  if ((type !== "kontrol" && type !== "seans") || !fromDate) return null;
  const isYasir = Number(doctorId) === YASIR_DOCTOR_ID;
  const cap = isYasir ? YASIR_MAX_KONTROL_PER_HOUR : 1;
  const addDays = (ds: string, n: number) => {
    const [y, m, d] = ds.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
  };
  let baseReason: string | null = null;
  const note = (off: number, reason: string) => {
    if (off === 0 && !baseReason) baseReason = reason;
  };
  for (let off = 0; off <= 90; off++) {
    const day = addDays(fromDate, off);
    const slots = nurseFollowupSlots(day);
    if (slots.length === 0) {
      note(off, "o gün Pazar veya resmi tatil");
      continue;
    }
    const block = await getActiveBlock(day, doctorId);
    if (block) {
      note(off, `o gün takvim kapalı (${block.reason ?? block.doctorName ?? "Dr yok"})`);
      continue;
    }
    const hw = await getActiveHourWindow(day, doctorId);
    const conds = [
      eq(appointments.date, day),
      ne(appointments.status, "iptal"),
      or(eq(appointments.type, "kontrol"), eq(appointments.type, "seans")),
      tenantWhere(appointments, session),
    ];
    if (doctorId != null) conds.push(eq(appointments.doctorId, doctorId));
    else conds.push(isNull(appointments.doctorId));
    const dayRows = await db
      .select({ time: appointments.time, type: appointments.type })
      .from(appointments)
      .where(and(...conds));
    let foundSlot: string | null = null;
    let ruleBlocked = false;
    for (const slot of slots) {
      if (hw && (slot < hw.start || slot >= hw.end)) continue;
      const atSlot = dayRows.filter((r) => r.time === slot);
      const count = isYasir ? atSlot.length : atSlot.filter((r) => r.type === type).length;
      if (count >= cap) continue;
      const err = await checkKontrolSeansRules(doctorId, type, day, slot, session.id);
      if (err) {
        ruleBlocked = true;
        break;
      }
      foundSlot = slot;
      break;
    }
    if (foundSlot) {
      return { date: day, time: foundSlot, baseReason: off === 0 ? null : baseReason };
    }
    note(off, ruleBlocked ? "o gün Dr tatil dönüşü ilk günü" : "o gün dolu");
  }
  return null;
}
