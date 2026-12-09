/**
 * AI Faz 1 — "Çağrı → Aksiyon" merkezi yapılandırma.
 * Tüm eşikler, enum'lar, model yönlendirme ve maliyet haritası TEK yerde.
 * Kod içine dağınık hardcode YOK. Domain kuralları buradan okunur.
 */

// ── Feature mode (yalnızca yeni Faz 1 katmanını kontrol eder) ────────────────
export const FEATURE_MODES = ["off", "shadow", "review_only", "active"] as const;
export type FeatureMode = (typeof FEATURE_MODES)[number];
export const DEFAULT_FEATURE_MODE: FeatureMode = "off";
export const AI_CALL_ACTION_MODE_KEY = "ai_call_action_mode"; // app_state anahtarı

// ── Enum sözlükleri (model çıktısı bunlarla sınırlıdır) ──────────────────────
export const CONVERSATION_STATUS = [
  "olumlu", "olumsuz", "dusunuyor", "ulasilamadi", "acik", "kapandi", "belirsiz",
] as const;
export type ConversationStatus = (typeof CONVERSATION_STATUS)[number];

export const OBJECTIONS = [
  "fiyat", "mesafe", "korku", "dusunuyor", "guven", "zaman",
  "doktor", "aile", "ulasilamadi", "yok", "diger",
] as const;
export type Objection = (typeof OBJECTIONS)[number];

export const TREATMENT_SOURCES = ["explicit_transcript", "crm_context", "unknown"] as const;
export type TreatmentSource = (typeof TREATMENT_SOURCES)[number];

export const CANDIDATE_ACTIONS = [
  "callback", "waitlist", "appointment_draft", "close_review", "no_action",
] as const;
export type CandidateActionType = (typeof CANDIDATE_ACTIONS)[number];

export const CALLBACK_DATE_BASES = ["explicit", "relative", "inferred", "none"] as const;
export type CallbackDateBasis = (typeof CALLBACK_DATE_BASES)[number];

// Üretim durumları (AI hattı)
export const GENERATION_STATUSES = [
  "queued", "transcribing", "analyzing", "completed", "failed", "invalid_output", "retry_exhausted",
] as const;
export type GenerationStatus = (typeof GENERATION_STATUSES)[number];

// İnceleme durumları (insan onayı)
export const REVIEW_STATUSES = ["pending", "applied", "edited_applied", "dismissed", "superseded"] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

// Politika motorunun ürettiği "kapı"
export const SUGGESTION_GATES = ["draft", "review", "summary_only"] as const;
export type SuggestionGate = (typeof SUGGESTION_GATES)[number];

// ── Güven eşikleri (yapılandırılabilir) ──────────────────────────────────────
export const CONFIDENCE = {
  /** overall ≥ bu: normal taslak (aksiyon butonu açık) */
  draft: 0.8,
  /** overall bu..draft: "Kontrol gerekli" etiketi */
  reviewNeeded: 0.6,
  /** action confidence bu altındaysa aksiyonu no_action'a düşür */
  actionFloor: 0.6,
} as const;

// ── Tarih kuralları (Europe/Istanbul) ────────────────────────────────────────
export const DATE_RULES = {
  timezone: "Europe/Istanbul",
  /** callback için bugünden en fazla bu kadar gün ileri kabul edilir */
  maxCallbackDays: 60,
} as const;

// ── Model yönlendirme + maliyet haritası (güncellenebilir; fiyat hardcode DEĞİL) ──
export type ModelRef = { provider: "anthropic" | "openai"; model: string };

export const MODELS = {
  /** Kalite referansı — ilk aşamada bununla çalışılır */
  strong: { provider: "anthropic", model: "claude-sonnet-5" } as ModelRef,
  /** Maliyet katmanı — ancak kalite kanıtlanınca flag ile açılır */
  cheap: { provider: "anthropic", model: "claude-haiku-4-5-20251001" } as ModelRef,
  /** Ses → metin */
  stt: { provider: "openai", model: "gpt-4o-transcribe" } as ModelRef,
} as const;

/** Aktif çıkarım modeli hangisi? (maliyet katmanı flag'i — Faz C) */
export const USE_CHEAP_MODEL = false;

/**
 * USD / 1M token (input, output) ve STT için USD / dakika.
 * Fiyatlar zamanla değişir → burada güncellenir, kod içine gömülmez.
 */
export const COST_MAP: Record<string, { inPerM?: number; outPerM?: number; perMinute?: number }> = {
  "claude-sonnet-5": { inPerM: 3, outPerM: 15 },
  "claude-haiku-4-5-20251001": { inPerM: 0.8, outPerM: 4 },
  "gpt-4o-transcribe": { perMinute: 0.006 },
};

export const PROMPT_VERSION = "call-action@1.0.0";
export const OUTPUT_SCHEMA_VERSION = "1.0";

