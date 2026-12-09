# AI Faz 1 — Production Smoke Test Senaryoları

> Her senaryo: **Ön koşul → Akış → Beklenen sonuç → Doğrulama**. SMOKE 01-05 her deploy'da
> zorunlu (bkz. `RUNBOOK.md` Adım 4). SMOKE 06-20 shadow moduna geçerken/geçtikten sonra
> çalıştırılır. Hiçbiri gerçek hasta verisiyle ELLE oynanmasını gerektirmez — mevcut canlı
> trafiği gözlemleyerek veya salt-okunur sorgularla doğrulanır.

## Zorunlu — her deploy'da (mode ne olursa olsun)

**SMOKE 01 — Site erişilebilir**
Ön koşul: deploy tamamlandı.
Akış: `GET https://panel.example.com/`
Beklenen: 200 veya giriş sayfasına 3xx yönlendirme. 5xx YOK.

**SMOKE 02 — Legacy STT/özet hattı bozulmadı**
Ön koşul: migration uygulandı.
Akış: cron manuel tetiklenir → `POST /api/astera/transcribe?limit=1`
Beklenen: `{"ok":true,"islenen":...}` JSON. 500 YOK. (STT kredisi yoksa `hata:1` dönebilir, bu KABUL EDİLEBİLİR — önemli olan route'un ÇÖKMEMESİ.)
Doğrulama: `docker logs randevu-app --since 2m | grep -i error` — yalnız sınıflandırılmış kod (`STT_INSUFFICIENT_QUOTA` vb.) görünmeli, stack trace YOK.

**SMOKE 03 — AI worker endpoint kimlik doğrulama**
Akış: (a) doğru token → 200; (b) yanlış/eksik token → 401; (c) `ASTERA_TOKEN` ile dene → 401 (AI worker'da geçmez); (d) GET/PUT ile dene → 405.
Beklenen: dört durumda da doğru kod, AI worker mode=off'ta `claimed:0` döner.

**SMOKE 04 — Health kartı süperadmine görünür**
Akış: süperadmin girişi → `/yonetim/ai-cagri-aksiyon`
Beklenen: Health kartı render olur (mode ne olursa olsun), STT durumu/worker durumu/blocker listesi dolu.

**SMOKE 05 — Health kartı diğer rollere KAPALI**
Akış: admin/temsilci/vezne/hemşire/doktor ile aynı URL denenir.
Beklenen: hepsi yönlendirilir (403/307). Yanıt gövdesinde "AI Faz"/"Sistem Sağlığı" hiç geçmez.

## Mode = OFF (mevcut canlı durum)

**SMOKE 06 — Off modda worker tam no-op**
Akış: `POST /api/ai/call-action/generate` (doğru token) birden fazla kez çağrılır.
Beklenen: her seferinde `claimed:0`, `call_ai_suggestions` tablosuna hiçbir satır YAZILMAZ, `app_state`'e heartbeat bile yazılmaz (bilinçli tasarım — bkz. worker.ts yorum).
Doğrulama: `SELECT count(*) FROM call_ai_suggestions;` çağrı öncesi/sonrası aynı.

**SMOKE 07 — Off modda hasta detayında AI kartı YOK**
Akış: herhangi bir hasta sayfası, süperadmin dahil.
Beklenen: AI Taslak kartı hiç render edilmez (RSC payload'da AI verisi yok).

**SMOKE 08 — Yeni çağrı geldi → transcript oluşamadı (STT bloke) → Health bunu doğru raporluyor**
Akış: gerçek bir çağrı sisteme düşer (Astera) → 10dk cron `transcribe`'ı tetikler → STT `insufficient_quota` ile başarısız olur → `call_logs.ai_status='failed'`, `stt_error_code='STT_INSUFFICIENT_QUOTA'` yazılır → Health kartı bir sonraki yüklemede bunu yansıtır.
Beklenen: STT Durumu = "Bloke", En sık hata = `STT_INSUFFICIENT_QUOTA`, blocker listesinde `STT_INSUFFICIENT_QUOTA` + `STT_NO_RECENT_TRANSCRIPTS`. **Suggestion OLUŞMADI** (mode=off, worker hiç çalışmadı). **Operasyon/randevu/tekrar-ara kaydı OLUŞMADI.**
Doğrulama: `SELECT stt_error_code, ai_status FROM call_logs ORDER BY started_at DESC LIMIT 1;`

## Mode = SHADOW (pilot başladığında)

**SMOKE 09 — Yeni çağrı geldi → transcript oluştu → suggestion oluştu → Health güncellendi → operasyon OLUŞMADI**
Ön koşul: OpenAI kredisi yüklü, mode=shadow, cron kurulu.
Akış: çağrı → transcript (legacy hat) → AI worker cron'u transcript'i bulur → Claude ile analiz → `call_ai_suggestions` satırı `completed` → heartbeat güncellenir → Health kartında "Son suggestion" zamanı güncellenir.
Beklenen: `recalls`/`waitlist`/`appointments`/`interviews` tablolarında YENİ SATIR YOK (Faz D `active` gerektirir, shadow'da asla). `call_ai_suggestions.review_status='pending'`.

**SMOKE 10 — Shadow'da hasta detayında AI kartı hâlâ YOK**
Akış: SMOKE 09'daki hastanın detay sayfası, süperadmin ile açılır.
Beklenen: kart görünmez (yalnız review_only/active'de görünür) — merkezi `/yonetim/ai-cagri-aksiyon` ekranından incelenir.

**SMOKE 11 — Dedup: aynı çağrı iki kez işlenmez**
Akış: worker aynı `call_log_id` için ikinci kez tetiklenir.
Beklenen: `cas_one_current_per_call` kısmi-unique index nedeniyle yeni satır oluşmaz, `claimed` sayaçı bu satırı tekrar almaz.

**SMOKE 12 — Max-age penceresi çalışıyor**
Akış: 12 saatten eski, transcript'i olan bir çağrı worker'a sunulur (deterministik test verisiyle).
Beklenen: `AI_CALL_ACTION_SHADOW_MAX_AGE_HOURS` dışında kaldığı için ATLANIR, suggestion oluşmaz.

**SMOKE 13 — Örnekleme (%1) deterministik**
Akış: aynı `call_log_id` worker'ı iki farklı turda çalıştırılır.
Beklenen: her iki turda da AYNI örnekleme kararı (seçilir/seçilmez tutarlı) — `isSampled` deterministik hash'e dayanır.

**SMOKE 14 — Günlük cap aşılmıyor**
Akış: `dailyCallCap=20`'ye ulaşıldığında worker tekrar çağrılır.
Beklenen: `capReached:true`, yeni claim YAPILMAZ.

**SMOKE 15 — Geçici hata → retry; kalıcı hata → retry yok**
Akış: (a) Claude API 503/timeout döndürür → `generation_status='failed'`, bir sonraki turda retry edilir; (b) `invalid_output` (şema uymuyor) → retry EDİLMEZ, `invalid_output` olarak kalır.
Beklenen: (a) `attempts` artar, `retry_exhausted`'a kadar tekrar denenir; (b) tek seferde sonlanır.

**SMOKE 16 — Worker heartbeat doğru güncelleniyor**
Akış: worker bir tur çalışır (başarılı/başarısız fark etmez).
Beklenen: `app_state.ai_call_action_worker_last_started_at`/`_last_completed_at`/`_last_status` güncellenir; Health kartında "Worker son çalışma" zamanı yenilenir.

**SMOKE 17 — Readiness/PII sızıntısı yok**
Akış: Health kartının render ettiği HTML kaynağı taranır.
Beklenen: hasta adı/telefon/e-posta/transcript hiç geçmiyor — yalnız sayaç/durum/zaman damgası.

## Mode = REVIEW_ONLY (Faz D/E — mevcut kod, yeniden yazılmadı)

**SMOKE 18 — Hasta detayında AI kartı salt-okunur görünür**
Akış: mode=review_only, süperadmin bir hasta sayfasını açar (o hastanın `completed` suggestion'ı var).
Beklenen: kart görünür, ancak Uygula/Düzenle/Yok Say/Yeniden Analiz butonları YOK (`canMutate=false`).

**SMOKE 19 — IDOR: bir hastanın önerisi başka hastaya sızmıyor**
Akış: İki farklı hasta, ikisinin de suggestion'ı var. Hasta A'nın sayfası açılır.
Beklenen: yalnız Hasta A'nın önerisi görünür; RSC payload'da Hasta B'ye ait hiçbir veri yok.

## Mode = ACTIVE (Faz D — yalnız süperadmin, mevcut kod)

**SMOKE 20 — Active modda dahi otomatik işlem OLUŞMUYOR**
Akış: mode=active yapılır, worker suggestion üretir, kimse Uygula'ya BASMAZ.
Beklenen: `recalls`/`waitlist`/`appointments` tablolarında YENİ SATIR YOK — yalnız insan (süperadmin) "Uygula" butonuna basarsa (mevcut, bu görevde değiştirilmeyen Faz D kodu) işlem oluşur. Bu senaryo yalnız "aktif mod kendiliğinden mutasyon yaratmıyor" güvencesini doğrular.
