-- =====================================================================
--  Phase 1 — TENANT FOUNDATION (güvenli, geriye uyumlu, idempotent)
--  Amaç: mevcut tek-klinik sistemini bozmadan çok-kiracılık TEMELİ eklemek.
--  Bu migration İZOLASYON / RLS UYGULAMAZ. Yalnızca:
--    1) tenants tablosu
--    2) default tenant (id=1, 'Avrupa Cerrahi')
--    3) users.tenant_id: ADD nullable -> BACKFILL -> VERIFY -> DEFAULT 1 + NOT NULL
--  Tümü tek transaction içinde; VERIFY başarısız olursa HİÇBİR ŞEY commit edilmez.
--  Mevcut veriler SİLİNMEZ / DEĞİŞTİRİLMEZ (yalnız users.tenant_id backfill).
-- =====================================================================

BEGIN;

-- 1) tenants tablosu -----------------------------------------------------
CREATE TABLE IF NOT EXISTS tenants (
  id             serial PRIMARY KEY,
  name           text NOT NULL,
  slug           varchar(64) NOT NULL,
  status         varchar(16) NOT NULL DEFAULT 'active',
  plan           varchar(32) NOT NULL DEFAULT 'standard',
  webhook_secret varchar(80),
  created_at     timestamp NOT NULL DEFAULT now(),
  updated_at     timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS tenants_slug_uq ON tenants (slug);

-- 2) default tenant (mevcut klinik) — id=1 deterministik --------------
INSERT INTO tenants (id, name, slug)
  VALUES (1, 'Avrupa Cerrahi', 'avrupa-cerrahi')
  ON CONFLICT (slug) DO NOTHING;
-- id elle verildiği için sequence'i güncelle (sonraki tenant'lar çakışmasın)
SELECT setval(
  pg_get_serial_sequence('tenants', 'id'),
  GREATEST((SELECT COALESCE(max(id), 1) FROM tenants), 1),
  true
);

-- 3a) users.tenant_id: ADD nullable -----------------------------------
ALTER TABLE users ADD COLUMN IF NOT EXISTS tenant_id integer REFERENCES tenants(id);

-- 3b) BACKFILL: tüm mevcut kullanıcıları default tenant'a bağla --------
UPDATE users SET tenant_id = 1 WHERE tenant_id IS NULL;

-- 3c) VERIFY: null kalan / yanlış default varsa migration'ı İPTAL et ---
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM users WHERE tenant_id IS NULL) THEN
    RAISE EXCEPTION 'ABORT: backfill sonrası tenant_id NULL olan kullanıcı(lar) var';
  END IF;
  IF (SELECT id FROM tenants WHERE slug = 'avrupa-cerrahi') <> 1 THEN
    RAISE EXCEPTION 'ABORT: default tenant id 1 degil — kod DEFAULT_TENANT_ID=1 ile uyumsuz';
  END IF;
END $$;

-- 3d) SET DEFAULT + NOT NULL ------------------------------------------
--     DEFAULT 1: deploy penceresinde ESKİ kod da tenant_id vermeden
--     insert edebilsin (kesinti/yarım-durum olmasın) diye güvenlik ağı.
ALTER TABLE users ALTER COLUMN tenant_id SET DEFAULT 1;
ALTER TABLE users ALTER COLUMN tenant_id SET NOT NULL;

-- 4) centers.tenant_id: Tenant -> Center omurgası (aynı güvenli sıra) --------
--    center_id DEĞERLERİ KORUNUR; yalnız yeni tenant_id kolonu eklenir.
ALTER TABLE centers ADD COLUMN IF NOT EXISTS tenant_id integer REFERENCES tenants(id);
UPDATE centers SET tenant_id = 1 WHERE tenant_id IS NULL;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM centers WHERE tenant_id IS NULL) THEN
    RAISE EXCEPTION 'ABORT: backfill sonrasi tenant_id NULL olan center(lar) var';
  END IF;
END $$;
ALTER TABLE centers ALTER COLUMN tenant_id SET DEFAULT 1;
ALTER TABLE centers ALTER COLUMN tenant_id SET NOT NULL;

COMMIT;

-- =====================================================================
--  GERİ ALMA (yalnız acil durumda, elle):
--    ALTER TABLE users ALTER COLUMN tenant_id DROP NOT NULL;
--    ALTER TABLE users ALTER COLUMN tenant_id DROP DEFAULT;
--    -- (kolon/tablo bırakılabilir; kod DEFAULT_TENANT_ID ile yine çalışır)
-- =====================================================================
