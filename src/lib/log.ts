import "server-only";
import { db } from "@/lib/db";
import { activityLogs } from "@/lib/db/schema";
import type { SessionUser } from "@/lib/auth";
import { isOutOfShift } from "@/lib/data/shift";

/**
 * Hasta üzerinde yapılan işlemi log'a yazar.
 * action: kısa etiket (ör. "randevu_ekle"), detail: insanın okuyacağı açıklama.
 */
export async function logActivity(
  session: SessionUser,
  patientId: number | null,
  action: string,
  detail?: string,
): Promise<void> {
  try {
    const oos = await isOutOfShift(session).catch(() => false);
    await db.insert(activityLogs).values({
      tenantId: session.tenantId,
      patientId,
      userId: session.id,
      userName: session.name,
      action,
      detail: detail ?? null,
      outOfShift: oos,
    });
  } catch {
    // loglama akışı bozmamalı
  }
}

/**
 * Alan-bazlı değişiklik özeti üretir: "Telefon: 0532… → 0533…; İl: Ankara → İzmir".
 * before/after eşit veya ikisi de boşsa o alan atlanır. Hiç değişiklik yoksa null döner.
 */
export function changeSummary(
  pairs: Array<{ label: string; from: unknown; to: unknown }>,
): string | null {
  const norm = (v: unknown) => {
    const s = v == null ? "" : String(v).trim();
    return s;
  };
  const parts: string[] = [];
  for (const { label, from, to } of pairs) {
    const a = norm(from);
    const b = norm(to);
    if (a === b) continue;
    parts.push(`${label}: ${a || "—"} → ${b || "—"}`);
  }
  return parts.length ? parts.join("; ") : null;
}
