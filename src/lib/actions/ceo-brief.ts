"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { aiReports } from "@/lib/db/schema";
import { requireAdmin } from "@/lib/auth";
import { analyzeCeoBrief } from "@/lib/ai/ceo-brief";
import { getBusinessSnapshot, snapshotToText, BIZ_DAYS } from "@/lib/data/business-intel";

/** Tüm iş hunisinden derin CEO stratejik brifingi üretir (superadmin — erken erişim). */
export async function runCeoBrief() {
  const session = await requireAdmin();
  if (session.role !== "superadmin" && session.role !== "admin") {
    return { error: "Bu özellik yalnızca süper admin panelinde." };
  }

  const snap = await getBusinessSnapshot(BIZ_DAYS);
  if (snap.funnel.lead < 20) {
    return { error: "Analiz için yeterli veri yok." };
  }

  let result;
  try {
    result = await analyzeCeoBrief(snapshotToText(snap));
  } catch (e) {
    return { error: `AI hatası: ${(e as Error).message}` };
  }

  await db.insert(aiReports).values({ kind: "ceo", periodDays: BIZ_DAYS, content: result, tenantId: session.tenantId });
  revalidatePath("/yonetim/is-zekasi");
  return { success: true, ...result };
}
