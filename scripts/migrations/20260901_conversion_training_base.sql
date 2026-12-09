-- =====================================================================
--  Conversion Intelligence · Faz 1 — CANONICAL TRAINING VIEW (additive, reversible)
--  conversion_training_base: her ÇAĞRI için point-in-time outcome-linked satır.
--  YENİ BASE TABLO YOK, veri DEĞİŞMEZ. Yalnız türev VIEW (DROP VIEW ile geri alınır).
--
--  POINT-IN-TIME: outcome yalnız ÇAĞRIDAN SONRA (date > call_günü). date < call = prior
--  (feature), date = call = same-day (ambiguous). Çağrı öncesi/sonrası ayrımı açıktır.
--
--  call→representative: DETERMİNİSTİK DEĞİL (agent_name paylaşımlı hat 1005/1009/1010,
--  users ile eşleşmez) → representative_id = HASTA SAHİBİ proxy'si, rep_link_status ile işaretli.
--  value: patient_medisis_enrichment.total_revenue_tl (Medisis, telefon-başına YAŞAM-BOYU, import) —
--  per-operasyon/per-conversion DEĞİL; yalnız kaba hasta-değeri (leakage: gelecek dahil → LABEL, feature DEĞİL).
-- =====================================================================
CREATE OR REPLACE VIEW conversion_training_base AS
SELECT
  -- IDENTITY
  c.id                                   AS call_id,
  c.patient_id                           AS patient_id,
  p.representative_id                    AS representative_id,       -- HASTA SAHİBİ proxy (çağrı agent'ı DEĞİL)
  c.started_at                           AS call_started_at,
  c.tenant_id                            AS tenant_id,
  -- CALL
  c.direction                            AS direction,
  c.duration_sec                         AS duration_sec,
  c.call_result                          AS call_result,
  c.queue_name                           AS queue_name,
  (c.transcript IS NOT NULL AND length(c.transcript) > 0) AS transcript_available,
  EXISTS(SELECT 1 FROM call_ai_suggestions s WHERE s.call_log_id = c.id) AS ai_analysis_available,
  -- PATIENT (çağrı anında bilinen)
  NULL::text                             AS patient_language,        -- DB'de hasta-dili alanı YOK → NULL (raporlandı)
  p.call_type                            AS patient_source,
  NULL::int                              AS patient_disease_treatment_id, -- hasta-seviyesi tek tedavi YOK → NULL (raporlandı)
  (p.city IS NOT NULL AND p.city <> '')  AS patient_city_known,
  -- PRIOR (POINT-IN-TIME: date < çağrı günü)
  (SELECT count(*)::int FROM appointments a WHERE a.patient_id=c.patient_id AND a.date < c.started_at::date) AS prior_appointment_count,
  (SELECT count(*)::int FROM appointments a WHERE a.patient_id=c.patient_id AND a.date < c.started_at::date AND a.type='operasyon' AND a.status='geldi') AS prior_operation_count,
  (SELECT count(*)::int FROM appointments a WHERE a.patient_id=c.patient_id AND a.date < c.started_at::date AND a.status='gelmedi') AS prior_noshow_count,
  -- OUTCOME (POINT-IN-TIME: date > çağrı günü)
  EXISTS(SELECT 1 FROM appointments a WHERE a.patient_id=c.patient_id AND a.date > c.started_at::date) AS appointment_after_call,
  (SELECT min(a.date) FROM appointments a WHERE a.patient_id=c.patient_id AND a.date > c.started_at::date) AS first_appointment_after_call,
  EXISTS(SELECT 1 FROM appointments a WHERE a.patient_id=c.patient_id AND a.date > c.started_at::date AND a.status='geldi') AS attended_after_call,
  EXISTS(SELECT 1 FROM appointments a WHERE a.patient_id=c.patient_id AND a.date > c.started_at::date AND a.type='operasyon' AND a.status='geldi') AS operation_after_call,
  (SELECT min(a.date) FROM appointments a WHERE a.patient_id=c.patient_id AND a.date > c.started_at::date AND a.type='operasyon' AND a.status='geldi') AS first_operation_after_call,
  EXISTS(SELECT 1 FROM appointments a WHERE a.patient_id=c.patient_id AND a.date = c.started_at::date AND a.type='operasyon' AND a.status='geldi') AS same_day_operation, -- AMBIGUOUS
  -- VALUE (Medisis, kaba/yaşam-boyu — LABEL, feature DEĞİL)
  e.total_revenue_tl                     AS patient_lifetime_revenue_tl,
  -- DATA QUALITY
  CASE WHEN p.representative_id IS NULL THEN 'none' ELSE 'patient_owner_proxy' END AS representative_link_status,
  'linked'                               AS patient_link_status,     -- call.patient_id %100
  CASE WHEN EXISTS(SELECT 1 FROM appointments a WHERE a.patient_id=c.patient_id AND a.date > c.started_at::date) THEN 'has_future_appointment' ELSE 'none' END AS appointment_link_status,
  CASE WHEN EXISTS(SELECT 1 FROM appointments a WHERE a.patient_id=c.patient_id AND a.date > c.started_at::date AND a.type='operasyon' AND a.status='geldi') THEN 'has_future_operation' ELSE 'none' END AS operation_link_status,
  CASE WHEN (c.transcript IS NOT NULL AND length(c.transcript)>0) THEN 'available' ELSE 'none' END AS transcript_status,
  CASE WHEN e.total_revenue_tl IS NOT NULL THEN 'medisis_lifetime' ELSE 'none' END AS value_status,
  CASE WHEN c.started_at IS NULL THEN 'missing_call_ts'
       WHEN c.patient_id IS NULL THEN 'missing_patient'
       ELSE 'ok' END                     AS data_quality_status,
  -- VERSION
  'conv-v1'::text                        AS feature_version
FROM call_logs c
JOIN patients p ON p.id = c.patient_id AND p.tenant_id = c.tenant_id
LEFT JOIN patient_medisis_enrichment e ON e.phone_key10 = p.phone_key10 AND e.tenant_id = c.tenant_id;
