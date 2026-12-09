# AI Faz 1 — Release Candidate RC1 — Release Notes

**Tarih:** 2026-08-06
**Kapsam:** Production'a güvenli çıkış hazırlığı (kod DEĞİL — dokümantasyon + minimum doğrulama).
**Önceki teknik iş:** commit `657ea0e` ("STT readiness ve süperadmin call insight card") ve
öncesindeki tüm AI Faz 1 çalışması (Faz B/C/C.5/D/E — bkz. `docs/ai-call-action.md`).

## Bu RC1'de DEĞİŞEN

- Hiçbir yeni AI özelliği, UI, migration, Apply/Edit/Dismiss kodu, prompt/policy/model/
  sampling/cost-limit değişikliği YOK (görev kısıtı — bilinçli).
- `docs/release/` altına 8 yeni operasyon dokümanı eklendi (bu commit'in içeriği).
- **Kod değişikliği yok** (bu RC1 kapsamında) — repository zaten `82cddb5` HEAD'de, ondan
  hiçbir satır değişmedi.

## Mevcut durum özeti (RC1 hazırlığı sırasında doğrulandı)

- **AI Faz 1 kodu** (Faz B/C/C.5/D/E) commit edilmiş durumda ve **zaten üretim imajına dahil**
  — ancak bu, İLGİSİZ sonraki deploy'lar (dashboard/sidebar/telefon-arama düzeltmesi)
  aracılığıyla oldu, bu RC1'in kendisi hiçbir deploy YAPMADI.
- `ai_call_action_mode = off` (canlı, değişmedi).
- AI worker cron'u KURULU DEĞİL.
- **🔴 1 migration bekliyor**: `20260806_call_logs_stt_error_code.sql` — additive, canlıya
  UYGULANMADI. Kodu zaten canlıda olduğu için bu bir risk taşıyor (bkz. `PRODUCTION_CHECKLIST.md`
  madde 0, `RUNBOOK.md` Adım 2).
- STT hattı OpenAI kredi/kota tükenmesiyle bloke (`STT_INSUFFICIENT_QUOTA`) — kod dışı, ops
  aksiyonu gerektirir.
- Retention gate onayı henüz `app_state`'e YAZILMADI — shadow açılmadan önce zorunlu.

## Bilinen sınırlamalar (bilinçli, bu RC1 kapsamında değişmedi)

- Otomatik alerting/monitoring servisi yok — yalnız Health kartı + elle SQL (`MONITORING_GUIDE.md`).
- `ai_call_action_mode`'u değiştirecek admin arayüzü yok — yalnız doğrudan DB erişimi.
- `phone2` alanı için ayrı bir `phone2_key10` STORED kolonu yok (bu AI Faz 1 ile ilgisiz,
  ayrı bir düzeltmede — `82cddb5` — fonksiyonel indeksle çözüldü, materialize edilmedi).

## Yeni dokümanlar

| Dosya | İçerik |
|---|---|
| `PRODUCTION_CHECKLIST.md` | ~50 maddelik deploy öncesi kontrol listesi |
| `RUNBOOK.md` | Backup→Migration→Deploy→Smoke→Health→Cron→Shadow→Monitoring→Rollback sırası |
| `SMOKE_TESTS.md` | 20 smoke test senaryosu (zorunlu + mode-bazlı) |
| `MONITORING_GUIDE.md` | Metrik/panel tasarımı + elle çalıştırılabilir SQL |
| `INCIDENT_GUIDE.md` | Critical/Warning/Info alert listesi + müdahale akışı |
| `ROLLBACK_GUIDE.md` | 4 seviyeli rollback (mode kapat → cron durdur → token iptal → kod rollback) |
| `SHADOW_GUIDE.md` | İlk hafta gün gün pilot planı |
| `OPERATIONS_GUIDE.md` | İlk 30 gün günlük/haftalık/aylık rutin |
