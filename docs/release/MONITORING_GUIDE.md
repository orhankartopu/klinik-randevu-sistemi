# AI Faz 1 — Monitoring Guide

> **Mevcut durum:** Bu depoda otomatik alerting/metrik-toplama altyapısı (Grafana/Prometheus/
> Datadog vb.) YOK. Tek gerçek zamanlı görsel yüzey: süperadmin **Health kartı**
> (`/yonetim/ai-cagri-aksiyon`, `getAiCallActionReadiness()`). Bu doküman iki şeyi tanımlar:
> (1) bugün elle nasıl izlenir, (2) ileride otomatikleştirilecekse panel tasarımı ne olmalı.
> **Bu RC1 kapsamında yeni bir monitoring servisi/endpoint'i İNŞA EDİLMEDİ** (görev kısıtı —
> "yeni özellik ekleme"); bu doküman tasarım + mevcut veriyle elle izleme rehberidir.

## 1. Birincil yüzey: Health kartı

`/yonetim/ai-cagri-aksiyon` — yalnız süperadmin, mode ne olursa olsun görünür, 4 kaynaktan besleniyor:
`getAiCallActionReadiness()` → `call_logs`, `call_ai_suggestions`, `app_state` (heartbeat), env.

## 2. Panel tasarımı (istenen metrik kategorileri → mevcut kaynak)

| Panel | Metrik | Kaynak (bugün) | Otomatikleşince |
|---|---|---|---|
| **STT** | Son 24s çağrı / transkript sayısı, başarı oranı, son başarılı transkript zamanı | Health kartı (`stt.*`) | Grafana panel, `call_logs` üzerinden |
| **STT** | En sık hata kodu | Health kartı (`stt.topErrorCode`) | Aynı |
| **AI (worker)** | Durum (not_scheduled/ready/running/blocked), son çalışma/tamamlanma zamanı | Health kartı (`worker.*`) — `app_state` heartbeat | Aynı |
| **Cron** | Son tetikleme zamanı, kimlik doğrulama hata sayısı | `docker logs` grep + heartbeat `lastRunAt` | Cron exporter / dead-man's-switch (ör. Healthchecks.io) |
| **Shadow / Suggestion** | Son 24s created/completed/invalid/failed, son suggestion zamanı | Health kartı (`suggestions.*`) | Aynı |
| **Latency** | `latency_ms` (model çağrısı) | `call_ai_suggestions.latency_ms` — SQL (madde 3) | Histogram panel |
| **Cost** | Bugünkü kullanım / günlük limit | Health kartı (`usageToday`, `limits`) | Aynı |
| **Failure / Retry** | `failed`/`retry_exhausted` sayısı, `attempts` dağılımı | SQL (madde 3) | Aynı |
| **Provider** | model/provider dağılımı (Claude sonnet/haiku) | `call_ai_suggestions.model_name` — SQL | Aynı |
| **Readiness** | `canEnableShadow`, blocker listesi | Health kartı (`readiness.*`) | Aynı |
| **Error Rate** | `failed / (completed+failed)` oranı | SQL (madde 3) | Aynı |
| **Schema/Invalid Output** | `invalid_output` sayısı + `invalidReason` dağılımı | SQL (madde 3) | Aynı |
| **Policy Reject** | `normalized_suggested_action->>'actionType'='no_action'` oranı (politika düşürdü) | SQL (madde 3) | Aynı |
| **Duplicate** | `cas_one_current_per_call` çakışma denemesi (ON CONFLICT DO NOTHING sayısı) | Şu an DOĞRUDAN ölçülmüyor — worker `claimed` ile `sampledIds` farkından türetilebilir | Worker'a sayaç eklenmesi (Faz C.6 sonrası, bu RC1 kapsamı DIŞI) |

## 3. Elle çalıştırılabilir SQL sorguları (PII İÇERMEZ — aggregate)

```sql
-- Son 24s STT özet
SELECT count(*) calls, count(*) FILTER (WHERE transcript IS NOT NULL) transcripts,
       round(100.0*count(*) FILTER (WHERE transcript IS NOT NULL)/GREATEST(count(*),1),1) success_pct
FROM call_logs WHERE started_at >= now() - interval '24 hours';

-- En sık STT hata kodları (son 24s)
SELECT stt_error_code, count(*) FROM call_logs
WHERE stt_error_code IS NOT NULL AND started_at >= now() - interval '24 hours'
GROUP BY 1 ORDER BY 2 DESC;

-- Suggestion durum dağılımı (son 24s) + latency/cost
SELECT generation_status, count(*) n,
       round(avg(latency_ms)) avg_latency_ms,
       round(sum(estimated_cost_usd)::numeric, 4) total_cost_usd
FROM call_ai_suggestions WHERE created_at >= now() - interval '24 hours'
GROUP BY 1 ORDER BY 1;

-- Invalid output nedenleri
SELECT invalid_reason, count(*) FROM call_ai_suggestions
WHERE generation_status = 'invalid_output' AND created_at >= now() - interval '7 days'
GROUP BY 1 ORDER BY 2 DESC;

-- Policy tarafından düşürülen aksiyon oranı ("no_action"a indirgenenler)
SELECT
  count(*) FILTER (WHERE normalized_suggested_action->>'actionType' = 'no_action')::float
    / GREATEST(count(*),1) AS policy_reject_ratio
FROM call_ai_suggestions WHERE generation_status = 'completed' AND created_at >= now() - interval '24 hours';

-- Model/provider dağılımı
SELECT model_provider, model_name, count(*) FROM call_ai_suggestions
WHERE created_at >= now() - interval '24 hours' GROUP BY 1,2;

-- Worker heartbeat (son durum)
SELECT key, value FROM app_state WHERE key LIKE 'ai_call_action_worker%';
```

## 4. Önerilen izleme sıklığı (otomatik alert olmadığı sürece)

| Dönem | Sıklık | Kim |
|---|---|---|
| İlk 24 saat (deploy sonrası / shadow açılışı) | 15-30 dk'da bir | Nöbetçi teknik sorumlu |
| İlk hafta (shadow pilotu) | Günde 2 kez (sabah/akşam) | `SHADOW_GUIDE.md`'deki sorumlu |
| Kalıcı (shadow sonrası) | Günde 1 kez | Haftalık rotasyon, bkz. `OPERATIONS_GUIDE.md` |

## 5. Gelecek iş (bu RC1 kapsamı DIŞI, öneri)

- `GET /api/ai/call-action/health` gibi makine-okunabilir, süperadmin-token korumalı bir JSON
  endpoint'i — dış izleme aracının (Healthchecks.io, Better Uptime, UptimeRobot) periyodik
  poll edebilmesi için. Şu an bu veri yalnız HTML kartında, otomatik araç okuyamaz.
- Worker'a `duplicate_skip_count` sayacı eklenmesi.
- Gerçek alerting (Slack/e-posta webhook) — bkz. `INCIDENT_GUIDE.md` madde 5.
