-- 0002_bot_leads.sql
-- avrupacerrahi.com.tr sohbet botu kayitlari (isimsiz on degerlendirme).
-- Kisisel veri yoktur: isim/telefon tutulmaz; yalniz sayfa, sikayet, sure, sonuc.
-- Uygulama: db-randevu uzerinde psql ile calistirilir ya da `pnpm db:push` ile uygulanir.
-- Idempotent: tekrar calistirmak guvenlidir.

DO $$ BEGIN
  CREATE TYPE "bot_outcome" AS ENUM ('dolduruldu', 'aradi', 'whatsapp');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "bot_leads" (
  "id"            serial PRIMARY KEY NOT NULL,
  "tenant_id"     integer NOT NULL DEFAULT 1 REFERENCES "tenants"("id"),
  "source_page"   text,
  "complaint"     text,
  "duration"      varchar(64),
  "section"       text,
  "condition_key" varchar(32),
  "outcome"       "bot_outcome" NOT NULL DEFAULT 'dolduruldu',
  "outcome_at"    timestamp,
  "created_at"    timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "bot_leads_created_at_idx" ON "bot_leads" ("created_at");
CREATE INDEX IF NOT EXISTS "bot_leads_outcome_idx"    ON "bot_leads" ("outcome");
