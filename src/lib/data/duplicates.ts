import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

export type DupPatient = {
  id: number;
  fullName: string;
  phone: string;
  createdAt: string;
  repName: string | null;
  apptCount: number;
  ivCount: number;
  hasNote: boolean;
};
export type DupGroup = { key: string; patients: DupPatient[] };

// Ortak/placeholder numaralar (aynı rakam ×10, ör. 5555555555) GERÇEK mükerrer değildir —
// aday dışı bırakılır, yoksa birbiriyle alakasız kişiler birleştirilir.
const REAL_DUP = sql`length(k)=10 AND k IS DISTINCT FROM repeat(substr(k,1,1),10)`;

const KEYED = sql`
  SELECT p.id, p.full_name, p.phone, p.created_at, p.representative_id, p.note, p.phone_key10 AS k
  FROM patients p
`;

/** Aday mükerrer grup sayısı (sayfalama için toplam). */
export async function getDuplicateGroupCount(): Promise<number> {
  const res = await db.execute(sql`
    WITH keyed AS (${KEYED})
    SELECT count(*)::int AS n FROM (
      SELECT k FROM keyed WHERE ${REAL_DUP} GROUP BY k HAVING count(*)>1
    ) g
  `);
  const rows = ((res as unknown as { rows?: Array<{ n: number }> }).rows) ?? [];
  return Number(rows[0]?.n ?? 0);
}

/**
 * Aynı telefona (son 10 hane) sahip hasta kayıtları — sayfalanmış.
 * En kalabalık gruplar önce; her grupta en çok geçmişi olan "önerilen ana kayıt".
 */
export async function getDuplicatePatients(limit = 40, offset = 0): Promise<DupGroup[]> {
  const res = await db.execute(sql`
    WITH keyed AS (${KEYED}),
    grp AS (
      SELECT k, count(*) AS c FROM keyed WHERE ${REAL_DUP} GROUP BY k HAVING count(*)>1
    ),
    page AS (
      SELECT k, c FROM grp ORDER BY c DESC, k LIMIT ${limit} OFFSET ${offset}
    )
    SELECT ke.id, ke.full_name, ke.phone, ke.created_at, ke.k, page.c,
           u.name AS rep_name,
           (ke.note IS NOT NULL AND btrim(ke.note) <> '') AS has_note,
           (SELECT count(*)::int FROM appointments a WHERE a.patient_id=ke.id) AS appt_count,
           (SELECT count(*)::int FROM interviews i WHERE i.patient_id=ke.id) AS iv_count
    FROM keyed ke
    JOIN page ON page.k = ke.k
    LEFT JOIN users u ON u.id = ke.representative_id
    ORDER BY page.c DESC, ke.k, ke.created_at ASC
  `);

  const rows = ((res as unknown as { rows?: Array<{
    id: number; full_name: string; phone: string; created_at: string; k: string;
    rep_name: string | null; has_note: boolean; appt_count: number; iv_count: number;
  }> }).rows) ?? [];

  const map = new Map<string, DupPatient[]>();
  const order: string[] = [];
  for (const r of rows) {
    if (!map.has(r.k)) { map.set(r.k, []); order.push(r.k); }
    map.get(r.k)!.push({
      id: Number(r.id),
      fullName: r.full_name,
      phone: r.phone,
      createdAt: String(r.created_at),
      repName: r.rep_name,
      apptCount: Number(r.appt_count) || 0,
      ivCount: Number(r.iv_count) || 0,
      hasNote: !!r.has_note,
    });
  }
  return order.map((key) => ({ key, patients: map.get(key)! }));
}
