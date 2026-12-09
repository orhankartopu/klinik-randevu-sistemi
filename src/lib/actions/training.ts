"use server";

import { db } from "@/lib/db";
import { trainingSessions } from "@/lib/db/schema";
import { requireWriter } from "@/lib/auth";
import { patientReply, judgeTraining, type Turn } from "@/lib/ai/training";

/** AI hastanın sıradaki repliği (çok-turlu antrenman sohbeti). */
export async function getPatientReply(scenario: string, history: Turn[]) {
  await requireWriter();
  const safe = (Array.isArray(history) ? history : []).slice(-40);
  try {
    const reply = await patientReply(scenario, safe);
    return { reply };
  } catch (e) {
    return { error: `AI hatası: ${(e as Error).message}` };
  }
}

/** Antrenmanı bitir, hakem puanını üret ve kaydet. */
export async function finishTraining(scenario: string, history: Turn[]) {
  const session = await requireWriter();
  const safe = (Array.isArray(history) ? history : []).slice(-60);
  const repTurns = safe.filter((t) => t.role === "rep").length;
  if (repTurns < 2) return { error: "Değerlendirme için en az birkaç replik konuşmalısın." };

  let v;
  try {
    v = await judgeTraining(scenario, safe);
  } catch (e) {
    return { error: `AI hatası: ${(e as Error).message}` };
  }

  await db.insert(trainingSessions).values({
    tenantId: session.tenantId,
    userId: session.id,
    userName: session.name,
    scenario,
    score: v.score,
    turns: repTurns,
    feedback: v,
    transcript: safe,
  });

  return { success: true, ...v };
}
