import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import type { T3Prediction } from "@/lib/ml/inference/t3-model";

/**
 * PRD-1 Faz G/H — T3 prediction persistence (D3 ml_ tabloları).
 * Idempotent (uq_ml_pred), tenant-scoped. Feature snapshot ile audit/reproducibility.
 * PROD'a otomatik yazMAZ — çağıran açıkça tetikler. Hasta-facing YOK.
 */

/** Model versiyonunu kaydeder/bulur (idempotent: uq_ml_model_version). is_active DEĞİŞTİRMEZ. */
export async function ensureModelVersion(tenantId: number, m: {
  modelType: string; algorithm: string; featureSetVersion: string; modelVersion: string;
  metrics?: unknown; calibrationMethod?: string;
}): Promise<number> {
  const r = (await db.execute(sql`
    insert into ml_model_versions (tenant_id, model_type, algorithm, feature_set_version, model_version, metrics, calibration_method, is_active)
    values (${tenantId}, ${m.modelType}, ${m.algorithm}, ${m.featureSetVersion}, ${m.modelVersion},
            ${JSON.stringify(m.metrics ?? null)}::jsonb, ${m.calibrationMethod ?? null}, false)
    on conflict (tenant_id, model_type, model_version) do update set algorithm = excluded.algorithm
    returning id
  `) as unknown as { rows: { id: number }[] }).rows;
  return r[0].id;
}

export interface PersistArgs {
  tenantId: number;
  appointmentId: number;
  asOf: Date;
  features: Record<string, number | null | undefined>;
  prediction: T3Prediction;
  modelVersionId: number;
  featureSetVersion: string;
  availableAt?: Date;
}

/** Prediction + feature snapshot yazar. Idempotent: aynı (tenant,model,entity,as_of) → tekrar üretmez. */
export async function persistT3Prediction(a: PersistArgs): Promise<{ predictionId: number; created: boolean }> {
  const asOfIso = a.asOf.toISOString();
  const avail = (a.availableAt ?? new Date()).toISOString();
  const ins = (await db.execute(sql`
    insert into ml_predictions
      (tenant_id, prediction_type, entity_type, entity_id, model_version_id, feature_set_version,
       as_of_ts, probability, risk_band, explanation, prediction_ts, available_at)
    values
      (${a.tenantId}, 'T3', 'appointment', ${a.appointmentId}, ${a.modelVersionId}, ${a.featureSetVersion},
       ${asOfIso}::timestamp, ${a.prediction.probability}, ${a.prediction.riskBand},
       ${JSON.stringify(a.prediction.explanation)}::jsonb, now(), ${avail}::timestamp)
    on conflict (tenant_id, model_version_id, entity_type, entity_id, as_of_ts) do nothing
    returning id
  `) as unknown as { rows: { id: number }[] }).rows;

  let predictionId: number, created: boolean;
  if (ins.length) { predictionId = ins[0].id; created = true; }
  else {
    const ex = (await db.execute(sql`
      select id from ml_predictions
      where tenant_id = ${a.tenantId} and model_version_id = ${a.modelVersionId}
        and entity_type = 'appointment' and entity_id = ${a.appointmentId} and as_of_ts = ${asOfIso}::timestamp
    `) as unknown as { rows: { id: number }[] }).rows;
    predictionId = ex[0].id; created = false;
  }

  if (created) {
    await db.execute(sql`
      insert into ml_feature_snapshots (tenant_id, prediction_id, entity_type, entity_id, feature_set_version, as_of_ts, features)
      values (${a.tenantId}, ${predictionId}, 'appointment', ${a.appointmentId}, ${a.featureSetVersion}, ${asOfIso}::timestamp, ${JSON.stringify(a.features)}::jsonb)
    `);
  }
  return { predictionId, created };
}
