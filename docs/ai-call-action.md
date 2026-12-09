# AI Faz 1 — Çağrı → Aksiyon (mimari, güvenlik, runbook)

> Durum (2026-08-06 itibarıyla, canlı denetimle doğrulandı): Faz B/C/C.5/D/E **kod olarak
> mevcut ve committed** (bkz. git log — `7eb66f3` Faz D, `69c87c3` Faz E). `call_ai_suggestions`
> migrationı **CANLI DB'de UYGULANMIŞ** (tablo mevcut, doğrulandı). Hasta detayındaki AI Taslak
> kartı (`components/hastalar/ai-suggestion-card.tsx`) canlı `hastalar/[id]` sayfasına **bağlı**.
> `ai_call_action_mode` canlıda **off** (bu görev kapsamında `active`de bulunup `off`a geri
> alındı — bkz. "STT Readiness" bölümü). STT (ses→metin) hattı **kredi/kota tükenmesi nedeniyle
> bloke** — bkz. aşağıdaki "STT Readiness" bölümü; bu nedenle mode ne olursa olsun yeni
> suggestion üretilemiyor (girdi/transkript yok).

## 1. Amaç
Astera çağrısını, süperadminin tek tıkla onayladığı **yapılandırılmış aksiyona** çevirmek
(Tekrar Ara / Bekleme / Randevu taslağı / Kapanış incelemesi). Chatbot değildir; AI hastayla
konuşmaz, tanı/fiyat/vaat üretmez, süperadmin onayı olmadan kayıt oluşturmaz.

## 2. Temel mimari ilke (ADR-001)
**AI karar veren tek otorite değildir.**
1. AI transkriptten yapılandırılmış GERÇEKLER çıkarır (güvenilmez).
2. Deterministik `CallActionPolicy` (TypeScript) doğrular, güvenli aksiyona indirger ya da düşürür.
3. Süperadmin taslağı aynen/düzenleyerek uygular ya da reddeder.
4. AI önerisi ile uygulanan gerçek aksiyon **AYRI** saklanır (öğrenme döngüsü).
5. Her işlem denetim günlüğüne yazılır.
> Gerekçe: sağlık/operasyon bağlamında modelin halüsinasyonu doğrudan işleme dönüşmemeli.
> İş kuralları koda (test edilebilir) taşınır; model yalnız sınıflandırıcı/çıkarım yardımcısıdır.

## 3. Veri akışı
```mermaid
flowchart LR
  A[Astera kaydı] --> B[Transkript / OpenAI]
  B --> R[PII maskeleme / redactTranscript]
  R --> M[AI çıkarım / tool_use]
  M --> V[Runtime doğrulama / validateCallInsight]
  V --> P[Politika motoru / normalizeSuggestion]
  P --> S[(call_ai_suggestions - versiyonlu)]
  S --> H[Süperadmin inceleme]
  H --> T[Transaction + idempotency apply]
  T --> AU[Denetim günlüğü]
  T --> ME[Ölçüm / maliyet]
```

## 4. Veri modeli
Yeni **eklemeli** tablo `call_ai_suggestions` (migration: `scripts/migrations/20260803_call_ai_suggestions.sql`).
`call_logs` / `interviews` DEĞİŞTİRİLMEDİ (büyük tabloda lock/rewrite yok). "Güncel öneri"
partial-unique index ile türetilir: `WHERE superseded_at IS NULL`.
- `raw_structured_output` = AI ham çıktısı · `normalized_suggested_action` = politika çıktısı ·
  `applied_action` = süperadminin GERÇEKTEN uyguladığı (üçü AYRI).
- Provenance: `model_name`, `prompt_version`, `schema_version`, token/cost/latency.
- `idempotency_key` UNIQUE → çift uygula engeli. `generation_version` → yeniden analiz eskiyi ezmez (superseded).

