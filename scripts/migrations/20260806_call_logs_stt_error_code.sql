-- STT (ses→metin, OpenAI) hata sınıflandırması için eklemeli, tek-kolonluk migration.
-- SADECE call_logs'a nullable bir kolon ekler; mevcut satırlar/uygulama davranışı etkilenmez.
-- Kolon boşsa (NULL) her yer eskisi gibi çalışır — kod geriye dönük uyumlu.
-- BU MIGRATION BU GÖREVDE CANLIYA UYGULANMADI (yalnız dosya olarak hazırlandı).
--
-- Kod tarafı: src/lib/db/schema.ts (callLogs.sttErrorCode) + src/lib/ai/stt-errors.ts
-- (güvenli kod seti — provider'ın ham hata metni ASLA bu kolona yazılmaz, yalnız
-- STT_AUTH_ERROR / STT_INSUFFICIENT_QUOTA / STT_RATE_LIMIT / STT_PROVIDER_TIMEOUT /
-- STT_PROVIDER_5XX / STT_AUDIO_NOT_FOUND / STT_AUDIO_INVALID / STT_EMPTY_RESULT /
-- STT_NETWORK_ERROR / STT_UNKNOWN_ERROR gibi sabit kodlardan biri yazılır).
BEGIN;

ALTER TABLE call_logs
  ADD COLUMN IF NOT EXISTS stt_error_code varchar(40);

-- Health/readiness servisinin "en sık hata kodu" ve "başarı oranı" sorgularını
-- hızlandırır (yalnız ai_status='failed' satırlarında dolu olacağı için kısmi indeks).
CREATE INDEX IF NOT EXISTS call_logs_stt_error_code_idx
  ON call_logs (stt_error_code)
  WHERE stt_error_code IS NOT NULL;

COMMIT;

-- GERİ ALMA (rollback): additive olduğu için geri almak opsiyonel/düşük risk —
--   BEGIN; DROP INDEX IF EXISTS call_logs_stt_error_code_idx;
--   ALTER TABLE call_logs DROP COLUMN IF EXISTS stt_error_code; COMMIT;
-- Kolon uygulanmadan da kod (schema.ts) mevcut olabilir; drizzle sorguları yalnız
-- bu kolonu SEÇEN/YAZAN yollar (readiness/health, transcribe route) etkilenir.
