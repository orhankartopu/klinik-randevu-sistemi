-- Mükerrer Hastalar sayfası ~5sn+ sürüyordu: her istekte 232K satırda regexp_replace ile
-- telefon anahtarı hesaplanıyordu. STORED generated kolon + index ile bir kere hesaplanır.
-- Not: bu migration 2026-08-04'te doğrudan canlıda (db-randevu) elle uygulandı; bu dosya
-- sadece iz/gelecekteki ortamlar (staging/yerel) için kayıt altına alır.
BEGIN;

ALTER TABLE patients
  ADD COLUMN IF NOT EXISTS phone_key10 varchar(10)
  GENERATED ALWAYS AS (right(regexp_replace(coalesce(phone,''), '[^0-9]', '', 'g'), 10)) STORED;

CREATE INDEX IF NOT EXISTS idx_patients_phone_key10 ON patients (phone_key10);

ANALYZE patients;

COMMIT;
