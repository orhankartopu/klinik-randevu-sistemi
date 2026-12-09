# AI Faz 1 — İlk 30 Gün Operasyon Planı

> `SHADOW_GUIDE.md`'deki 5 günlük pilotun ardından geçerlidir. Amaç: shadow/review_only
> modunun sürdürülebilir, düşük-efor bir rutine oturması. Bu plan Faz D/E'yi (Uygula/Dismiss)
> AKTİF KULLANIMA açmayı VARSAYMAZ — yalnız izleme + inceleme rutinini tanımlar.

## Günlük (her iş günü, ~5 dakika)

**Kim:** nöbetçi teknik sorumlu (rotasyonla).
**Ne:** Health kartını aç (`/yonetim/ai-cagri-aksiyon`), kontrol et:
- [ ] STT Durumu "Sağlıklı"/"Bilinmiyor" mu, yoksa yeni bir blocker mı çıktı?
- [ ] Worker durumu "Hazır (boşta)"/"Çalışıyor" mu, "Bloke" değil mi?
- [ ] Bugünkü maliyet limitin altında mı?
- [ ] `INCIDENT_GUIDE.md`'deki Critical listesinden biri tetiklendi mi?
Sorun yoksa kayıt gerekmez. Sorun varsa `INCIDENT_GUIDE.md` akışını izle.

## Haftalık (Pazartesi, ~20 dakika)

**Kim:** teknik sorumlu + (varsa) iş sahibi.
**Ne:**
- [ ] `MONITORING_GUIDE.md` SQL'leriyle 7 günlük özet çıkar (completed/failed/invalid_output,
      ortalama latency, toplam maliyet).
- [ ] `/yonetim/ai-cagri-aksiyon` ekranından rastgele 5-10 suggestion elle incele — kalite
      düşüyor mu, yükseliyor mu (öznel not).
- [ ] Günlük cap'e kaç gün ulaşıldığını say — sürekli ulaşılıyorsa kapasite/örnekleme oranı
      konuşulmalı (DEĞİŞİKLİK bu görev kapsamı dışı, yalnız NOT edilir).
- [ ] Retention gate onayının hâlâ geçerli olduğunu (süre doldu mu, tarih vb.) kontrol et.

## Aylık (30. günde, ~1 saat)

**Kim:** teknik sorumlu + iş sahibi + (varsa) yönetim.
**Ne:**
- [ ] 30 günlük toplam metrikler: hacim, maliyet, hata oranı, ortalama latency trendi.
- [ ] Review_only'e (henüz geçilmediyse) veya active'e geçiş kararı — AYRI, belgelenmiş bir
      karar toplantısı gerektirir; bu plan yalnız veriyi hazırlar, kararı VERMEZ.
- [ ] `docs/ai-call-action.md` ve `docs/release/*` güncel mi, drift var mı (kod değişti ama
      doküman değişmedi gibi) — varsa güncellenir.
- [ ] Cron/monitoring/alerting altyapısını otomatikleştirme ihtiyacı yeniden değerlendirilir
      (bkz. `MONITORING_GUIDE.md` madde 5 — "Gelecek iş").

## Roller ve sorumluluklar (öneri — kuruma göre uyarlanır)

| Rol | Sorumluluk |
|---|---|
| Nöbetçi teknik sorumlu | Günlük Health kartı kontrolü, Critical incident'a ilk müdahale |
| Teknik lead | Haftalık gözden geçirme, kod/config değişikliği kararları |
| İş sahibi (retention/PII) | Retention gate onayı, review_only/active geçiş kararı |
| Süperadmin kullanıcı(lar) | Günlük operasyonel kullanım sırasında anormallik fark ederse bildirir |

## Eskalasyon

Günlük kontrol → sorun bulundu → `INCIDENT_GUIDE.md` şiddet sınıflandırması → Critical ise
`ROLLBACK_GUIDE.md` → olay sonrası bu dokümana (veya mevcut Denetim Günlüğü'ne) bir satır not.
