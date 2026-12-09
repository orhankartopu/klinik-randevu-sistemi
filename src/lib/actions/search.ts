"use server";

import { and, desc, eq, ilike, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { patients } from "@/lib/db/schema";
import { requireSession } from "@/lib/auth";
import { seesAllCenters } from "@/lib/constants";
import { tenantWhere } from "@/lib/tenant";

export type QuickPatient = { id: number; fullName: string; phone: string; city: string | null };

/**
 * Üst arama kutusu için canlı hasta araması (ad veya telefon). En fazla 8 sonuç.
 * Telefon araması hem birincil (phone) HEM ikincil (phone2) numarayı kapsar ve
 * "+90 533 582 22 40" gibi biçimlendirmeden bağımsız (yalnız son 10 haneyi
 * karşılaştırır) çalışır — düz ILIKE tek başına biçim farkında/ikincil numarada
 * eşleşmiyordu (bkz. phone_key10 STORED kolonu, Mükerrer Hastalar perf düzeltmesi).
 */
export async function quickSearchPatients(q: string): Promise<QuickPatient[]> {
  const session = await requireSession();
  const term = (q || "").trim();
  if (term.length < 2) return [];
  const t = `%${term}%`;
  const digits = term.replace(/\D/g, "");

  const matchConds: SQL[] = [ilike(patients.fullName, t), ilike(patients.phone, t), ilike(patients.phone2, t)];
  if (digits.length >= 4) {
    const last10 = digits.slice(-10);
    matchConds.push(sql`phone_key10 = ${last10}`);
    matchConds.push(sql`right(regexp_replace(coalesce(${patients.phone2}, ''), '[^0-9]', '', 'g'), 10) = ${last10}`);
  }

  const conds: SQL[] = [or(...matchConds)!];
  // Phase 2B-2 READ ISOLATION: arama yalnız kendi tenant'ında (platform hariç).
  const ts = tenantWhere(patients, session);
  if (ts) conds.push(ts);
  if (!seesAllCenters(session.role) && session.centerId) {
    conds.push(eq(patients.centerId, session.centerId));
  }

  return db
    .select({
      id: patients.id,
      fullName: patients.fullName,
      phone: patients.phone,
      city: patients.city,
    })
    .from(patients)
    .where(and(...conds))
    .orderBy(desc(patients.createdAt))
    .limit(8);
}