// ── Faz C: Shadow worker korkulukları (yapılandırılabilir; hardcode dağıtma) ──
// İLK CANLI AKTİVASYON — güvenli/konservatif değerler (runbook C5.9/C6.4 önerisi).
// Birkaç gün sorunsuz izlendikten sonra kademeli artırılabilir.
export const WORKER = {
  batchSize: 5,                // tur başına claim (ilk gün: 1)
  concurrency: 1,               // eşzamanlı model çağrısı (ilk gün: 1)
  maxAttempts: 3,               // geçici hata retry tavanı
  minTranscriptChars: 100,      // altındaki transkript işlenmez
  maxTranscriptChars: 12000,    // modele giden üst sınır
  providerTimeoutMs: 45000,     // model çağrısı zaman aşımı
  dailyCallCap: 20,             // günde en fazla analiz (ilk gün: 20)
  dailyCostCapUsd: 2,           // günde en fazla tahmini AI maliyeti (ilk gün: $2)
  leaseMinutes: 15,             // 'analyzing' bu süreden eskiyse stale → kurtar
} as const;

// Aktivasyon watermark (app_state) — SHADOW açılınca geçmişi otomatik taramaz
export const WATERMARK_KEYS = {
  startedAt: "ai_call_action_started_at",           // ISO zaman
  minCallCreatedAt: "ai_call_action_min_call_created_at", // ISO tarih
} as const;

// Redaction sürümü — fingerprint'e girer (maskeleme değişirse yeniden analiz mümkün)
export const REDACTION_VERSION = "redact@1.0.0";

// Cron kimlik doğrulama başlığı (mevcut Astera standardı: x-clinic-token == ASTERA_TOKEN)
export const CRON_HEADER = "x-clinic-token";

// ── Faz C.5: Ayrı cron token (ASTERA_TOKEN'dan BAĞIMSIZ) ─────────────────────
// Env: AI_CALL_ACTION_CRON_TOKEN. ASTERA_TOKEN fallback YOK; eksikse worker kapalı.
export const CRON_TOKEN_ENV = "AI_CALL_ACTION_CRON_TOKEN";

// ── Faz C.5: Shadow örnekleme + max-age (backlog birikmesini engeller) ───────
// Env override: AI_CALL_ACTION_SHADOW_MAX_AGE_HOURS, AI_CALL_ACTION_SHADOW_SAMPLE_PERCENT
export const SHADOW = {
  maxAgeHours: 12,      // bu saatten eski çağrı SHADOW'da işlenmez (backlog yok)
  samplePercent: 20,    // uygun çağrıların ~%'i deterministik örneklenir
} as const;
export const SAMPLING_VERSION = "sample@1"; // değişirse örneklem yeniden dağılır

export function shadowMaxAgeHours(): number {
  const v = Number(process.env.AI_CALL_ACTION_SHADOW_MAX_AGE_HOURS);
  return Number.isFinite(v) && v > 0 ? v : SHADOW.maxAgeHours;
}
export function shadowSamplePercent(): number {
  const v = Number(process.env.AI_CALL_ACTION_SHADOW_SAMPLE_PERCENT);
  return Number.isFinite(v) && v >= 0 && v <= 100 ? v : SHADOW.samplePercent;
}

// ── STT/Faz 1 Readiness — süperadmin Health kartı + canEnableShadow kararı ───
// Eşikler burada TEK yerde; kod içine dağınık hardcode YOK (bkz. görev bölüm 4-5).
// Değerler mevcut gerçek hacme göre seçildi (~1170 çağrı/gün ≈ ~49/saat ortalama).
export const READINESS = {
  /** STT/suggestion "son N dakika" penceresi — hem health kartı hem canEnableShadow için. */
  windowMinutes: 60,
  /** Pencerede en az bu kadar BAŞARILI transkript yoksa STT "blocked/degraded" sayılır. */
  minTranscriptCount: 3,
  /** Pencerede STT başarı oranı (başarılı / (başarılı+başarısız)) bu yüzdenin altındaysa "degraded/blocked". */
  minSttSuccessRatePercent: 50,
} as const;

// ── Worker heartbeat (app_state) — PII İÇERMEZ, yalnız aggregate durum ───────
// worker.ts başlangıç/bitişte yazar (bu görevde CANLI app_state'e yazılmaz — yalnız kod).
export const WORKER_HEARTBEAT_KEYS = {
  lastStartedAt: "ai_call_action_worker_last_started_at",
  lastCompletedAt: "ai_call_action_worker_last_completed_at",
  lastStatus: "ai_call_action_worker_last_status", // running | completed | failed
  lastClaimed: "ai_call_action_worker_last_claimed",
  lastCompletedCount: "ai_call_action_worker_last_completed_count",
  lastFailedCount: "ai_call_action_worker_last_failed_count",
} as const;

/**
 * Şirket içi yazılı onay: shadow AÇILMADAN ÖNCE saklama/anonimleştirme süresi kararlaştırılmalı
 * (bkz. docs/ai-call-action.md "C6.3 ZORUNLU RETENTION GATE"). Kod bu süreyi UYDURMAZ/VARSAYMAZ —
 * yalnız bu app_state anahtarının (ISO zaman, onaylayan not) DOLU olup olmadığını okur.
 * Bu görevde bu anahtar CANLIDA YOK/AYARLANMADI → readiness bunu blocker olarak raporlar.
 */
export const RETENTION_GATE_APPROVED_AT_KEY = "ai_call_action_retention_gate_approved_at";

