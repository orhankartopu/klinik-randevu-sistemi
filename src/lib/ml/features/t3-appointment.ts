import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { getPatientContextForTenant } from "@/lib/ai/context/patient-context";
import {
  FEATURE_SET_VERSION,
  F082_MIN_SEGMENT_SAMPLES,
  encodeApptType,
  encodeSourceChannel,
  type T3Context,
  type T3Features,
} from "@/lib/ml/types";

/**
 * T3 (no-show) appointment-seviyesi feature'ları — POINT-IN-TIME + tenant-scoped.
 *
 * Çıpa = tek randevu. as-of horizon = randevunun GÜNÜ. Hasta geçmişi
 * `date < bu_randevunun_günü` (KESİN küçük) → randevunun KENDİSİ ve sonrasındaki
 * randevular geçmiş sayılmaz; randevunun kendi status'ü (label) feature'a sızmaz.
 *
 * Phase 1.24H: prior-history feature'ları (priorApptCount/showed/noshow/unreached,
 * callCountBefore, source/city) artık CANONICAL PatientContext'ten alınır
 * (getPatientContextForTenant — session'sız, tenant-scoped internal resolver;
 * asOf = randevunun günü → priorAppointmentsOccurred = date < apptDate, 1.24D'de %100 parity).
 * Feature isimleri/sırası/tipleri DEĞİŞMEZ. Randevu-içsel öznitelikler (lead_time, dow, hour,
 * type, treatment) ve F082 T3'e özgü kalır (kendi sorgularıyla).
 */
export async function computeT3Features(ctx: T3Context): Promise<T3Features | null> {
  const { tenantId, appointmentId } = ctx;

  // 0) Hedef randevu (tenant-scoped). Bulunamazsa null.
  const appt = (await db.execute(sql`
    select patient_id, date, time, type, created_at, treatment_id
    from appointments
    where tenant_id = ${tenantId} and id = ${appointmentId}
    limit 1
  `) as unknown as {
    rows: { patient_id: number; date: string; time: string | null; type: string; created_at: string; treatment_id: number | null }[];
  }).rows[0];
  if (!appt) return null;

  const patientId = appt.patient_id;
  const apptDate = appt.date; // 'YYYY-MM-DD'

  // 1) Hasta geçmişi + statik hasta — CANONICAL PatientContext (tenant-scoped, point-in-time).
  //    asOf = randevunun günü. priorAppointmentsOccurred = date < apptDate (T3 ile 1.24D parity).
  const pctx = await getPatientContextForTenant(tenantId, patientId, apptDate);
  if (!pctx) return null;

  const priorAppt = pctx.history.priorAppointmentsOccurred;
  const priorShowed = pctx.history.priorAttended;
  const priorNoshow = pctx.history.priorNoShow;
  const priorUnreached = pctx.history.priorUnreachedCount;
  const callCountBefore = pctx.history.priorCalls;
  const city = pctx.patient.city;
  const cityKnownFlag = city != null && city !== "" ? 1 : 0;
  const sourceChannelCode = encodeSourceChannel(pctx.patient.source);

  // 4b) F082 — segment(treatment) no-show oranı, POINT-IN-TIME (date < apptDate), tenant-scoped.
  //     Cold-start (segment karar < MIN) → GLOBAL point-in-time no-show oranına düşer. (T3'e özgü.)
  const f082Row = (await db.execute(sql`
    with seg as (
      select count(*) filter (where status in ('geldi','gelmedi'))::int as decided,
             count(*) filter (where status = 'gelmedi')::int as noshow
      from appointments
      where tenant_id = ${tenantId} and treatment_id = ${appt.treatment_id} and date < ${apptDate}::date
    ),
    glob as (
      select count(*) filter (where status in ('geldi','gelmedi'))::int as decided,
             count(*) filter (where status = 'gelmedi')::int as noshow
      from appointments
      where tenant_id = ${tenantId} and date < ${apptDate}::date
    )
    select seg.decided as seg_dec, seg.noshow as seg_ns, glob.decided as g_dec, glob.noshow as g_ns
    from seg, glob
  `) as unknown as { rows: { seg_dec: number; seg_ns: number; g_dec: number; g_ns: number }[] }).rows[0];

  let f082: number | null = null;
  if (f082Row) {
    const sd = Number(f082Row.seg_dec), sn = Number(f082Row.seg_ns);
    const gd = Number(f082Row.g_dec), gn = Number(f082Row.g_ns);
    if (appt.treatment_id != null && sd >= F082_MIN_SEGMENT_SAMPLES) f082 = sn / sd;
    else if (gd > 0) f082 = gn / gd; // cold-start → global point-in-time
  }

  // lead time (gün): randevu günü − booking günü (randevu-içsel; korunur).
  const createdAt = new Date(appt.created_at);
  const dateMid = new Date(apptDate + "T00:00:00Z");
  const leadTimeDays = Number.isFinite(createdAt.getTime())
    ? Math.max(0, Math.floor((dateMid.getTime() - createdAt.getTime()) / 86_400_000))
    : null;
  const sameDay =
    createdAt.toISOString().slice(0, 10) === apptDate ? 1 : 0;

  const dow = dateMid.getUTCDay(); // 0=Paz
  const hour = appt.time ? Number(appt.time.split(":")[0]) || 0 : 0;

  return {
    featureSetVersion: FEATURE_SET_VERSION,
    leadTimeDays,
    apptDow: dow,
    apptHour: hour,
    apptTypeCode: encodeApptType(appt.type),
    sameDayFlag: sameDay,
    firstApptFlag: priorAppt === 0 ? 1 : 0,
    priorApptCount: priorAppt,
    priorShowedCount: priorShowed,
    priorNoshowCount: priorNoshow,
    priorUnreachedCount: priorUnreached,
    patientNoshowRate: priorShowed + priorNoshow > 0 ? priorNoshow / (priorShowed + priorNoshow) : null,
    callCountBefore: callCountBefore,
    cityKnownFlag: cityKnownFlag,
    sourceChannelCode: sourceChannelCode,
    treatmentId: appt.treatment_id ?? null,
    f082NoshowSegmentRate: f082,
  };
}
