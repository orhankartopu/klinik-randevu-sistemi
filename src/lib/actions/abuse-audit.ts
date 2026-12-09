"use server";
import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth";
import { canViewAbuseAudit } from "@/lib/constants";
import { runAbuseAudit } from "@/lib/ai/abuse-audit";

/** Panelden "Şimdi Denetle" — süperadmin + Temsilci J + Vezne B. */
export async function runAbuseAuditNow(): Promise<{ error?: string; flags?: number }> {
  const session = await requireSession();
  if (!canViewAbuseAudit(session.role, session.id)) return { error: "Bu işlemi yapma yetkiniz yok." };
  const r = await runAbuseAudit(30, session.id);
  revalidatePath("/yonetim/suistimal-denetimi");
  return { flags: r.flags };
}