## 5. AI çıktı şeması + politika
- Şema: `src/lib/ai/call-action/prompt.ts` (tool_use, zorunlu enum'lar) + `schema.ts` (ikinci-katman runtime doğrulama).
- Politika: `policy.ts` — güven eşikleri (config), Europe/Istanbul tarih normalizasyonu, geçmiş/uzak tarih reddi,
  tedavi doğrulama (tahmin yok), tip-özel güvenlik (randevu/kapanış asla doğrudan), playbook seçimi.
- Serbest satış/tıbbi metin ASLA geçmez: not yalnız onaylı **playbook** + tarafsız özetten üretilir (`playbooks.ts`).

## 6. Güvenlik & KVKK
- **PII maskeleme** (`redact.ts`): telefon/e-posta/TC/kart/adres → yer tutucu; modele maskeli metin gider.
- Ham transkript/PII **log'a yazılmaz**; hata mesajları hasta içeriği taşımaz; analytics'te PII yok.
- AI verisi **yalnız süperadmine** görünür; evidence gerektiğinde açılır.
- Prompt injection: transkript güvenilmez veri; runtime doğrulama enjekte alanları eler.
- **Retention:** mevcut sistemde tanımlı politika yok → ÖNERİ: transkript/suggestion için N-günlük saklama + eski
  kayıtların anonimleştirilmesi (Faz 2 / operasyon kararı).

## 7. Feature mode + yalnızca süperadmin
`app_state.ai_call_action_mode` ∈ {off, shadow, review_only, active} (`mode.ts`). Varsayılan off.
KESİN ERİŞİM: `rol === superadmin` **VE** feature mode ilgili işlemi mümkün kılıyor (`guard.ts`).
İstemci rolüne güvenilmez; sayfa/RSC/API/server-action/servis girişlerinde server-side kontrol.
Yetkisiz → 403; response'ta summary/transcript/objection/evidence/suggestedAction/raw YOK; IDOR yok.
- off: yeni katman kapalı; mevcut transkripsiyon/özet hattı aynen çalışır.
- shadow: arka planda üretim + versiyonlu kayıt; kart hiçbir role görünmez; yalnız süperadmin değerlendirme ekranı.
- review_only: kart yalnız süperadminde; veri değiştiren butonlar kapalı.
- active: yalnız süperadmin uygula/düzelt/yok say/yeniden analiz; randevu/kapanış yine insan onaylı.

## 8. Migration & güvenli deploy runbook
1. Migration'ı KONTROLLÜ uygula: `psql < scripts/migrations/20260803_call_ai_suggestions.sql`
   (yalnız yeni tablo; mevcut akışa etki yok).
2. Kodu deploy et; `ai_call_action_mode` **off** kalsın. Mevcut çağrı akışı değişmemeli — doğrula.
3. `shadow` yap; süperadmin değerlendirme ekranından kalite/latency/maliyet/güvenlik logunu incele.
4. `review_only` yap; hasta detayındaki kartı yalnız süperadmin incelesin.
5. `active` yap; uygula/düzelt/yok say yalnız süperadmin. **Diğer rollere yayılım yok** (ayrı gelecek faz).

## 9. Rollback
- Flag `off` → yeni katman tamamen kapanır; mevcut CRM eksiksiz çalışır.
- Migration geri: `BEGIN; DROP TABLE IF EXISTS call_ai_suggestions; COMMIT;`
- Tablo yokluğu ana akışı KIRMAZ (kod tablo yoksa güvenli davranır — Faz C'de garanti edilecek).

## 10. Model & prompt sürümleme, maliyet
`config.ts`: MODELS (strong=claude-sonnet-5, cheap=claude-haiku), COST_MAP (fiyat kod içinde değil),
PROMPT_VERSION, OUTPUT_SCHEMA_VERSION. Her öneride model+prompt+schema sürümü saklanır.
Ucuz modele geçiş `USE_CHEAP_MODEL` flag'i + shadow karşılaştırma ile (Faz C).

## 11. Testler
`tests/callaction-policy.test.ts` + `tests/callaction-safety.test.ts` — 36+ senaryo:
şema doğrulama, enum reddi, güven eşikleri, tarih (geçmiş/relative/uzak), tedavi doğrulama,
tüm aksiyon-politika dalları, PII maskeleme, maliyet, prompt-injection=veri. **42/42 yeşil, tsc 0 hata.**

## 12. Bilinen sınırlamalar / henüz yapılmayan (Faz C–G)
- AI çağrı fonksiyonu + transcribe cron entegrasyonu + versiyonlu persist (Faz C).
- Apply/edit/dismiss/reanalyze servisleri (transaction+idempotency+audit) (Faz D).
- Hasta detayı AI Taslak kartı + süperadmin değerlendirme ekranı + ham çıktı görünümü (Faz E).
- Ölçüm event'leri + admin sorguları (Faz F).
- Integration + E2E (rol/IDOR/mode) testleri (Faz G).
- Retention politikası kararı; async kalite skoru (ayrı flag, Faz sonrası).

---

# FAZ C — Bağımsız Shadow Üretim Hattı (uygulandı, deploy edilmedi)

## C.1 Entegrasyon mimarisi: neden bağımsız worker
Mevcut `/api/astera/transcribe` route'unu BÜYÜTMEDİK. Yeni üretim ayrı bir internal
endpoint'te: **`POST /api/ai/call-action/generate`**. Böylece yeni hattın hatası mevcut
legacy hattı (transcribe → summarizeCall → interviews → call_logs.summary/aiStatus) HİÇ
etkilemez. İki hat farklı tabloları yazar; kesişmez.

```mermaid
flowchart TB
  subgraph LEGACY["Mevcut üretim hattı - DEĞİŞMEDİ"]
    A1[Astera] --> A2[transcribe] --> A3[summarizeCall] --> A4[interviews + call_logs.summary/aiStatus]
  end
  subgraph PHASEC["Faz C - bağımsız shadow"]
    B1[Transkriptli uygun çağrı] --> B2[claim ON CONFLICT] --> B3[PII redaction] --> B4[tool_use çıkarım]
    B4 --> B5[runtime doğrulama] --> B6[CallActionPolicy] --> B7[(call_ai_suggestions versiyonlu)] --> B8[metrik/maliyet]
  end
  A2 -. transcript üretir .-> B1
  PHASEC -. hatası .-x LEGACY
```

## C.2 Cron kimlik doğrulama (MAKİNE ≠ İNSAN)
Worker bir **kullanıcı oturumu değildir**. Auth = mevcut cron standardı: `x-clinic-token == ASTERA_TOKEN`.
`requireSuperadmin` UYGULANMAZ (aksi hâlde otomatik worker çalışamaz). İnsan endpoint'leri (Faz D/E)
`requireSuperadmin` + mode kullanır. Cron secret istemciye gitmez, log'a yazılmaz.
Route middleware'de yalnız `/api/ai/call-action/generate` public (kendi token'ı ile); Faz D insan
endpoint'leri public DEĞİL.

## C.3 Mode semantiği (Faz C)
- **off**: yeni üretim yok (worker no-op). **Legacy transkripsiyon/özet AYNEN çalışır** — off legacy'yi kapatmaz.
- **shadow / review_only / active**: worker üretir + `call_ai_suggestions`'a yazar. Faz C'de üçü de
  yalnız üretir; operasyonel kayıt (tekrar-ara/bekleme/randevu/kapanış) OLUŞTURMAZ, UI yok, apply yok.

## C.4 Backfill YOK — aktivasyon watermark
`app_state.ai_call_action_min_call_created_at` ilk çalışmada `now`'a kilitlenir. Worker yalnız
`call_logs.started_at >= watermark` çağrıları işler → 35.000+ eski çağrı OTOMATİK backfill EDİLMEZ.
Kontrollü tarihsel backfill ayrı, süperadmin-only, limitli bir gelecek iştir (bu görevde YOK).

## C.5 Korkuluklar (config.WORKER — hardcode dağıtılmadı)
batchSize=5, concurrency=2, maxAttempts=3, minTranscriptChars=100, maxTranscriptChars=12000,
providerTimeoutMs=45000, **dailyCallCap=300**, **dailyCostCapUsd=10**, leaseMinutes=15.
Rolling 24s completed sayısı veya maliyet tavanı aşılırsa yeni claim YAPILMAZ.

## C.6 Fingerprint & duplicate koruması
`inputHash = SHA-256(redactedTranscript)` (ham metin fingerprint/log'da YOK). Parmak izi =
callLogId + promptVersion + schemaVersion + modelName + redactionVersion + inputHash.
Dedup: `cas_one_current_per_call` (partial-unique WHERE superseded_at IS NULL) → bir çağrının
güncel completed'ı varsa yeniden claim EDİLMEZ. `idempotency_key` UNIQUE. Yeniden analiz Faz D.

## C.7 Concurrency & claim
Yeni claim: `INSERT ... SELECT ... ON CONFLICT DO NOTHING RETURNING` (partial-unique yarışı çözer).
Retry claim: `FOR UPDATE SKIP LOCKED`. Stale kurtarma: lease geçmiş 'analyzing' → 'failed'.
attempts hata anında artar (claim'de değil) → çift sayım yok.

## C.8 Structured output & policy
Provider tool_use (zorunlu) → `validateCallInsight` (2. katman) → `normalizeSuggestion` (policy).
Raw candidate (`ai_candidate_action`) ile normalized (`normalized_suggested_action`) AYRI saklanır.
Invalid çıktı: `invalid_output` + `invalidReason`, sonsuz retry YOK, legacy'ye dokunmaz, PII log'lanmaz.

## C.9 Retry state machine
queued → analyzing → {completed | invalid_output | failed | retry_exhausted}.
Geçici (timeout/429/5xx/network) → retry (attempts<max), sonra retry_exhausted.
Kalıcı (permanent, invalid_output) → retry yok. Provider hatası legacy hatta propagate ETMEZ.

## C.10 PII/KVKK (Faz C)
Yeni hat modele YALNIZ maskeli transkript gönderir (`redactTranscript`); hasta adı/telefon modele
GİTMEZ. Ham transcript/summary/evidence/raw response uygulama log'una YAZILMAZ; provider hata
mesajı yalnız durum kodu (body alınmaz). **Legacy `summarizeCall` şu an ham transkript + hasta adı
gönderiyor → bilinen mevcut risk; Faz C'de riskli refactor yapılmadı, sonraki kontrollü iyileştirme.**

## C.11 Rollback (DÜZELTİLDİ — veri kaybı önlenir)
- **A) Migration uygulandı, suggestion verisi HİÇ YOK:** gerekirse `DROP TABLE call_ai_suggestions` değerlendirilebilir.
- **B) Shadow/prod suggestion verisi VAR:** BİRİNCİL rollback = `ai_call_action_mode=off` (kod eski
  davranışa döner). Tablo ve veri **KORUNUR**; otomatik DROP TABLE YAPILMAZ; şema sorunu varsa **forward-fix migration**.
Feature off + tablo yokluğu ana akışı kırmaz.

## C.12 Oluşturulan dosyalar (Faz C)
`src/lib/ai/call-action/`: fingerprint.ts, errors.ts, anthropic.ts, generate.ts, state.ts, worker.ts (+ config.ts genişletildi, prompt.ts patientName kaldırıldı).
`src/app/api/ai/call-action/generate/route.ts` (cron). `src/proxy.ts` (+public path). Migration Faz C alanları eklendi (henüz uygulanmadı).
Testler: `tests/callaction-generate.test.ts` (unit, mock provider), `tests/callaction-worker.itest.ts` (integration, throwaway PG).

## C.13 Faz D'ye bırakılanlar
Apply / edit-and-apply / dismiss / reanalyze (insan, süperadmin, transaction+idempotency+audit);
tekrar-ara/bekleme/randevu-taslağı/kapanış oluşturma; UI (Faz E); ölçüm ekranı (Faz F).

---

# FAZ C.5 — Üretim öncesi sertleştirme (uygulandı, deploy edilmedi)

## C5.1 Ayrı cron token
Worker artık ASTERA_TOKEN KULLANMAZ. Ayrı env: **AI_CALL_ACTION_CRON_TOKEN**. Fallback YOK;
eksikse endpoint 503 (worker kapalı, legacy Astera etkilenmez). `isValidCronToken` sabit-zamanlı
(`crypto.timingSafeEqual`), farklı uzunluk güvenli reddedilir. Yalnız POST (Next diğer metotlara 405).
Süperadmin session tek başına cron'u çalıştıramaz. Secret log/response'a yazılmaz.
`.env.example`'a eklendi (gerçek değer YOK).

## C5.2 Backlog önleme: max-age + deterministik örnekleme
~1.170 çağrı/gün, cap 300/gün → yalnız watermark yetmez. Eklendi:
- **AI_CALL_ACTION_SHADOW_MAX_AGE_HOURS** (varsayılan 12): bundan eski çağrı SHADOW'da işlenmez → kuyruk birikmez.
- **AI_CALL_ACTION_SHADOW_SAMPLE_PERCENT** (varsayılan 20): `stableHash(callLogId + SAMPLING_VERSION) % 100 < percent`.
  Deterministik (aynı çağrı hep aynı karar), yalnız teknik id (hasta verisi değil). Böylece "ilk 300'ü seç"
  zaman/mesai bias'ı olmaz; güncel çağrılardan tekrarlanabilir örnek alınır. review_only/active için ayrı
  config ile genişletilebilir (bu görevde apply YOK).

## C5.3 Watermark atomik başlatma
Watermark yalnız mode shadow/review_only/active'de oluşur (mode off oluşturmaz — worker mode kontrolünden
sonra çağırır). `INSERT ... ON CONFLICT DO NOTHING` → iki paralel ilk worker TEK watermark yazar
(integration testiyle kanıtlı). Saklama: ISO/UTC; karşılaştırma `::timestamptz`; pencere kararları
Europe/Istanbul iş mantığında (dates.ts).

