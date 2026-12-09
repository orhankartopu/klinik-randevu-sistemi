# AI Faz 1 — Shadow Pilot Planı (İlk Hafta)

> **Ön koşul (shadow açılmadan ÖNCE, istisnasız):** OpenAI kredisi yüklü VE `stt-smoke.ts`
> başarılı VE retention gate onayı `app_state`'e yazılı VE `PRODUCTION_CHECKLIST.md` tamamen
> işaretli. Bunlardan biri eksikse gün 1'e BAŞLAMA.
>
> Başlangıç konfigürasyonu (mevcut `.env.prod` ile uyumlu, `config.ts::WORKER` içinde
> tanımlı): `mode=shadow`, `batchSize=1`, `concurrency=1`, `samplePercent=1`,
> `maxAgeHours=12`, `dailyCallCap=20`, `dailyCostCapUsd=2`.

## 1. Gün — Cron kurulumu + ilk gözlem

**Sabah:**
1. Cron ekle (bkz. `docs/ai-call-action.md` S.8 — 10 dakikalık aralık önerisi):
   ```
   */10 * * * * curl -s -X POST -H "x-clinic-token: <AI_CALL_ACTION_CRON_TOKEN>" "https://panel.example.com/api/ai/call-action/generate" >/dev/null 2>&1
   ```
2. Mode'u shadow yap: `UPDATE app_state SET value='shadow' WHERE key='ai_call_action_mode';`
3. İlk cron turunu bekle (en fazla 10dk), heartbeat'in güncellendiğini doğrula.

**İzlenecek:** worker gerçekten claim ediyor mu (`claimed>0`), `capReached` hiç `true` olmuyor
mu (olmalıdır — hacim düşük), `failed`/`invalid_output` var mı.
**Eşik:** ilk gün herhangi bir `failed`/`invalid_output` sıfır olmalı DEĞİL ama **%50'yi
geçmemeli** — geçerse HEMEN mode=off (bkz. `ROLLBACK_GUIDE.md` Seviye 1).
**Akşam:** Health kartı + `MONITORING_GUIDE.md` SQL'leri ile gün özeti çıkar.

## 2. Gün — Doğrulama derinleştirme

**İzlenecek:** dün oluşan `completed` suggestion'ların birkaçı `/yonetim/ai-cagri-aksiyon`
ekranından ELLE incelenir (özet doğru mu, tedavi/itiraz sınıflandırması makul mu, önerilen
aksiyon mantıklı mı — YALNIZ İNCELEME, uygulama YOK çünkü mode=shadow'da buton bile yok).
**Eşik:** `invalid_output` oranı < %20 (bkz. `INCIDENT_GUIDE.md` W1). Latency ortalama makul
(<10sn beklenir, `providerTimeoutMs=45000`).

## 3. Gün — Maliyet/hacim trendi

**İzlenecek:** `usageToday.costUsd` üç günlük trend — `dailyCostCapUsd=$2`'ye yaklaşıyor mu.
Örnekleme %1 ile ~1170 çağrı/gün'de ~12 aday, çoğu gün cap'e ulaşılmaması beklenir.
**Eşik:** ortalama maliyet/suggestion makul mü (`estimated_cost_usd` — Claude Sonnet fiyatına göre).

## 4. Gün — Dayanıklılık

**İzlenecek:** worker heartbeat'te hiç `blocked`/`failed` yok mu (3 gündür kesintisiz
çalışıyor mu). Cron gerçekten her 10 dakikada bir tetikleniyor mu (log ile doğrula).
**Eşik:** heartbeat kesintisi (>15dk ardışık `not scheduled` görünümü) YOK.

## 5. Gün — Hafta sonu değerlendirme

**Toplam metrikler (5 günlük):**
- Toplam claim/completed/failed/invalid_output sayısı.
- Ortalama latency, toplam maliyet.
- `policy_reject_ratio` (kaç öneri `no_action`'a düştü — bu normal, AI'nın "emin değilim"
  demesi güvenlik özelliğidir, arıza değil).
- Süperadmin gözden geçirmesinde "makul" bulunan öneri oranı (öznel, elle notlanır).

**Karar noktası:**
```
5 gün sorunsuz (eşikler aşılmadı, kritik incident yok)?
├─ EVET → review_only'e geçiş DEĞERLENDİRİLEBİLİR (ayrı onay + ayrı görev gerektirir —
│         hasta detayında kart görünür hale gelir, hâlâ salt-okunur)
└─ HAYIR → shadow'da bir hafta daha devam et VEYA sorunu kökten çöz, tekrar 1. günden başla
```
**`active` moduna (Uygula butonu aktif) geçiş bu 1 haftalık plan kapsamı DIŞINDADIR** —
review_only'de en az birkaç gün daha gözlem sonrası, AYRI bir kurumsal karar gerektirir.
Faz D kodu zaten mevcut (bu görevde yazılmadı) ama aktivasyon kararı teknik değil operasyoneldir.

## Her gün ortak: acil durdurma kriteri

Aşağıdakilerden HERHANGİ BİRİ görülürse gün beklenmeden **hemen** `ROLLBACK_GUIDE.md` Seviye 1:
- Süperadmin olmayan bir rol AI verisi görüyor (IDOR/yetki ihlali).
- Hasta verisi (transcript/isim/telefon) loglarda/hata mesajlarında görünüyor.
- `dailyCostCapUsd` beklenmedik şekilde aşıldı (cap mekanizması bozuk olabilir).
- Worker sürekli `failed` heartbeat üretiyor.
