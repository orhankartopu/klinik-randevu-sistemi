"use server";

import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { callAiSuggestions, callLogs } from "@/lib/db/schema";
import { getSession } from "@/lib/auth";
import { getAiCallActionMode } from "@/lib/ai/call-action/mode";
import { redactTranscript } from "@/lib/ai/call-action/redact";
import { getSuggestionDetail } from "@/lib/data/call-action-review";
import { logActivity } from "@/lib/log";

/** İki koşul: rol===superadmin VE mode !== off. İstemci rolüne GÜVENİLMEZ (server session). */
async function guard() {
  const session = await getSession();
  if (!session || session.role !== "superadmin") return { ok: false as const };
  const mode = await getAiCallActionMode();
  if (mode === "off") return { ok: false as const };
  return { ok: true as const, session };
}

/** Öneri detayı (yapılandırılmış çıkarım + evidence + policy). Transcript DÖNMEZ. */
export async function fetchSuggestionDetail(id: number) {
  const g = await guard();
  if (!g.ok) return { error: "Yetkisiz" };
  const row = await getSuggestionDetail(Number(id));
  if (!row) return { error: "Kayıt bulunamadı" };
  return { detail: row };
}

/** On-demand REDAKTE transcript (yalnız açık süperadmin aksiyonuyla). Ham transcript ASLA dönmez. */
export async function fetchRedactedTranscript(id: number) {
  const g = await guard();
  if (!g.ok) return { error: "Yetkisiz" };
  const [row] = await db.select({ callLogId: callAiSuggestions.callLogId }).from(callAiSuggestions).where(eq(callAiSuggestions.id, Number(id)));
  if (!row) return { error: "Kayıt bulunamadı" };
  const [cl] = await db.select({ transcript: callLogs.transcript }).from(callLogs).where(eq(callLogs.id, row.callLogId));
  const { text } = redactTranscript(cl?.transcript ?? "");
  await logActivity(g.session, null, "ai_shadow_transcript_view", `suggestion #${id}`); // PII içermez
  return { redacted: text };
}