## C5.4 Maliyet tavanı — bounded overshoot
Tek worker asla aşmaz: `batch = min(batchSize, dailyCallCap - completed)`. Eşzamanlı K worker en fazla
**K × batchSize** completed kadar aşabilir (varsayılan 5). Cron çakışmıyorsa (spacing > maxDuration) overshoot 0.
Partial-unique index çift işlemeyi HER durumda engeller. Maksimum bounded overshoot dokümante — advisory
lock (pool bağlantı belirsizliği nedeniyle) tercih edilmedi.

## C5.5 Sentetik provider smoke testi
`scripts/ai-call-action-smoke.ts`: SENTETİK Türkçe transkript (gerçek PII yok) → PII redaction → gerçek
tool_use → runtime validation → policy. DB'ye YAZMAZ, ham response loglamaz, yalnız güvenli teknik sonuç.
API key yoksa güvenli çıkar. Çalıştırma: `ANTHROPIC_API_KEY=... pnpm exec tsx scripts/ai-call-action-smoke.ts`
(scripts/ tsc-exclude; bu ortamda API key olmadığı için ÇALIŞTIRILMADI).

## C5.6 Süperadmin SHADOW inceleme ekranı (salt-okunur)
**/yonetim/ai-cagri-aksiyon** (Lab). `requireSuperadmin` (server-side). mode off → kapalı bilgi kartı.
SALT-OKUNUR: Uygula/Düzelt/Yok Say/Yeniden Analiz YOK (Faz D). Liste: durum/gate/tedavi/itiraz/aksiyon/
güven/model/maliyet/gecikme + filtreler (durum, itiraz, aksiyon, güven bandı, model, tarih) + pagination.
**Liste transcript ve raw_structured_output ÇEKMEZ** (N+1/PII yok; integration testiyle kanıtlı). Detay:
yapılandırılmış çıkarım + evidence + policy; transcript varsayılan yüklenmez — yalnız açık aksiyonla
**redakte** transkript (server-side redactTranscript, `logActivity` PII'siz). İstemci rolüne güvenilmez;
data fonksiyonları/aksiyonlar server-side süperadmin+mode kapısından geçer.

## C5.7 Test altyapısı — node_modules stub KALDIRILDI
Eski yaklaşım (node_modules'a elle server-only stub) kaldırıldı. Yerine **committed** çözüm:
`tests/_shims/empty.ts` + `tests/tsconfig.itest.json` (paths: server-only/client-only → shim, @/* korunur).
Komut: `pnpm test:integration` (`tsx --tsconfig tests/tsconfig.itest.json`). node_modules'a elle dosya
yazmaya GEREK YOK. Üretim kodu davranışı değişmedi; server-only koruması korunuyor (Next kendi alias'lar).

## C5.8 Testler (C.5)
Unit: cron-auth (5) + sampling (5) → toplam **60/60**. Integration (throwaway PG): **13/13** (mode off no-op +
watermark yok, shadow completed, legacy izolasyon, watermark öncesi, **max-age**, **örnekleme %0**, no/short
transcript, dedup, hata→retry, **watermark atomik/2 paralel worker**, aggregate yanıt, **review veri sızıntısı yok**).
tsc **0 hata**.

## C5.9 Deploy runbook (güncel sıra — henüz uygulanmadı)
1. **DB snapshot/yedek doğrula** (mevcut otomatik yedek + manuel).
2. Migration **dry-run** (staging/throwaway).
3. Migration'ı uygula (yalnız yeni tablo; mevcut akışa etki yok).
4. Kod deploy, `ai_call_action_mode=off` + `AI_CALL_ACTION_CRON_TOKEN` ayarla.
5. **Legacy Astera health check** (transcribe/summary değişmedi mi).
6. **AI worker auth health check** (yanlış/eksik token 401/503, doğru token 200 no-op).
7. **Synthetic smoke test** (gerçek provider, sentetik veri).
8. `shadow`, batch=1/concurrency=1, düşük daily cap.
9. İlk sonuçları **/yonetim/ai-cagri-aksiyon**'da incele.
10. PII/duplicate/invalid/maliyet kontrol.
11. Kontrollü limit artır. **Diğer rollere yayılım YOK.**

## C5.10 Rollback (güncel)
1. İlk adım: `ai_call_action_mode=off` → legacy çalışmaya devam.
2. Suggestion verisi VARSA tablo **drop edilmez**; forward-fix migration.
3. Dedicated cron token iptal edilebilir; AI worker scheduler devre dışı bırakılabilir.

## C5.11 Faz D'ye kalan riskler
- HTTP-seviyesi rol/IDOR E2E (çalışan app + oturum gerektirir → Faz G); şu an server-side guard'lar + data-leak
  testi mevcut. - Legacy summarizeCall ham transkript+ad gönderme riski (dokümante, refactor edilmedi).
- Retention politikası kararı. - Apply/edit/dismiss/reanalyze + UI kart (Faz D/E).

---

# FAZ C.6 — Production-benzeri doğrulama (throwaway; deploy edilmedi)

Tamamen geçici ortamda (temiz git klonu + Node 22 + throwaway PostgreSQL 16 + ayrı network +
sentetik env) doğrulandı. Canlı DB'ye bağlanılmadı, deploy yapılmadı, canlı app_state değişmedi.
Test bitiminde tüm container/network/klon silindi.

## C6.1 Sonuç özeti (hepsi geçti)
- **Migration provası:** idempotent (2 kez OK), 5 yeni kolon + 5 FK + unique index'ler; partial-unique
  `cas_one_current_per_call` ikinci current'ı reddetti; idempotency_key unique index mevcut.
- **Clean install + testler:** frozen-lockfile → unit 60/60, integration 13/13, tsc 0 (dev node_modules/stub'a bağımsız).
- **Next.js prod build:** başarılı (AI inceleme ekranı + server-only + server/client sınırı derlendi).
- **Gerçek HTTP authorization** (çalışan app, gerçek imzalı JWT cookie):
  superadmin **200**; admin/temsilci/vezne/hemşire/doktor **307→/**; anonim **307→/giris**;
  **forge (yanlış secret) 307→/giris**; **rol manipülasyonu (?role=superadmin) 307**. Yetkisiz yanıtlarda AI verisi YOK.
- **Worker cron-auth (HTTP):** doğru token 200; yanlış/eksik/boş **401**; **ASTERA_TOKEN 401** (AI worker'da geçmez);
  GET/PUT/DELETE **405**; yanıt yalnız aggregate (PII/transcript/summary/callLogId YOK).
- **Mode:** off → ekran kapalı + worker no-op; shadow → yalnız call_ai_suggestions arttı (recalls/waitlist/
  appointments/interviews = 0); **active → Faz D olmadığı için operasyonel kayıt OLUŞMADI** (0).
- **PII sızıntı taraması** (sentinel: ad/telefon/eposta/TC/adres/injection): superadmin liste HTML'inde,
  yetkisiz yanıtlarda, worker yanıtında ve app loglarında **bulunmadı**. Secret loglarda yok.
- **Cache:** AI sayfası `Cache-Control: private, no-cache, no-store, max-age=0` (public/CDN cache DEĞİL).
- **Filtre/injection:** SQLi/negatif-page/devasa-page/bilinmeyen-band/script → hepsi güvenli (200, tablo sağlam; parametreli sorgu).
- **Smoke script:** API key yoksa güvenli çıkış (DB'ye yazmaz). Gerçek provider smoke bu ortamda çalıştırılmadı (key yok).

## C6.2 İnsan erişim kuralı (kesin — çelişki yok)
AI Faz 1 **insan** erişimi = `session.role === "superadmin"` **VE** feature mode ilgili işlemi destekliyor.
Admin/temsilci/vezne/hemşire/doktor **erişemez**. Allowlist/kullanıcı-ID pilotu/özel-yetkili-kullanıcı/otomatik
yayılım **YOKTUR**. **Makine** cron auth (AI_CALL_ACTION_CRON_TOKEN) bu insan kuralından AYRIDIR ve süperadmin
oturumu yerine geçmez.

## C6.3 ZORUNLU RETENTION GATE (canlı shadow ÖNCESİ — yönetim kontrolü)
Shadow açılmadan önce kurum tarafından yazılı olarak kayda geçirilmeli (kod bu görevde saklama süresi
UYDURMAZ, otomatik cleanup YAZMAZ, "sınırsız saklama" VARSAYMAZ):
- raw_structured_output / evidence / normalized_suggested_action / failed-invalid kayıtları ne kadar saklanacak,
- redacted transcript herhangi bir tabloda kalıcı saklanıyor mu (şu an SAKLANMIYOR — yalnız on-demand üretilir),
- silme/anonimleştirme sorumlusu kim, süreyi onaylayan iş sahibi kim, politika tarihi + versiyonu.
Onaylı süre yoksa shadow AÇILMAZ.

## C6.4 İlk canlı shadow için ÖNERİLEN konfigürasyon (runbook — otomatik uygulama YOK)
- scheduler instance: 1 · batch size: 1 · concurrency: 1
- sample percent: **1** (veya güvenli düşük) · max age: 6–12 saat
- daily call cap: **20** · düşük günlük maliyet tavanı
Bounded overshoot bu ayarlarla ihmal edilebilir; kontrollü izleyip kademeli artır. **Diğer rollere yayılım YOK.**

---

# FAZ D — İnsan onaylı uygulama (uygulandı, deploy edilmedi, UI yok)

## D.1 Servis katmanı
`apply-service.ts`: `applySuggestion` / `dismissSuggestion` / `reanalyzeSuggestion`. Her biri:
`db.transaction` + `SELECT ... FOR UPDATE` (satır kilidi) + **idempotency** (`review_status !== "pending"` →
reddet, çift-uygula imkânsız) + guard (`role==="superadmin" AND mode==="active"`) + `activity_logs` audit.

## D.2 Aksiyon → CRM eşlemesi
- `callback` → **recalls** kaydı (tarih doğrulanır: geçersiz/geçmiş/çok-uzak reddedilir).
- `waitlist` → **waitlist** kaydı (yalnız `wantsEarlierSlot` politika onayı geçmişse zaten önerilir).
- `appointment_draft` / `close_review` → **DOĞRUDAN kayıt oluşturulmaz** — yalnız `reviewStatus=applied`
  işaretlenir; gerçek randevu/kapanış UI'da mevcut randevu/görüşme akışına yönlendirilecek (Faz E).

## D.3 Öneri ↔ uygulanan ayrımı (korunuyor)
`normalizedSuggestedAction` (AI önerisi) **hiç değişmez**. `appliedAction` AYRI alanda, süperadminin
gerçekte ne yaptığını taşır (edit varsa farklı olabilir). `editedBeforeApply` aynen/düzenlenerek ayrımını
ölçülebilir kılar (`applied` vs `edited_applied`).

## D.4 Reddet (dismiss)
Sebep zorunlu, sabit liste (yanlis_itiraz/yanlis_tedavi/yanlis_aksiyon/yanlis_tarih/zaten_islendi/
aksiyon_gerekmiyor/dusuk_kalite/diger). Operasyonel kayıt oluşturmaz.

## D.5 Yeniden analiz
Mevcut öneriyi `superseded_at`+`review_status=superseded` yapar (silmez). Worker bir sonraki
çalışmada `generation_version = max+1` ile **yeni** satır üretir — eski asla ezilmez, tam geçmiş kalır.

## D.6 Test sonuçları
Integration (throwaway PG): apply→recall, apply→waitlist, **idempotency çift-apply reddi**, edit-and-apply
(orijinal korunur, uygulanan farklı), dismiss, reanalyze+yeniden-üretim (versiyon 2), **rol guard** (superadmin
olmayan reddedilir), **mode guard** (yalnız active), appointment/close doğrudan kayıt oluşturmaz, geçmiş tarih
reddi. **Toplam: unit 60/60, integration 23/23 (9 yeni), tsc 0.** Prod build (throwaway) başarılı.

## D.7 Kalan (Faz E)
Hasta-detayı AI Taslak kartı + Uygula/Düzelt/Yok-Say/Yeniden-Analiz butonları; randevu/kapanış için
mevcut UI akışına ön-doldurulmuş yönlendirme; server action ince katmanı (`actions/call-action-apply.ts`)
zaten hazır, yalnız UI'dan çağrılmayı bekliyor.

---

# FAZ E — Hasta detayı "AI Taslak" kartı (uygulandı, deploy edilmedi)

## E.1 Yerleşim ve erişim
Yeni ekran yok — mevcut Hasta Detayı sayfasına, Çağrı Kayıtları'nın hemen üstüne gömülü.
Server-side veri çekimi yalnız `session.role === "superadmin"` **VE** `mode ∈ {review_only, active}`
ise çalışır (`getPatientSuggestions`); aksi halde liste boş döner ve bileşen hiç render edilmez
(RSC payload'a AI verisi hiç serialize olmaz). `canMutate = mode === "active"` — review_only'de kart
görünür ama tüm butonlar gizlidir (Faz C.5 kuralı).

## E.2 Tasarım
`components/hastalar/ai-suggestion-card.tsx`: gradient (brand-600→brand-400) başlıkta dairesel
**güven göstergesi** (SVG, yüzde + renk kodu: yeşil≥0.80/amber 0.60-0.79/kırmızı<0.60), durum rozeti
(9 durum: İşleniyor/Taslak Hazır/Kontrol Gerekli/Yalnızca Özet/Uygulandı/Düzenlenerek Uygulandı/
Yok Sayıldı/Geçersiz Çıktı/İşleme Hatası), özet alıntı bloğu, tedavi/itiraz etiketleri, önerilen aksiyon
kartı (ikon+tarih+öncelik), düşük-güven uyarı şeridi, review-flag çipleri (Türkçe insan-okur karşılıkları).

## E.3 Aksiyon butonları (yalnız `active` + `pending` + aksiyon `no_action` değilse)
Aksiyon tipine göre isim: `callback`→"Tekrar Ara Oluştur", `waitlist`→"Bekleme Listesine Ekle",
`appointment_draft`→"Randevuyu Hazırla", `close_review`→"Kapanışı İncele" — hepsi mevcut Faz D
`applyAction` server action'ını çağırır. **Düzenle**: sınırlı alanlı modal (aksiyon tipi/tarih-DatePicker/
öncelik/tedavi-mevcut kayıtlardan/iç not) → `applyAction(id, edited)`. **Yok Say**: sabit sebep grid'i
(zorunlu seçim) → `dismissAction`. Üstte küçük ikon butonlar: redakte transkript, ham AI çıkarımı,
yeniden analiz (`reanalyzeAction`) — hepsi Faz D servislerini birebir çağırır, yeni iş mantığı yok.

## E.4 UX detayları
`useTransition` ile çift-tık koruması (buton pending'de disabled); başarı/hata `sonner` toast;
işlem sonrası `router.refresh()` (state sayfa yenilemede kaybolmaz, server'dan taze veri); Uygulandı/
Düzenlenerek Uygulandı durumunda oluşturulan kayda link (`/tekrar-ara` veya `/bekleme`); mevcut tasarım
sistemiyle uyumlu (Button/Dialog/DatePicker bileşenleri, `cn` utility, rounded-2xl/ring-1 deseni);
responsive (flex-wrap); light/dark tema uyumlu (mevcut `[data-theme]` override deseni geçerli, özel
renk yok).

## E.5 Prod-benzeri doğrulama (throwaway; canlıya deploy edilmedi)
- `tsc --noEmit` **0 hata**, unit **60/60** sabit kaldı.
- Throwaway PG + gerçek `drizzle-kit push` + `pnpm build`: **`/hastalar/[id]` hatasız derlendi**.
- Gerçek `pnpm start` + imzalı JWT cookie + gerçek HTTP: süperadmin sayfasında kart **"Taslak Hazır"**
  durumuyla, doğru özet/itiraz/aksiyon ile render oldu; admin (JWT role="admin") aynı sayfada **kart
  sayısı 0, AI verisi sızıntısı 0**.
- **Uçtan uca Uygula doğrulaması**: aynı üretim build'inde `applySuggestion` (server action'ın çağırdığı
  birebir kod) tetiklendi → gerçek `recalls` satırı oluştu, `call_ai_suggestions.review_status=applied`
  + `applied_entity_type=recall` + audit log yazıldı; sayfa yeniden çekildiğinde kart **"Uygulandı"**
  rozetine ve **Tekrar Ara kaydı** linkine döndü, aksiyon butonları (Tekrar Ara Oluştur/Yok Say) **kayboldu**.
- Throwaway app/db/network + geçici script'ler test sonunda silindi; canlı `randevu-app` kesintisiz
  çalışmaya devam etti (dokunulmadı).

## E.6 Kalan
Randevu/kapanış için "Randevuyu Hazırla"/"Kapanışı İncele" şu an yalnızca `reviewStatus=applied` yapar
(gerçek randevu formu/kapanış akışına otomatik ön-doldurma yönlendirmesi yok) — mevcut Randevu Ekle /
Görüşme Kapat akışları hâlâ elle kullanılır. Ölçüm ekranı (Faz F), HTTP-seviyesi tam E2E (Faz G, tarayıcı
otomasyonu), retention onayı ve diğer rollere yayılım hâlâ yapılmadı/planlanmadı.


---

# STT READINESS — teşhis, hata sınıflandırma, Health kartı, cron hazırlığı (bu görev)

> Bu görevin amacı Faz D'ye geçmek DEĞİLDİ (zaten mevcuttu, yukarıki not). Amaç: STT hattını
> güvenli teşhis etmek, bloke olduğunu AÇIKÇA görünür kılmak, süperadmin için salt-okunur bir
> Health kartı eklemek ve cron/heartbeat altyapısını HAZIRLAMAK — canlıya deploy/migration/mode
> değişikliği YAPILMADI (aşağıda "Bu görevde yapılmayanlar" bölümüne bakın).

## S.1 STT hattı — uçtan uca

```
Astera (ses dosyası) → transcribeAudio() [OpenAI gpt-4o-transcribe]
                      → call_logs.transcript
                      → summarizeCall() [Claude Sonnet 5]
                      → interviews + call_logs.summary/ai_status
```
- Model: `gpt-4o-transcribe` (OpenAI). API key: `OPENAI_API_KEY` env.
- Cron: mevcut host crontab, `*/10 * * * *` → `POST /api/astera/transcribe?days=60&limit=8`
  (header `x-clinic-token: $ASTERA_TOKEN`). Bu görev bu crontab'ı DEĞİŞTİRMEDİ.
- Son başarılı transkript: **2026-07-30 15:09** (canlı, salt-okuma sorguyla doğrulandı) —
  o tarihten beri hiç yeni transkript üretilmiyor.

## S.2 STT neden durdu (canlı teşhis)

`scripts/stt-smoke.ts` ile gerçek OpenAI hesabına karşı canlı doğrulandı (DB'ye YAZILMADI):
```json
{ "providerReachable": true, "transcriptionSucceeded": false, "errorCode": "STT_INSUFFICIENT_QUOTA" }
```
Sağlayıcıya ulaşılıyor (ağ/kimlik doğrulama sorunu YOK) ama hesapta **kredi/kota kalmamış**
("You have no credits remaining..." — bu ham mesaj hiçbir yere yazılmadı, yalnız sınıflandırılmış
kod kullanıldı). **Çözüm OpenAI hesabında faturalandırma/kredi eklemektir — kod tarafında
yapılabilecek bir şey yok.**

## S.3 STT hata sınıflandırması (`src/lib/ai/stt-errors.ts`)

Kodlar: `STT_AUTH_ERROR, STT_INSUFFICIENT_QUOTA, STT_RATE_LIMIT, STT_PROVIDER_TIMEOUT,
STT_PROVIDER_5XX, STT_AUDIO_NOT_FOUND, STT_AUDIO_INVALID, STT_EMPTY_RESULT, STT_NETWORK_ERROR,
STT_UNKNOWN_ERROR`. Her kod `kind: transient | permanent` taşır (`call-action/errors.ts`'teki
`ProviderError` deseniyle aynı ilke). `STT_INSUFFICIENT_QUOTA` bilinçli olarak **permanent**
sayılır — kendi kendine düzelmez, sonsuz retry oluşturmaması için. Provider'ın ham hata gövdesi
(faturalandırma/hesap detayı taşıyabilir) hiçbir yere (DB/log) YAZILMAZ — yalnız `error.type`/
`error.code` alanı YEREL sınıflandırma için okunur, sonra atılır.

- `call_logs.stt_error_code` (yeni, additive kolon — bkz. S.7 migration) yalnız bu güvenli
  kodlardan birini saklar.
- `transcribeAudio()` artık `SttError` fırlatır; `/api/astera/transcribe` bunu yakalayıp
  `stt_error_code`'a yazar ve `console.error`'a YALNIZ kodu basar (ham metin YOK).
- Boş/kısa transkript (sessiz çağrı) hata SAYILMAZ — mevcut `aiStatus="skipped"` davranışı
  AYNEN korundu, yalnız görünürlük için `stt_error_code="STT_EMPTY_RESULT"` eklendi.
- **Legacy akış bozulmadı**: `ai_status`/`ai_attempts` semantiği, claim sorgusu (`IS NULL`),
  10dk'lık cron aynen çalışmaya devam ediyor.

## S.4 Readiness servisi (`src/lib/ai/call-action/readiness.ts` + `readiness-logic.ts`)

`getAiCallActionReadiness()` — YALNIZ aggregate/teknik JSON döner (hasta verisi/transcript/
callLogId/telefon/e-posta/isim YOK — integration testle kanıtlı, ayrıca SENTINEL sızıntı
taraması geçti). Saf karar mantığı (`deriveSttStatus`, `deriveWorkerStatus`, `computeBlockers`)
`readiness-logic.ts`'te — `"server-only"` bağımlılığı YOK, DB'siz unit test edilebilir.

Eşikler `config.ts` → `READINESS`: `windowMinutes=60`, `minTranscriptCount=3`,
`minSttSuccessRatePercent=50` (gerçek hacme göre — ~1170 çağrı/gün ≈ ~49/saat ortalama).

`canEnableShadow` blocker kodları: `STT_NO_RECENT_TRANSCRIPTS`, `STT_SUCCESS_RATE_LOW`,
`STT_INSUFFICIENT_QUOTA`, `STT_AUTH_ERROR`, `WORKER_NOT_SCHEDULED`, `WORKER_BLOCKED`,
`CRON_TOKEN_MISSING`, `SUGGESTIONS_TABLE_MISSING`, `PROVIDER_CONFIG_MISSING`,
`DAILY_LIMITS_INVALID`, `RETENTION_GATE_NOT_DOCUMENTED`.

**Canlı denetim anında (2026-08-06) gerçek blocker seti**: `STT_NO_RECENT_TRANSCRIPTS`,
`STT_INSUFFICIENT_QUOTA`, `WORKER_NOT_SCHEDULED` (cron hiç kurulmadı — bu görevde de
kurulmuyor), `RETENTION_GATE_NOT_DOCUMENTED` (S.9'a bakın) → `canEnableShadow=false`.

## S.5 Worker heartbeat (`src/lib/ai/call-action/heartbeat.ts`)

`app_state` anahtarları (PII YOK — yalnız zaman damgası/sayaç):
`ai_call_action_worker_last_started_at`, `_last_completed_at`, `_last_status`
(running|completed|failed), `_last_claimed`, `_last_completed_count`, `_last_failed_count`.

`worker.ts::runShadowGeneration` artık başlangıç/bitişte heartbeat yazıyor — **mode="off" İSTİSNA**:
mevcut "off → app_state'e HİÇ dokunma" test edilmiş sözleşmesi (`callaction-worker.itest.ts`)
korunmak için off'ta heartbeat de yazılmıyor (yalnız shadow/review_only/active'de). Bu görevde
CANLI app_state'e heartbeat YAZILMADI (worker canlıda hiç çalıştırılmadı) — kod hazır, cron
kurulunca otomatik başlayacak.

## S.6 Süperadmin AI Health kartı

`/yonetim/ai-cagri-aksiyon` sayfasına eklendi (`components/yonetim/ai-health-card.tsx`) —
**mode ne olursa olsun görünür** (off dahil; öneri LİSTESİ hâlâ off'ta gizli/kapalı kalıyor,
yalnız Health kartı ayrı). Gösterilenler: mode, STT durumu (Sağlıklı/Zayıflamış/Bloke/Bilinmiyor),
son başarılı transkript zamanı, son 24s çağrı/transkript sayısı, STT başarı oranı, en sık STT
hata kodu, worker durumu/son çalışma zamanı, son suggestion zamanı, son 24s completed/invalid/
failed, günlük çağrı/maliyet limiti, bugünkü kullanım, shadow-hazırlığı sonucu + blocker listesi.
**Mode değiştirme butonu YOK** (bilinçli — bu görevde eklenmedi). STT bağımlılık uyarı mesajları
(bölüm S.2'deki iki senaryo — genel "veri üretemiyor" + `insufficient_quota`'ya özel OpenAI
faturalandırma yönlendirmesi) aynı kartın içinde otomatik görünüyor.

## S.7 Migration (additive, CANLIYA UYGULANMADI)

`scripts/migrations/20260806_call_logs_stt_error_code.sql` — yalnız `call_logs.stt_error_code`
(varchar 40, nullable) + kısmi indeks ekler. `call_logs`/mevcut satırlar DEĞİŞMEZ, kolon NULL
olduğu sürece her yer eskisi gibi çalışır. **Bu görevde canlı DB'ye uygulanmadı.**

## S.8 Cron kurulumu (tasarım — CANLIYA KURULMADI)

Endpoint zaten mevcut (Faz C.5): `POST /api/ai/call-action/generate`, header
`x-clinic-token: <AI_CALL_ACTION_CRON_TOKEN>`. Önerilen host crontab satırı (örnek — **kurulmadı**):
```
*/10 * * * * curl -s -X POST -H "x-clinic-token: <AI_CALL_ACTION_CRON_TOKEN_DEGERI>" "https://panel.example.com/api/ai/call-action/generate" >/dev/null 2>&1
```
**Sıklık gerekçesi**: gerçek hacim ~1170 çağrı/gün, `SHADOW_SAMPLE_PERCENT=1` (canlı .env.prod'da
zaten ayarlı) → günde yalnız ~12 çağrı örnekleniyor; `WORKER.batchSize=1` ile günlük 20 cap'e
ulaşmak için teorik minimum ~20 tetikleme yeterli ama **mevcut Astera transcribe cron'uyla AYNI
10 dakikalık ritim** tercih edildi — hem operasyonel tutarlılık (aynı crontab dosyası, aynı
alışkanlık) hem de düşük sorgu maliyeti (batch=1, boşken hemen dönüyor) nedeniyle. 5 dakika da
kabul edilebilir bir alternatif; günde 300+ tetiklemenin hiçbir dezavantajı yok çünkü worker
kendi cap'lerini (`dailyCallCap=20`, `dailyCostCapUsd=2`) zaten koruyor.

**Bu görevde YAPILMAYAN**: crontab dosyasına gerçek satır eklenmedi, `AI_CALL_ACTION_CRON_TOKEN`
canlı `.env.prod`'da zaten env-example'da placeholder olarak var ama worker hiç tetiklenmedi.

## S.9 Retention gate — hâlâ ONAYLANMADI

`config.ts::RETENTION_GATE_APPROVED_AT_KEY` (`ai_call_action_retention_gate_approved_at`,
`app_state`) — okundu, canlıda BOŞ (onaylanmamış). Bu, C6.3'te tanımlanan "shadow açılmadan
önce yazılı onay" kuralının hâlâ eksik olduğunun somut, otomatik kanıtı — readiness bunu
`RETENTION_GATE_NOT_DOCUMENTED` blocker'ı olarak sürekli raporlayacak, onay verilene kadar
`canEnableShadow` asla `true` olmayacak.

## S.10 Bu görevde YAPILMAYANLAR (bilinçli)

- Üretime deploy edilmedi (kod yalnız git commit; container yeniden build/restart edilmedi).
- Hiçbir migration canlı DB'de çalıştırılmadı (`stt_error_code` kolonu canlıda YOK).
- Canlı `app_state` bu görev kapsamında değiştirilmedi (bir önceki, AYRI konuşmada `mode=active`
  bulunup `off`a çekilmişti — bu görev sırasında canlı mode hep `off` kaldı, tekrar dokunulmadı).
- Cron canlı sunucuya kurulmadı.
- Faz D'ye "geçilmedi" (zaten vardı) — Apply/Edit/Dismiss/Reanalyze bu görevde YAZILMADI,
  yeniden yazılmadı; yalnız mevcut davranışı testlerle doğrulandı (S.11).
- AI Faz 1 süperadmin dışındaki hiçbir role açılmadı.

## S.11 Testler (bu görev)

Unit (DB'siz, `pnpm test`): `tests/stt-errors.test.ts` (15), `tests/ai-readiness.test.ts` (15),
`tests/ai-patient-card-visibility.test.ts` (6) → **toplam 96/96** (60 mevcut + 36 yeni), tsc 0.

Integration (throwaway PG, `pnpm test:integration`): `tests/ai-readiness.itest.ts` (10 — STT
durumu türetme, worker heartbeat, blocker üretimi, tablo-yok senaryosu, **SENTINEL PII sızıntı
taraması**), `tests/ai-patient-card.itest.ts` (3 — `getPatientSuggestions` IDOR izolasyonu:
bir hastanın önerisi başka hastaya SIZMIYOR, sahte id boş döner, superseded kayıt dönmez) →
mevcut 23 ile birlikte **toplam 36/36**. Mevcut testler (worker/apply/policy/safety/generate)
DEĞİŞTİRİLMEDİ, hepsi hâlâ geçiyor (legacy davranış korunuyor kanıtı).

Hasta-detayı kartının mode-bazlı görünürlüğü (`ai-patient-card-visibility.test.ts`) mevcut
`hastalar/[id]/page.tsx` kodundaki BİREBİR formülle test edildi: shadow/off → hiçbir rol
görmez; review_only/active → yalnız superadmin görür; `canMutate` yalnız `active`'de `true`.
Bu, kullanıcı talimatı gereği (kartı yeniden yazma, yalnız doğrula) yapılan tek doğrulama katmanı.


## S.12 Temiz ortam doğrulaması (throwaway; canlıya dokunulmadı)

Ayrı git clone (yalnız committed kod) + throwaway PostgreSQL 16 (ac-verify-net ağı) ile
uçtan uca doğrulandı, sonunda TÜM container/network/klon SİLİNDİ:
- pnpm install --frozen-lockfile, tsc --noEmit (0 hata), pnpm lint (bu görev 0 YENİ hata
  ekledi - 30 hata/15 uyarı repo genelinde zaten mevcuttu, taban commit'te de aynı sayı
  doğrulandı; kapsam dışı, dokunulmadı), pnpm test (96/96), pnpm test:integration (36/36),
  pnpm build (üretim derlemesi başarılı, /yonetim/ai-cagri-aksiyon ve /hastalar/[id] dahil).
- Gerçek drizzle-kit push ile şema (yeni stt_error_code kolonu dahil) temiz uygulandı.
- Derlenmiş server.js gerçekten başlatıldı, gerçek imzalı JWT çerezleriyle HTTP testi:
  superadmin -> 200 (Health kartı gerçek içerikle render oldu: mode=off, STT Durumu=
  Bilinmiyor - boş test DB'sinde beklenen -, Worker durumu=Kurulu değil, blocker listesi
  doğru); admin/temsilci/vezne/hemşire/doktor/anonim -> 307 (yönlendirme, AI verisi YOK -
  yanıt gövdesinde "AI Faz"/"Sistem Sağlığı" hiç geçmiyor). Cache-Control: private, no-cache,
  no-store, max-age=0, must-revalidate doğrulandı.
- Test bitiminde ac-verify-app, ac-verify-pg, ac-verify-net, /root/ac-verify-clean tamamen
  silindi; canlı randevu-app/db-randevu bu doğrulama boyunca hiç durmadı/dokunulmadı.
