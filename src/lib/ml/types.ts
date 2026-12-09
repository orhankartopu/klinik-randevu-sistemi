import "server-only";

/**
 * AI Conversion Engine — Feature layer sözleşmesi (PRD-1, Faz D).
 *
 * TEMEL KURAL — POINT-IN-TIME: Bir feature YALNIZ `asOf`'tan KESİNLİKLE ÖNCE
 * gerçekleşmiş veriden hesaplanır. `asOf` = prediction timestamp. Operasyon/no-show
 * gibi sonuçlar asla feature değildir (yalnız label). Bu dosya sözleşmeyi tanımlar;
 * hesaplama `features/*.ts` içinde, leakage testi `tests/ml-t1-features.itest.ts`.
 *
 * Tüm feature'lar tenant-scoped: yalnız ctx.tenantId verisi kullanılır.
 */

export const FEATURE_SET_VERSION = "v1";

/** T1 (operasyon) tahmininin çıpası: hasta + as-of anı (çağrı/inquiry olayı). */
export interface T1Context {
  tenantId: number;
  patientId: number;
  /** Prediction timestamp. SADECE bundan önceki veri feature'a girer. */
  asOf: Date;
}

/** call_type → stabil kod. Model versiyonları arası değişmez. Bilinmeyen = -1. */
export const SOURCE_CHANNEL_CODE: Record<string, number> = {
  web: 0,
  telefon: 1,
  whatsapp: 2,
  doktor_sitesi: 3,
  sosyal_medya: 4,
};
export function encodeSourceChannel(v: string | null | undefined): number {
  if (!v) return -1;
  return v in SOURCE_CHANNEL_CODE ? SOURCE_CHANNEL_CODE[v] : -1;
}

/** T1 feature vektörü (v1). Hepsi asOf-öncesi veriden; sonuç sızıntısı yok. */
export interface T1Features {
  featureSetVersion: string;
  // — Temas / çağrı (call_logs, started_at < asOf) —
  callCount: number; // F044
  daysSinceLastCall: number | null; // F045 (asOf − son çağrı); çağrı yoksa null
  missedCallCount: number; // F047 (ulaşılamadı)
  reachedCallCount: number; // görüşüldü
  answerRate: number | null; // F033 reached/total
  inboundRatio: number | null; // gelen/(gelen+giden)
  avgCallDurationSec: number | null; // ort. süre
  lastCallReached: number; // F056: 1=görüşüldü, 0=ulaşılamadı, -1=çağrı yok
  // — Randevu geçmişi (appointments, date < asOf::date — GERÇEKLEŞMİŞ) —
  priorApptCount: number;
  priorShowedCount: number;
  priorNoshowCount: number; // F012
  priorOperationCount: number; // F006
  priorOperationFlag: number; // F005 (0/1)
  // — Statik / kaynak —
  sourceChannelCode: number; // F090 (encode)
  cityKnownFlag: number; // F003 proxy (0/1; %40 null olduğu için "biliniyor mu")
  segmentAffinityTreatmentId: number | null; // F004 (prior en sık tedavi)
  // — Inquiry (telefon-join; %97.7 eşleşme) —
  speedToLeadHours: number | null; // F046/F103: ilk inquiry → ilk çağrı (saat); yoksa null
  leadAgeDays: number | null; // F102: asOf − ilk inquiry (gün); yoksa null
}

/* ------------------------------------------------------------------ */
/*  T3 — NO-SHOW (appointment-çıpalı)                                  */
/* ------------------------------------------------------------------ */

/** appointment_type → stabil kod. */
export const APPT_TYPE_CODE: Record<string, number> = {
  randevu: 0,
  kontrol: 1,
  seans: 2,
  operasyon: 3,
};
export function encodeApptType(v: string | null | undefined): number {
  if (!v) return -1;
  return v in APPT_TYPE_CODE ? APPT_TYPE_CODE[v] : -1;
}

/** T3 çıpası: tek bir randevu. as-of = randevunun günü (00:00); geçmiş kesin küçük. */
export interface T3Context {
  tenantId: number;
  appointmentId: number;
}

/**
 * F082 sözleşmesi (train/serve TEK tanım — skew fix, Faz J1).
 * Segment (treatment) no-show oranı, YALNIZ as_of gününden ÖNCE (strict-<) karar verilmiş
 * randevulardan, tenant-scoped. Cold-start: segment karar sayısı < MIN → GLOBAL point-in-time
 * no-show oranına düşer (median-impute DEĞİL). Global de yoksa null.
 * Point-in-time olduğu için fold-aware map GEREKMEZ — her örnek yalnız kendi geçmişini görür.
 */
export const F082_MIN_SEGMENT_SAMPLES = 20;

/** T3 feature vektörü (v1). Randevunun KENDİ status'ü feature DEĞİL (label). */
export interface T3Features {
  featureSetVersion: string;
  // — Randevu içsel (booking anında bilinir) —
  leadTimeDays: number | null; // F059: date − created_at
  apptDow: number; // F062: 0=Paz..6=Cmt
  apptHour: number; // F063 (time'dan)
  apptTypeCode: number; // encode
  sameDayFlag: number; // F066: created_at günü == randevu günü
  firstApptFlag: number; // F064: hastanın ilk randevusu mu (prior yok)
  // — Hasta geçmişi (date < bu randevunun günü — GERÇEKLEŞMİŞ) —
  priorApptCount: number;
  priorShowedCount: number;
  priorNoshowCount: number; // F012
  priorUnreachedCount: number; // ulasilamadi
  patientNoshowRate: number | null; // noshow/(showed+noshow) prior
  callCountBefore: number; // randevu gününden önceki çağrılar
  // — Statik —
  cityKnownFlag: number; // F003 proxy
  sourceChannelCode: number; // F090
  treatmentId: number | null; // F004
  // — F082 (point-in-time segment no-show oranı; train=serve TEK tanım) —
  f082NoshowSegmentRate: number | null; // cold-start → global; ikisi de yoksa null
}
