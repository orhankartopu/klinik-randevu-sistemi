# AI Faz 1 — Production Deployment Checklist

> RC1 · Hazırlayan: bu görev · Tarih: 2026-08-06
> Bu liste `docs/release/RUNBOOK.md` ile birlikte kullanılır. Her madde işaretlenmeden bir
> sonraki aşamaya geçilmemeli. **🔴 KRİTİK** işaretli maddeler atlanırsa üretimde gerçek hata
> riski taşır (varsayım değil — bu depoda doğrulanmış bulgular).

## 0. ÖN KOŞUL — Hemen şimdi (deploy'dan bağımsız)

- [ ] 🔴 **KRİTİK — `20260806_call_logs_stt_error_code.sql` migration'ı UYGULANMADI ama kodu ZATEN CANLIDA.**
      STT-readiness kodu (657ea0e) sonraki ilişkisiz deploy'lar (dashboard/sidebar/telefon-arama
      düzeltmesi) aracılığıyla farkında olmadan zaten üretim imajına dahil oldu. `/api/astera/transcribe`
      artık her STT hatasında `call_logs.stt_error_code` kolonuna yazmaya çalışıyor — kolon canlı DB'de
      YOK. STT şu an tamamen bloke (kredi/kota) olduğu için **bir sonraki gelen çağrıda** (cron 10dk'da
      bir çalışıyor) bu UPDATE patlayacak → o turun claim ettiği satırlar `ai_status='pending'` takılı
      kalacak (bir sonraki cron turunda kendini otomatik düzeltir — kalıcı değil ama gürültülü ve
      gereksiz). **Bu migration additive/nullable/sıfır kesinti riskli — hemen uygulanmalı.**
- [ ] OpenAI hesabında kredi/faturalandırma durumu kontrol edildi ve doğrulandı (şu an `STT_INSUFFICIENT_QUOTA`).
- [ ] `scripts/stt-smoke.ts` gerçek `OPENAI_API_KEY` ile tekrar çalıştırıldı, `transcriptionSucceeded: true` görüldü.
- [ ] Retention (saklama) politikası kurum içinde yazılı olarak onaylandı — `app_state.ai_call_action_retention_gate_approved_at` set edilecek (bkz. madde 3.7).

## 1. Kod & Repository

- [ ] `git status --short` temiz (commit edilmemiş değişiklik yok).
- [ ] Deploy edilecek commit hash belirlendi ve kayda geçirildi: `_______________`.
- [ ] `git log --oneline` ile son commit'in beklenen değişiklikleri içerdiği doğrulandı.
- [ ] `pnpm exec tsc --noEmit` → 0 hata.
- [ ] `pnpm lint` → yeni hata YOK (repo genelinde 30 pre-existing hata var, bunlar bu değişikliğin kapsamı DEĞİL — sayı artmadığı doğrulandı).
- [ ] `pnpm test` (unit) → 96/96 yeşil.
- [ ] `pnpm test:integration` (throwaway PG) → 36/36 yeşil.
- [ ] `pnpm build` temiz ortamda başarılı (özellikle `/yonetim/ai-cagri-aksiyon` ve `/hastalar/[id]` derleniyor).
- [ ] `.env.example` gerçek `.env.prod` ile karşılaştırıldı, eksik/fazla anahtar yok.

## 2. Backup

- [ ] Otomatik günlük yedek son 24 saat içinde alınmış (`/opt/backups/acrandevu-auto-*.sql.gz`, `ls -la` ile kontrol).
- [ ] Deploy'dan HEMEN ÖNCE **manuel** ek yedek alındı (`bash /opt/ac-randevu/backup.sh`) — otomatik yedek 24 saat eski olabilir.
- [ ] Yedek dosyası `gzip -t` ile bozuk olmadığı doğrulandı.
- [ ] Yedek boyutu önceki günlerle tutarlı (anormal küçük/büyük değil — kesik dump riski).

## 3. Migration

- [ ] Migration dosyası `scripts/migrations/20260806_call_logs_stt_error_code.sql` incelendi — yalnız `ALTER TABLE ADD COLUMN IF NOT EXISTS` + `CREATE INDEX IF NOT EXISTS`, tablo kilidi/rewrite YOK.
- [ ] Migration **staging/throwaway'de değil, doğrudan canlıda** çalıştırılacak şekilde planlandı (repo'da migration-runner yok, elle `psql <` ile uygulanıyor — mevcut proje geleneği).
- [ ] Migration komutu hazır: `docker exec -i db-randevu psql -U acrandevu -d acrandevu < scripts/migrations/20260806_call_logs_stt_error_code.sql`
- [ ] Migration SONRASI doğrulama sorgusu hazır: `SELECT column_name FROM information_schema.columns WHERE table_name='call_logs' AND column_name='stt_error_code';` (1 satır dönmeli).
- [ ] Migration idempotent (`IF NOT EXISTS`) — iki kez çalıştırılsa da güvenli, bu doğrulandı (kod incelemesiyle).
- [ ] **Migration sırası netleştirildi: MIGRATION → sonra KOD DEPLOY.** (Bu proje için ters sıra risklidir — bkz. madde 0.)
- [ ] Retention gate onayı DB'ye yazılacak: `INSERT INTO app_state (key, value) VALUES ('ai_call_action_retention_gate_approved_at', now()::text) ON CONFLICT (key) DO UPDATE SET value = excluded.value;` — yalnız kurumsal onay ALINDIKTAN SONRA.

