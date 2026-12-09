-- =====================================================================
--  Phase 2B-1 — DATABASE TENANT FOUNDATION (operasyonel + AI/analytics)
--  16 tabloya tenant_id ekler. YALNIZCA schema + backfill + FK.
--  İZOLASYON / RLS / QUERY DEĞİŞİKLİĞİ YOK (sonraki fazlar).
--
--  Backfill mantığı (Phase 2A + ölçüm ile doğrulandı): sistem TEK tenant (yalnız
--  tenant 1). Tüm center'lar tenant 1; center_id→centers.tenant_id mismatch = 0;
--  call_logs orphan (patient_id NULL) = 0. Dolayısıyla her satırın chain-çözümlü
--  tenant'ı = 1 = DEFAULT. Bu yüzden 232k/235k satırı REWRITE eden ağır UPDATE
--  yerine METADATA-ONLY "ADD COLUMN NOT NULL DEFAULT 1" kullanılır (PG16: sabit
--  default'lu kolon ekleme tabloyu yeniden yazmaz) → canlı sistemde kilit minimal.
--
--  FK: önce NOT VALID (anlık), sonra ayrı VALIDATE (SHARE UPDATE EXCLUSIVE —
--  okuma/yazmayı engellemez). Idempotent; mevcut veri SİLİNMEZ/DEĞİŞTİRİLMEZ.
--  DOKUNULMAYAN: app_state (Phase 8), diğer 15 tablo (kapsam dışı).
-- =====================================================================

BEGIN;
DO $$
DECLARE
  t text;
  tbls text[] := ARRAY[
    'patients','appointments','interviews','recalls','reminders','waitlist',
    'inquiries','nurse_followup_notes','call_logs','call_ai_suggestions',
    'ai_reports','rep_evaluations','rep_coaching','training_sessions',
    'activity_logs','ad_spend'
  ];
BEGIN
  FOREACH t IN ARRAY tbls LOOP
    -- ADD nullable? Metadata-only NOT NULL DEFAULT 1 = ADD+BACKFILL+DEFAULT+NOTNULL atomik.
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS tenant_id integer NOT NULL DEFAULT 1', t);
    -- FK NOT VALID (idempotent)
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = t || '_tenant_id_fkey') THEN
      EXECUTE format(
        'ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY (tenant_id) REFERENCES tenants(id) NOT VALID',
        t, t || '_tenant_id_fkey');
    END IF;
  END LOOP;
END $$;
COMMIT;

-- FK doğrulama (ayrı; kilit dostu). Idempotent — zaten valid ise atlar.
DO $$
DECLARE
  t text;
  tbls text[] := ARRAY[
    'patients','appointments','interviews','recalls','reminders','waitlist',
    'inquiries','nurse_followup_notes','call_logs','call_ai_suggestions',
    'ai_reports','rep_evaluations','rep_coaching','training_sessions',
    'activity_logs','ad_spend'
  ];
BEGIN
  FOREACH t IN ARRAY tbls LOOP
    IF EXISTS (SELECT 1 FROM pg_constraint
               WHERE conname = t || '_tenant_id_fkey' AND NOT convalidated) THEN
      EXECUTE format('ALTER TABLE %I VALIDATE CONSTRAINT %I', t, t || '_tenant_id_fkey');
    END IF;
  END LOOP;
END $$;

-- =====================================================================
--  GERİ ALMA (acil, elle) — her tablo için:
--    ALTER TABLE <t> DROP CONSTRAINT IF EXISTS <t>_tenant_id_fkey;
--    ALTER TABLE <t> ALTER COLUMN tenant_id DROP NOT NULL;
--    ALTER TABLE <t> ALTER COLUMN tenant_id DROP DEFAULT;
--    -- (kolon bırakılabilir; hiçbir sorgu tenant_id kullanmıyor — davranış değişmez.)
-- =====================================================================
