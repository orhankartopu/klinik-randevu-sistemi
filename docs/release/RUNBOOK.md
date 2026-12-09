# AI Faz 1 — Production Runbook

> Sıra: Backup → Migration → Deploy → Smoke Test → Health → Cron → Shadow → Monitoring → Rollback.
> Her adım bir öncekinin BAŞARILI olduğu doğrulanmadan başlatılmaz. Komutlar `root@SUNUCU_IP`
> (panel.example.com sunucusu) üzerinde, `/opt/ac-randevu` dizininde çalıştırılır.

## Adım 0 — Ön hazırlık (deploy penceresinden önce)

1. Düşük trafik saati seçin (mesai dışı, gece 00:00 yedeğinden en az 1 saat sonra — yedek script'iyle çakışmasın).
2. `PRODUCTION_CHECKLIST.md`'yi açın, bölüm 0-1'i tamamlayın.
3. Ekibe (varsa) deploy penceresini bildirin.

## Adım 1 — Backup

```bash
# Otomatik yedeğin güncel olduğunu doğrula
ls -la /opt/backups/acrandevu-auto-*.sql.gz | tail -3

# Deploy öncesi EK manuel yedek al (atomik, mevcut script'i kullan)
bash /opt/ac-randevu/backup.sh

# Bütünlük kontrolü
gzip -t /opt/backups/acrandevu-auto-*.sql.gz && echo "yedek OK"
```
**Başarı kriteri:** yeni `.sql.gz` dosyası oluştu, `gzip -t` hatasız, boyut önceki günlerle (~17-18 MB) tutarlı.
**Başarısızsa:** DEPLOY'A DEVAM ETME. Disk alanı / DB bağlantısı kontrol edilmeden ilerlemeyin.

## Adım 2 — Migration

```bash
cd /opt/ac-randevu

# Migration'ı uygula (yalnız 1 tanesi bekliyor: stt_error_code)
docker exec -i db-randevu psql -U acrandevu -d acrandevu < scripts/migrations/20260806_call_logs_stt_error_code.sql

# Doğrula
docker exec db-randevu psql -U acrandevu -d acrandevu -c \
  "SELECT column_name FROM information_schema.columns WHERE table_name='call_logs' AND column_name='stt_error_code';"
```
**Başarı kriteri:** sorgu 1 satır döner (`stt_error_code`). `COMMIT` mesajı görülür, hata yok.
**Not:** Bu migration additive/nullable — mevcut satırları etkilemez, tablo kilidi/rewrite yapmaz, saniyeler içinde biter.
**Başarısızsa:** hata mesajını kaydedin, DEPLOY'A GEÇMEYİN (madde 0'daki risk gerçekleşir).

## Adım 3 — Deploy

```bash
cd /opt/ac-randevu
git log --oneline -1                                   # deploy edilecek commit'i doğrula

docker compose -f compose.server.yml build randevu-app
docker compose -f compose.server.yml up -d --force-recreate randevu-app

sleep 5
docker ps --filter name=randevu-app --format '{{.Names}} {{.Status}}'
docker logs randevu-app --tail 50
```
**Başarı kriteri:** container "Up", restart döngüsünde değil, loglarda DB bağlantı hatası/uncaught exception yok.
**Başarısızsa:** `docker logs randevu-app` inceleyin. Kritikse doğrudan Adım 9 (Rollback)'a geçin.

## Adım 4 — Smoke Test

`SMOKE_TESTS.md`'deki SMOKE 01-05 (temel erişilebilirlik + legacy hat) senaryolarını çalıştırın:

```bash
# 1) Site ayakta
curl -s -o /dev/null -w "%{http_code}\n" https://panel.example.com/

# 2) Legacy transcribe route hâlâ çalışıyor (migration sonrası artık hata vermemeli)
curl -s -X POST -H "x-clinic-token: <ASTERA_TOKEN>" \
  "https://panel.example.com/api/astera/transcribe?limit=1"

# 3) AI worker endpoint kimlik doğrulama (henüz cron YOK, elle test)
curl -s -o /dev/null -w "%{http_code}\n" -X POST \
  -H "x-clinic-token: <AI_CALL_ACTION_CRON_TOKEN>" \
  "https://panel.example.com/api/ai/call-action/generate"   # mode=off → {"ok":true,"claimed":0,...} beklenir
```
**Başarı kriteri:** (1) 200/3xx, (2) `{"ok":true,...}` — 500 DEĞİL, (3) 200 ve `claimed:0` (mode off olduğu için no-op).
**Başarısızsa:** Adım 9 (Rollback).

## Adım 5 — Health

1. Süperadmin olarak giriş yapın → `/yonetim/ai-cagri-aksiyon` açın.
2. Health kartını kontrol edin: Mode=`off`, STT Durumu, Worker durumu=`Kurulu değil`, blocker listesi görünüyor.
3. Admin/temsilci hesabıyla aynı URL'yi deneyin → erişim reddedilmeli (yönlendirme).
4. Rastgele bir hasta detay sayfası açın, hatasız yüklendiğini doğrulayın.

**Başarı kriteri:** Health kartı doğru veriyle render oluyor, yetkisiz roller erişemiyor, hasta sayfaları bozulmadı.

## Adım 6 — Cron

**Bu RC1'de AI worker cron'u KURULMUYOR.** Yalnız doğrulayın:
```bash
crontab -l | grep -c "ai/call-action"   # 0 dönmeli — henüz kurulmadı
crontab -l | grep "astera/transcribe"   # mevcut 10dk'lık cron hâlâ orada olmalı
```
Cron kurulumu yalnız `SHADOW_GUIDE.md`'deki 1. gün adımında, ayrı bir onayla yapılır.

## Adım 7 — Shadow (bu RC1'de YAPILMIYOR)

Mode `off` kalır. Shadow'a geçiş `SHADOW_GUIDE.md`'de ayrı, kademeli bir süreçtir — bu runbook'un kapsamı yalnız "koda güvenle deploy etmek", mode değişikliği DEĞİLDİR.

## Adım 8 — Monitoring

1. Deploy sonrası ilk 1 saat: Health kartını 15 dakikada bir kontrol edin (manuel — otomatik alerting yok).
2. `docker logs randevu-app -f` ile canlı log takip edin, beklenmeyen hata arayın.
3. `MONITORING_GUIDE.md`'deki metrik sorgularını bir kez elle çalıştırıp temel çizgiyi (baseline) kaydedin.

## Adım 9 — Rollback (gerekirse)

Ayrıntılar `ROLLBACK_GUIDE.md`'de. Özet:
```bash
# 1) Mode zaten off ise bu adıma gerek yok. Değilse:
docker exec db-randevu psql -U acrandevu -d acrandevu -c \
  "UPDATE app_state SET value='off' WHERE key='ai_call_action_mode';"

# 2) Kod rollback (önceki image'a dön)
cd /opt/ac-randevu
git log --oneline -5                       # rollback edilecek commit'i bul
git checkout <onceki-commit-hash> -- .      # veya: docker image'ı önceki tag'den yeniden ayağa kaldır
docker compose -f compose.server.yml build randevu-app
docker compose -f compose.server.yml up -d --force-recreate randevu-app

# 3) Migration GERİ ALINMAZ (additive — veri kaybı riski yok, kolon boş kalır zararsız)
```
