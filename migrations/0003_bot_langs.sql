-- Dil bazlı bot panelleri (Bot Kayıtları / İçerik Onayı).
-- Idempotent: tekrar çalıştırmak güvenlidir.

-- Kullanıcıya atanmış diller. Boş [] = hiçbiri. admin/superadmin bu alana bakılmadan tümünü görür.
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS bot_langs jsonb NOT NULL DEFAULT '[]'::jsonb;

-- KB cevaplarının dili. Mevcut 155 İngilizce cevap varsayılan 'en' alır.
ALTER TABLE kb_entries
  ADD COLUMN IF NOT EXISTS lang varchar(8) NOT NULL DEFAULT 'en';
