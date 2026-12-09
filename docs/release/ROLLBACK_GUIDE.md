# AI Faz 1 — Rollback Guide

> Hedef: en kötü senaryoda **5 dakika içinde** AI Faz 1'i tamamen zararsız hale getirmek.
> Sistemin tasarım ilkesi bunu kolaylaştırıyor: `ai_call_action_mode` tek bir `app_state`
> anahtarı; `off` olduğunda worker no-op, hasta detayında kart görünmez, legacy hat (STT/özet/
> interviews) HİÇ etkilenmez. **Rollback = veri silme DEĞİLDİR** — tablo/veri korunur.

## Seviye 1 — Mode kapat (30 saniye, en sık ihtiyaç)

```bash
docker exec db-randevu psql -U acrandevu -d acrandevu -c \
  "UPDATE app_state SET value='off' WHERE key='ai_call_action_mode';"

# Doğrula
docker exec db-randevu psql -U acrandevu -d acrandevu -c \
  "SELECT value FROM app_state WHERE key='ai_call_action_mode';"   # 'off' dönmeli
```
**Etki:** worker bir sonraki tetiklemede hemen no-op olur (kod her çağrıda mode'u taze okur,
restart GEREKMEZ). Hasta detayı kartları render edilmeyi bırakır (bir sonraki sayfa
yüklemesinde). Merkezi `/yonetim/ai-cagri-aksiyon` ekranı "kapalı" bilgi kartına döner.
**Bu, DB row'u yoksa/erişilemezse bile güvenlidir**: `getAiCallActionMode()` DB hatasında
`catch` ile `DEFAULT_FEATURE_MODE = "off"` döner — fail-safe tasarım.

## Seviye 2 — Cron'u durdur (mode kapatmaya ek, shadow pilotu sırasında cron kurulmuşsa)

```bash
crontab -l > /tmp/crontab-backup-$(date +%s).txt   # önce yedekle
crontab -l | grep -v "ai/call-action" | crontab -   # AI worker satırını çıkar
crontab -l   # doğrula — satır yok
```
**Not:** Seviye 1 zaten worker'ı no-op yapar; bu adım yalnız gereksiz HTTP çağrılarını/log
gürültüsünü keser, ZORUNLU değildir.

## Seviye 3 — Token iptali (şüpheli/kötüye kullanım durumunda, en agresif)

```bash
# .env.prod içinde AI_CALL_ACTION_CRON_TOKEN'ı boşalt veya değiştir
sed -i 's/^AI_CALL_ACTION_CRON_TOKEN=.*/AI_CALL_ACTION_CRON_TOKEN=/' /opt/ac-randevu/.env.prod
docker compose -f /opt/ac-randevu/compose.server.yml up -d --force-recreate randevu-app
```
**Etki:** `/api/ai/call-action/generate` artık HERKESE (doğru eski token dahil) 503 döner —
`CRON_TOKEN_ENV` boşsa route kendini kapatıyor (kod: `if (!process.env[CRON_TOKEN_ENV]) return 503`).
**Ne zaman kullanılır:** token sızıntısı şüphesi varsa (Seviye 1 yeterliyse buna gerek yok).

## Seviye 4 — Kod rollback (deploy edilen değişiklik kendisi sorunluysa)

```bash
cd /opt/ac-randevu
git log --oneline -10                        # rollback hedefi commit'i belirle
git revert --no-edit <sorunlu-commit-hash>    # TERCİH EDİLEN: yeni bir "geri alma" commit'i
# veya (yalnız gerekirse, dikkatli): git checkout <onceki-commit> -- .
docker compose -f compose.server.yml build randevu-app
docker compose -f compose.server.yml up -d --force-recreate randevu-app
```
**Migration GERİ ALINMAZ** (`stt_error_code` additive — eski kod bu kolonu hiç okumaz/yazmaz,
varlığı zararsızdır). Yalnız suggestion verisi tamamen gereksizse ve hiç kullanılmadıysa
`DROP TABLE call_ai_suggestions` DEĞERLENDİRİLEBİLİR ama **varsayılan olarak YAPILMAZ** — veri
korunur, ileride forward-fix ile devam edilir (bkz. `docs/ai-call-action.md` C.11/C5.10).

## Doğrulama (her seviyeden sonra)

```bash
# 1) Legacy hat etkilenmedi mi?
curl -s -X POST -H "x-clinic-token: <ASTERA_TOKEN>" "https://panel.example.com/api/astera/transcribe?limit=1"

# 2) Site ayakta mı?
curl -s -o /dev/null -w "%{http_code}\n" https://panel.example.com/

# 3) Health kartı "off" gösteriyor mu?
# Süperadmin ile /yonetim/ai-cagri-aksiyon aç, Mode alanını kontrol et.

# 4) Yeni suggestion üretimi durdu mu?
docker exec db-randevu psql -U acrandevu -d acrandevu -c \
  "SELECT max(created_at) FROM call_ai_suggestions;"   # rollback sonrası ilerlemiyor olmalı
```

## Karar ağacı — hangi seviye ne zaman?

```
Sorun nedir?
├─ AI yanlış/beklenmedik davranıyor, ama site/legacy hat sağlam
│   └─ Seviye 1 (mode=off) YETERLİ
├─ Cron gürültü/gereksiz yük yapıyor
│   └─ Seviye 1 + Seviye 2
├─ Token/güvenlik şüphesi
│   └─ Seviye 1 + Seviye 3
├─ Deploy edilen KOD site geneli hata veriyor (AI'dan bağımsız da olabilir)
│   └─ Seviye 4 (kod rollback) — ayrıca Seviye 1
└─ Hiçbiri yetmiyor / DB bütünlüğü şüpheli
    └─ Yedekten geri yükleme (bkz. PRODUCTION_CHECKLIST.md madde 2, backup.sh çıktısı)
```