## 4. Environment Variables

- [ ] `AI_CALL_ACTION_CRON_TOKEN` `.env.prod`'da mevcut ve güçlü/rastgele (mevcut — doğrulandı).
- [ ] `ANTHROPIC_API_KEY` mevcut ve geçerli (mevcut — doğrulandı).
- [ ] `OPENAI_API_KEY` mevcut (mevcut — ama hesap kredisiz, madde 0'a bakın).
- [ ] `AI_CALL_ACTION_SHADOW_MAX_AGE_HOURS` ve `AI_CALL_ACTION_SHADOW_SAMPLE_PERCENT` istenen ilk-gün değerlerinde (önerilen: 12 saat / %1).
- [ ] `AI_CALL_ACTION_MODE` env fallback'i (DB'siz senaryo için) kontrol edildi — DB row varsa öncelik ondadır.
- [ ] Hiçbir gerçek secret komut satırı geçmişine/log dosyasına yazılmadı.

## 5. Docker / Deploy

- [ ] `docker compose -f compose.server.yml build randevu-app` hatasız tamamlandı.
- [ ] Build sırasında `Dockerfile`'ın `runner` aşamasındaki `pg_dump` kurulumu (yedek indirme özelliği için) sorunsuz.
- [ ] `docker compose -f compose.server.yml up -d --force-recreate randevu-app` çalıştırıldı.
- [ ] `docker ps` → `randevu-app` "Up" durumda, sürekli restart döngüsünde DEĞİL.
- [ ] Container başlangıç logları (`docker logs randevu-app --tail 50`) hatasız — özellikle DB bağlantı hatası yok.
- [ ] Eski image'lar temizlendi/etiketlendi (rollback için bir önceki image tag'i not edildi).

## 6. App State (mode) — deploy SONRASI

- [ ] `ai_call_action_mode` deploy sonrası hâlâ `off` (varsayılan, değişmedi) — doğrulandı: `SELECT value FROM app_state WHERE key='ai_call_action_mode';`
- [ ] Mode DEĞİŞTİRİLMEDİ (bu RC1 kapsamı değil — ayrı, bilinçli bir karar gerektirir).

## 7. Cron

- [ ] Mevcut `astera/transcribe` cron'u (10dk'da bir) deploy sonrası da çalışmaya devam ediyor — bir sonraki tetiklemede hata YOK (madde 0 migration'ı uygulandıysa).
- [ ] Mevcut `mail/pull` cron'u (2dk'da bir) etkilenmedi.
- [ ] Günlük `backup.sh` cron'u (00:00 TR) etkilenmedi.
- [ ] AI worker cron'u (`/api/ai/call-action/generate`) BU AŞAMADA KURULMADI — yalnız shadow pilotuna geçilirken, ayrı onayla eklenecek (bkz. `SHADOW_GUIDE.md`).

## 8. Health / Smoke

- [ ] `curl -s -o /dev/null -w "%{http_code}" https://panel.example.com/` → 200 veya 3xx (giriş sayfasına yönleniyor), 5xx DEĞİL.
- [ ] Süperadmin oturumuyla `/yonetim/ai-cagri-aksiyon` açıldı, Health kartı render oldu, mode=off, STT durumu görüntüleniyor.
- [ ] Admin/temsilci oturumuyla aynı sayfa denendi → yönlendirildi (403/307), AI verisi görünmedi.
- [ ] Rastgele bir hasta detay sayfası (`/hastalar/[id]`) açıldı — sayfa hatasız yükleniyor (AI kartı mode=off olduğu için görünmüyor, bu BEKLENEN).
- [ ] Legacy akış smoke testi: `/api/astera/transcribe` elle bir kez tetiklendi (`curl -X POST -H "x-clinic-token: ..." ".../api/astera/transcribe?limit=1"`), yanıt `{"ok":true,...}` — 500 DEĞİL.
- [ ] `docker logs randevu-app --since 10m` içinde beklenmeyen hata/stack trace yok.

## 9. Monitoring hazırlığı

- [ ] Health kartındaki tüm alanlar (STT durumu, worker durumu, blocker listesi) beklenen değerleri gösteriyor.
- [ ] Kim, ne sıklıkla Health kartını kontrol edecek belirlendi (bkz. `OPERATIONS_GUIDE.md`).
- [ ] Alert eşikleri gözden geçirildi (bkz. `INCIDENT_GUIDE.md`) — otomatik alerting bu RC1'de YOK, manuel izleme var.

## 10. Rollback hazırlığı

- [ ] `ROLLBACK_GUIDE.md` okundu, komutlar test ortamında bir kez elle çalıştırılıp doğrulandı.
- [ ] Rollback'i kimin, hangi yetkiyle yapacağı belirlendi.
- [ ] Bir önceki (deploy öncesi) Docker image tag'i / commit hash'i not edildi: `_______________`.

## 11. Onay

- [ ] Teknik sorumlu onayı: _______________
- [ ] İş sahibi (retention/PII karar vericisi) onayı: _______________
- [ ] Deploy penceresi (düşük trafik saati) belirlendi: _______________
