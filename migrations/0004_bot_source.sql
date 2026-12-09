-- Bot kayıtlarına reklam/organik kaynağı (gclid + utm + referrer).
-- Idempotent; geçmiş kayıtlar NULL kalır (kaynak o zaman toplanmıyordu).
ALTER TABLE bot_leads ADD COLUMN IF NOT EXISTS gclid        varchar(200);
ALTER TABLE bot_leads ADD COLUMN IF NOT EXISTS utm_source   varchar(80);
ALTER TABLE bot_leads ADD COLUMN IF NOT EXISTS utm_medium   varchar(80);
ALTER TABLE bot_leads ADD COLUMN IF NOT EXISTS utm_campaign varchar(160);
ALTER TABLE bot_leads ADD COLUMN IF NOT EXISTS referrer     varchar(160);
