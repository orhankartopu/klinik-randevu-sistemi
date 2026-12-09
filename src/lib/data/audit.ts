import "server-only";
import { and, desc, eq, gte, ilike, lte, or, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { currentTenantWhere } from "@/lib/tenant";
import { activityLogs, patients, users } from "@/lib/db/schema";

export type AuditFilters = {
  userId?: number;
  action?: string;
  q?: string;
  from?: string; // YYYY-MM-DD
  to?: string; // YYYY-MM-DD
  outOfShift?: boolean;
  limit?: number;
};

export type AuditRow = {
  id: number;
  createdAt: Date;
  userId: number | null;
  userName: string | null;
  action: string;
  detail: string | null;
  patientId: number | null;
  patientName: string | null;
  outOfShift: boolean;
};

/** İnsanın okuyacağı işlem etiketleri. */
export const ACTION_LABELS: Record<string, string> = {
  hasta_ekle: "Hasta eklendi",
  hasta_duzenle: "Hasta düzenlendi",
  hasta_birlestir: "Mükerrer birleştirildi",
  randevu_ekle: "Randevu eklendi",
  randevu_duzenle: "Randevu düzenlendi",
  randevu_sil: "Randevu silindi",
  randevu_iptal: "Randevu iptal edildi",
  randevu_durum: "Randevu durumu değişti",
  gorusme_ekle: "Görüşme eklendi",
  gorusme_sil: "Görüşme silindi",
  tekrar_ara_ekle: "Tekrar ara eklendi",
  tekrar_ara_sil: "Tekrar ara silindi",
  hatirlatma_ekle: "Hatırlatma eklendi",
  impersonate: "Kullanıcı taklidi",
  db_yedek_indir: "DB yedeği indirildi",
  bekleme_ekle: "Bekleme listesine eklendi",
  bekleme_durum: "Bekleme durumu değişti",
  durum_degistir: "Randevu durumu değişti",
  ai_shadow_transcript_view: "AI öneri dökümü görüntülendi",
};
export const actionLabel = (a: string) => ACTION_LABELS[a] ?? a;

export async function getActivityLog(f: AuditFilters = {}): Promise<AuditRow[]> {
  const conds = [];
  const ts = await currentTenantWhere(activityLogs); // Phase 2B-2 READ ISOLATION
  if (ts) conds.push(ts);
  if (f.userId) conds.push(eq(activityLogs.userId, f.userId));
  if (f.action) conds.push(eq(activityLogs.action, f.action));
  if (f.outOfShift) conds.push(eq(activityLogs.outOfShift, true));
  if (f.from) conds.push(gte(activityLogs.createdAt, sql`${f.from}::date`));
  if (f.to) conds.push(lte(activityLogs.createdAt, sql`${f.to}::date + interval '1 day'`));
  if (f.q && f.q.trim()) {
    const t = `%${f.q.trim()}%`;
    conds.push(or(ilike(patients.fullName, t), ilike(activityLogs.detail, t), ilike(activityLogs.userName, t)));
  }

  return db
    .select({
      id: activityLogs.id,
      createdAt: activityLogs.createdAt,
      userId: activityLogs.userId,
      userName: activityLogs.userName,
      action: activityLogs.action,
      detail: activityLogs.detail,
      patientId: activityLogs.patientId,
      patientName: patients.fullName,
      outOfShift: activityLogs.outOfShift,
    })
    .from(activityLogs)
    .leftJoin(patients, eq(activityLogs.patientId, patients.id))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(activityLogs.createdAt))
    .limit(Math.min(f.limit ?? 300, 1000));
}

/** Filtre açılır listeleri: log'u olan kullanıcılar + geçen işlem tipleri. */
export async function getAuditFacets(): Promise<{
  users: { id: number; name: string }[];
  actions: string[];
}> {
  const us = await db
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(await currentTenantWhere(users)) // Phase 2B-2 READ ISOLATION
    .orderBy(users.name);
  const acts = await db
    .selectDistinct({ action: activityLogs.action })
    .from(activityLogs)
    .where(await currentTenantWhere(activityLogs));
  return { users: us, actions: acts.map((a) => a.action).sort() };
}
