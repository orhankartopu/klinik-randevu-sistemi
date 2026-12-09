# AI Faz 1 — Retention Gate Onay Formu

> **Bu form doldurulup onaylanmadan `ai_call_action_mode` asla `shadow`ya (veya ötesine)
> çekilmemelidir.** Sistem bunu otomatik olarak kontrol eder:
> `getAiCallActionReadiness().readiness.blockers` içinde `RETENTION_GATE_NOT_DOCUMENTED`
> göründüğü sürece `canEnableShadow=false` kalır (bkz. `app_state.ai_call_action_retention_gate_approved_at`).
> **Bu belgede süre UYDURULMADI** — tüm süre/karar alanları kurumun dolduracağı boşluklar.

## Neden gerekli?

AI Faz 1, çağrı transkriptlerinden (maskeli/redakte edilmiş halde) yapılandırılmış çıkarım
üretir ve bunu `call_ai_suggestions` tablosunda saklar. Bu veri, ham transkript İÇERMESE de
(özet, tespit edilen itiraz, önerilen aksiyon gibi türetilmiş bilgi taşır) — KVKK kapsamında
saklama süresi kararı gerektirir. Kod bu süreyi VARSAYMAZ, sınırsız saklamaz, otomatik silme
YAPMAZ — bu, teknik değil kurumsal bir karardır.

## Doldurulacak alanlar

| Alan | Açıklama | Kurum kararı |
|---|---|---|
| **`raw_structured_output` saklama süresi** | AI'nın ham yapılandırılmış çıktısı (`call_ai_suggestions.raw_structured_output`, jsonb) — özet/itiraz/duygu vb. | `______ gün / ay` |
| **`evidence` saklama süresi** | Modelin özetini desteklemek için gösterdiği kısa transkript alıntıları (`evidence` alanı) | `______ gün / ay` |
| **`normalized_suggested_action` saklama süresi** | Politika motorunun ürettiği güvenli aksiyon önerisi | `______ gün / ay` |
| **`failed`/`invalid_output` kayıt saklama süresi** | Başarısız/geçersiz üretim denemeleri — hata ayıklama için mi tutulacak, yoksa kısa sürede silinecek mi? | `______ gün / ay` |
| **Silme/anonimleştirme sorumlusu** | Süre dolunca kim/hangi süreç siler veya anonimleştirir (elle mi, otomatik cron mu — otomatik ise AYRI bir geliştirme görevi gerekir, bu RC1 kapsamında YOK) | `______________` |
| **Onaylayan iş sahibi** | Ad-soyad, unvan | `______________` |
| **Onay tarihi** | | `____-__-__` |
| **Politika versiyonu** | Bu onayın hangi doküman/politika sürümüne dayandığı (ör. "KVKK-AI-v1") | `______________` |

## Not: şu an saklanmayan veri

- **Ham (redakte edilmemiş) transkript** `call_ai_suggestions` tablosunda HİÇ saklanmaz —
  yalnız `call_logs.transcript` (legacy hat, bu form kapsamı DIŞI, mevcut/ayrı bir KVKK kararına
  tabi). Faz C.5 tasarımı redakte transkripti yalnız **on-demand** (süperadmin isteği üzerine)
  üretir, kalıcı saklamaz.
- `inputHash` (SHA-256) saklanır ama ham metinden geri döndürülemez — fingerprint amaçlı.

## Onay sonrası teknik adım (yalnız onay ALINDIKTAN SONRA, bu formun kapsamı DIŞI)

```sql
INSERT INTO app_state (key, value)
VALUES ('ai_call_action_retention_gate_approved_at', '<ISO-tarih> — onaylayan: <ad> — politika: <versiyon>')
ON CONFLICT (key) DO UPDATE SET value = excluded.value;
```
Bu satır **bu görevde ÇALIŞTIRILMADI** — yalnız onay alındıktan sonra, ayrı bir adımda uygulanmalı.

## Durum

- [ ] Form dolduruldu
- [ ] İş sahibi onayladı
- [ ] `app_state` güncellendi (yukarıdaki SQL)
- [ ] Health kartında `RETENTION_GATE_NOT_DOCUMENTED` blocker'ı kayboldu (doğrulama adımı)

**Bu adımlardan biri bile eksikse shadow moduna GEÇİLMEMELİDİR.**
