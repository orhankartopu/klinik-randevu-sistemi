import "server-only";
import { eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { callAiSuggestions, recalls, waitlist, activityLogs } from "@/lib/db/schema";
import { assertTenantOwned } from "@/lib/tenant";
import { isPast, isTooFar, isValidDateStr } from "./dates";
import { DATE_RULES } from "./config";
import type { SessionUser } from "@/lib/auth";
import type { FeatureMode } from "./config";
import type { NormalizedSuggestion, AppliedAction } from "./types";

/**
 * Faz D — insan onaylı işlemler. AI önerisini süperadmin uygular/düzenler/reddeder/yeniden-analiz eder.
 * İş kuralları: yalnız superadmin VE mode active; transaction + satır kilidi + idempotency (review_status
 * pending kontrolü) + AYRI applied_action + audit. Randevu/kapanış DOĞRUDAN oluşturulmaz (ön-inceleme).
 */
export type ApplyResult =
  | { ok: true; entityType: string | null; entityId: number | null; reviewStatus: string }
  | { ok: false; error: string };

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type EditedAction = Partial<{
  actionType: string; date: string | null; priority: number; treatmentId: number | null; note: string;
}>;

function auth(session: SessionUser, mode: FeatureMode): string | null {
  if (session.role !== "superadmin") return "Yetkisiz";
  if (mode !== "active") return "İşlem yalnız active modda yapılabilir";
  return null;
}

async function audit(tx: Tx, session: SessionUser, patientId: number | null, action: string, detail: string) {
  await tx.insert(activityLogs).values({ patientId, tenantId: session.tenantId, userId: session.id, userName: session.name, action, detail, outOfShift: false });
}

/** Öneriyi uygula (aynen veya düzenleyerek). callback→recall, waitlist→waitlist; appointment/close ön-inceleme. */
export async function applySuggestion(input: {
  suggestionId: number; session: SessionUser; mode: FeatureMode; now: Date; edited?: EditedAction;
}): Promise<ApplyResult> {
  const err = auth(input.session, input.mode);
  if (err) return { ok: false, error: err };

  return db.transaction(async (tx) => {
    const [s] = await tx.select().from(callAiSuggestions).where(eq(callAiSuggestions.id, input.suggestionId)).for("update");
    if (!s) return { ok: false, error: "Kayıt bulunamadı" };
    // Phase 2B-3: cross-tenant apply reddi — öneri session tenant'ına ait olmalı (platform/superadmin korunur).
    if (!assertTenantOwned(s, input.session)) return { ok: false, error: "Bu öneri farklı bir kliniğe ait" };
    if (s.generationStatus !== "completed") return { ok: false, error: "Öneri tamamlanmamış" };
    if (s.reviewStatus !== "pending") return { ok: false, error: "Zaten işlenmiş (idempotent)" }; // çift-uygula engeli
    if (!s.patientId) return { ok: false, error: "Öneri bir hastaya bağlı değil" };

    const normalized = s.normalizedSuggestedAction as NormalizedSuggestion | null;
    if (!normalized) return { ok: false, error: "Normalize aksiyon yok" };

    const e = input.edited ?? {};
    const editedBeforeApply = Object.keys(e).length > 0;
    const actionType = e.actionType ?? normalized.actionType;
    const date = e.date !== undefined ? e.date : normalized.date;
    const priority = e.priority ?? normalized.priority;
    const treatmentId = e.treatmentId !== undefined ? e.treatmentId : normalized.treatmentId;
    const note = (e.note ?? normalized.safeNote) || "";

    let entityType: AppliedAction["entityType"] = null;
    let entityId: number | null = null;

    if (actionType === "callback") {
      if (!date || !isValidDateStr(date)) return { ok: false, error: "Geçerli tarih gerekli" };
      if (isPast(date, input.now)) return { ok: false, error: "Geçmiş tarih uygulanamaz" };
      if (isTooFar(date, input.now, DATE_RULES.maxCallbackDays)) return { ok: false, error: "Çok uzak tarih" };
      const [r] = await tx.insert(recalls).values({
        patientId: s.patientId, tenantId: input.session.tenantId, recallAt: date, note: note.slice(0, 500), representativeId: input.session.id,
        sourceSuggestionId: s.id, // Phase 1.22B: AI provenance (s = uygulanan call_ai_suggestions; manuel recall'da NULL)
      }).returning({ id: recalls.id });
      entityType = "recall"; entityId = r.id;
    } else if (actionType === "waitlist") {
      const [w] = await tx.insert(waitlist).values({
        patientId: s.patientId, treatmentId: treatmentId ?? null, preferredType: "operasyon",
        note: note.slice(0, 500), priority: Math.max(0, Math.min(2, priority)), representativeId: input.session.id, tenantId: input.session.tenantId,
        sourceSuggestionId: s.id, // Phase 1.22B: AI provenance (manuel waitlist'te NULL)
      }).returning({ id: waitlist.id });
      entityType = "waitlist"; entityId = w.id;
    } else if (actionType === "appointment_draft" || actionType === "close_review") {
      // DOĞRUDAN kayıt oluşturulmaz — UI mevcut randevu/kapanış akışına yönlendirir.
      entityType = null; entityId = null;
    } else {
      return { ok: false, error: "Bu aksiyon uygulanamaz (no_action)" };
    }

    const appliedAction: AppliedAction = {
      type: actionType as AppliedAction["type"], date: date ?? null, priority,
      treatmentId: treatmentId ?? null, playbookKey: normalized.playbookKey, note, entityType, entityId,
    };
    const reviewStatus = editedBeforeApply ? "edited_applied" : "applied";
    await tx.update(callAiSuggestions).set({
      reviewStatus, appliedAction, appliedEntityType: entityType, appliedEntityId: entityId,
      editedBeforeApply, appliedBy: input.session.id, appliedAt: sql`now()`,
      reviewedBy: input.session.id, reviewedAt: sql`now()`,
    }).where(eq(callAiSuggestions.id, input.suggestionId));

    await audit(tx, input.session, s.patientId, "ai_shadow_apply",
      `#${input.suggestionId} → ${actionType}${entityType ? ` (${entityType} #${entityId})` : ""}${editedBeforeApply ? " [düzenlendi]" : ""}`);
    return { ok: true, entityType, entityId, reviewStatus };
  });
}

/** Öneriyi reddet (sebep zorunlu). Operasyonel kayıt oluşturmaz. */
export async function dismissSuggestion(input: {
  suggestionId: number; session: SessionUser; mode: FeatureMode; reason: string; note?: string;
}): Promise<ApplyResult> {
  const err = auth(input.session, input.mode);
  if (err) return { ok: false, error: err };
  const VALID = ["yanlis_itiraz","yanlis_tedavi","yanlis_aksiyon","yanlis_tarih","zaten_islendi","aksiyon_gerekmiyor","dusuk_kalite","diger"];
  if (!VALID.includes(input.reason)) return { ok: false, error: "Geçersiz ret nedeni" };

  return db.transaction(async (tx) => {
    const [s] = await tx.select({ reviewStatus: callAiSuggestions.reviewStatus, patientId: callAiSuggestions.patientId, tenantId: callAiSuggestions.tenantId })
      .from(callAiSuggestions).where(eq(callAiSuggestions.id, input.suggestionId)).for("update");
    if (!s) return { ok: false, error: "Kayıt bulunamadı" };
    // Phase 2B-3: cross-tenant dismiss reddi — öneri session tenant'ına ait olmalı (platform/superadmin korunur).
    if (!assertTenantOwned(s, input.session)) return { ok: false, error: "Bu öneri farklı bir kliniğe ait" };
    if (s.reviewStatus !== "pending") return { ok: false, error: "Zaten işlenmiş" };
    await tx.update(callAiSuggestions).set({
      reviewStatus: "dismissed", dismissReason: input.reason, dismissNote: (input.note ?? "").slice(0, 400) || null,
      reviewedBy: input.session.id, reviewedAt: sql`now()`,
    }).where(eq(callAiSuggestions.id, input.suggestionId));
    await audit(tx, input.session, s.patientId, "ai_shadow_dismiss", `#${input.suggestionId} reddedildi: ${input.reason}`);
    return { ok: true, entityType: null, entityId: null, reviewStatus: "dismissed" };
  });
}

/** Yeniden analiz: mevcut öneriyi supersede eder → worker yeni sürüm üretir (eski EZİLMEZ). */
export async function reanalyzeSuggestion(input: {
  suggestionId: number; session: SessionUser; mode: FeatureMode;
}): Promise<ApplyResult> {
  const err = auth(input.session, input.mode);
  if (err) return { ok: false, error: err };

  return db.transaction(async (tx) => {
    const [s] = await tx.select({ reviewStatus: callAiSuggestions.reviewStatus, supersededAt: callAiSuggestions.supersededAt, patientId: callAiSuggestions.patientId, tenantId: callAiSuggestions.tenantId })
      .from(callAiSuggestions).where(eq(callAiSuggestions.id, input.suggestionId)).for("update");
    if (!s) return { ok: false, error: "Kayıt bulunamadı" };
    // Phase 2B-3: cross-tenant reanalyze reddi — öneri session tenant'ına ait olmalı (platform/superadmin korunur).
    if (!assertTenantOwned(s, input.session)) return { ok: false, error: "Bu öneri farklı bir kliniğe ait" };
    if (s.supersededAt) return { ok: false, error: "Zaten supersede" };
    await tx.update(callAiSuggestions).set({
      supersededAt: sql`now()`, reviewStatus: "superseded", reviewedBy: input.session.id, reviewedAt: sql`now()`,
    }).where(eq(callAiSuggestions.id, input.suggestionId));
    await audit(tx, input.session, s.patientId, "ai_shadow_reanalyze", `#${input.suggestionId} supersede → yeniden analiz`);
    return { ok: true, entityType: null, entityId: null, reviewStatus: "superseded" };
  });
}
