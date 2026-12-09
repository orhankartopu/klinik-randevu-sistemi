"use server";

import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/auth";
import { getAiCallActionMode } from "@/lib/ai/call-action/mode";
import { applySuggestion, dismissSuggestion, reanalyzeSuggestion } from "@/lib/ai/call-action/apply-service";

/**
 * Faz D insan aksiyonları — UI'dan çağrılır. getSession + mode server-side; istemci rolüne
 * güvenilmez. Servis katmanı superadmin+active kapısını + transaction/idempotency/audit'i uygular.
 */
type Edited = { actionType?: string; date?: string | null; priority?: number; treatmentId?: number | null; note?: string };

async function reval() { revalidatePath("/yonetim/ai-cagri-aksiyon"); }

export async function applyAction(id: number, edited?: Edited) {
  const session = await getSession();
  if (!session) return { error: "Yetkisiz" };
  const mode = await getAiCallActionMode();
  const r = await applySuggestion({ suggestionId: Number(id), session, mode, now: new Date(), edited });
  if (r.ok) await reval();
  return r.ok ? { success: true, entityType: r.entityType, entityId: r.entityId, reviewStatus: r.reviewStatus } : { error: r.error };
}

export async function dismissAction(id: number, reason: string, note?: string) {
  const session = await getSession();
  if (!session) return { error: "Yetkisiz" };
  const mode = await getAiCallActionMode();
  const r = await dismissSuggestion({ suggestionId: Number(id), session, mode, reason, note });
  if (r.ok) await reval();
  return r.ok ? { success: true } : { error: r.error };
}

export async function reanalyzeAction(id: number) {
  const session = await getSession();
  if (!session) return { error: "Yetkisiz" };
  const mode = await getAiCallActionMode();
  const r = await reanalyzeSuggestion({ suggestionId: Number(id), session, mode });
  if (r.ok) await reval();
  return r.ok ? { success: true } : { error: r.error };
}
