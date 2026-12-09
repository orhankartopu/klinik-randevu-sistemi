# AI Faz 1 — Production Alert Listesi & Incident Guide

> **Bugün otomatik alerting YOK** (bkz. `MONITORING_GUIDE.md` madde 5). Bu liste, (a) elle
> izleme sırasında "bunu görürsen ne yap" rehberi, (b) ileride otomatikleştirilecek alert
> kurallarının tanımıdır. Şiddet seviyeleri: **Critical** (hemen müdahale/rollback düşün),
> **Warning** (gün içinde incele), **Info** (haftalık gözden geçirmede not al).

## Kritik (Critical)

| # | Koşul | Anlamı | İlk müdahale |
|---|---|---|---|
| C1 | STT 30+ dakika hiç transkript üretmiyor (`stt.status='blocked'` VE `callsLast24h>0`) | STT hattı tamamen durdu (kredi/kota/auth) | OpenAI hesap/faturalandırma kontrolü; `STT_INSUFFICIENT_QUOTA`/`STT_AUTH_ERROR` ise ops müdahalesi (kod değil) gerekir |
| C2 | Worker heartbeat 10+ dakika yok (mode≠off olduğu halde `worker.lastRunAt` ilerlemiyor) | Cron durmuş veya worker process çöküyor | `crontab -l` ile cron var mı kontrol; `docker logs randevu-app` çakışma/hata ara |
| C3 | Worker son turda `status='failed'` (heartbeat) | Worker çalışırken istisna fırlattı | Log incele; geçiciyse bir sonraki turu bekle, kalıcıysa mode=off (bkz. `ROLLBACK_GUIDE.md`) |
| C4 | Günlük maliyet limitinin %100'üne ulaşıldı (`usageToday.costUsd >= limits.dailyCostCapUsd`) | Worker kendi capini uyguluyor ama limit dolu — yeni üretim durdu | Beklenen davranış (güvenlik freni çalıştı); limiti artırmak İSTEĞE BAĞLI karar, aceleye getirilmez |
| C5 | Migration uygulanmadan STT hata-kaydı yazma denemesi (`stt_error_code` kolonu yok hatası loglarda) | Deploy sırası ihlal edilmiş (bkz. `PRODUCTION_CHECKLIST.md` madde 0) | Migration'ı HEMEN uygula, sorunu 10dk içinde kendiliğinden düzelir |
| C6 | Süperadmin olmayan bir rolün AI verisi gördüğüne dair rapor/kanıt | Yetkilendirme ihlali — ciddi güvenlik olayı | Hemen mode=off, olay kaydı tut, kod incelemesi başlat (bkz. Faz C.6/C6.2 tasarım ilkesi) |

## Uyarı (Warning)

| # | Koşul | Anlamı | İlk müdahale |
|---|---|---|---|
| W1 | AI `invalid_output` oranı son 24s'te %20'yi geçti | Model çıktısı beklenen şemaya sık uymuyor | `invalid_reason` dağılımını incele (`MONITORING_GUIDE.md` SQL) — prompt/model sorunu olabilir (bu RC1'de DEĞİŞTİRİLMEZ, yalnız gözlem) |
| W2 | Günlük maliyet %80'e ulaştı | Limite yaklaşılıyor | Hacim/örnekleme oranını gözden geçir, henüz aksiyon gerekmez |
| W3 | `failed`/`retry_exhausted` oranı son 24s'te %15'i geçti | Geçici sağlayıcı sorunları (timeout/5xx) sık | Anthropic durum sayfasını kontrol et |
| W4 | STT başarı oranı eşiğin (`minSttSuccessRatePercent`, varsayılan %50) altında ama tamamen 0 değil | Kısmi STT bozulması | STT_RATE_LIMIT/5XX gibi geçici kodlar mı baskın, `topErrorCode` kontrol et |
| W5 | `policy_reject_ratio` (no_action'a düşürülen) son 24s'te %70'i geçti | AI önerileri çoğunlukla güvenli varsayılana düşüyor — düşük sinyal | Örnekleme/model kalitesi gözden geçirilebilir (RC1 kapsamı DIŞI, not al) |
| W6 | `RETENTION_GATE_NOT_DOCUMENTED` blocker'ı hâlâ aktif ve shadow açılmak isteniyor | Kurumsal onay eksik | Shadow AÇMA, önce onay al |

## Bilgi (Info)

| # | Koşul | Not |
|---|---|---|
| I1 | `WORKER_NOT_SCHEDULED` blocker'ı (mode=off veya cron henüz kurulmadıysa) | Beklenen — henüz shadow'a geçilmedi |
| I2 | `STT_NO_RECENT_TRANSCRIPTS` blocker'ı | Mevcut gerçek durum (STT bloke); OpenAI kredisi yüklenene kadar sürekli görülecek |
| I3 | Model/provider dağılımında `cheap` model kullanımı %0 | Beklenen — `USE_CHEAP_MODEL=false` (bu RC1'de değiştirilmedi) |

## Genel incident akışı

1. **Tespit** — Health kartı / manuel log inceleme / kullanıcı raporu.
2. **Sınıflandır** — yukarıdaki tablodan şiddet belirle.
3. **Critical ise** → `ROLLBACK_GUIDE.md`'yi aç, 5 dakikalık prosedürü uygulamayı DEĞERLENDİR (her Critical rollback gerektirmez — örn. C4 zaten kendi kendini koruyor).
4. **Kayıt** — ne oldu, ne zaman, hangi aksiyon alındı, `docs/release/` altına veya mevcut Denetim Günlüğü'ne not düş.
5. **Kök neden** — kalıcıysa (kod değişikliği gerekiyorsa) bu RC1 kapsamı DIŞINDA ayrı bir görev olarak planla.
