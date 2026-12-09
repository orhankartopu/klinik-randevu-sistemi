import "server-only";
import { seesAllCenters } from "@/lib/constants";
import { tenantWhere } from "@/lib/tenant";
import { and, eq, ilike, or, gte, lte, desc, asc, inArray, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { inquiries, teamMessages, users, branches, segmentRoutes } from "@/lib/db/schema";
import type { SessionUser } from "@/lib/auth";

/** Kullanıcıya atanmış dil/segmentler (talep yönlendirme). */
export async function getUserSegments(userId: number): Promise<string[]> {
  const rows = await db
    .select({ segment: segmentRoutes.segment })
    .from(segmentRoutes)
    .where(eq(segmentRoutes.userId, userId));
  return rows.map((r) => r.segment);
}

/** Yönetim: tüm segment → temsilci eşlemeleri. */
export async function getSegmentRoutes() {
  return db
    .select({ segment: segmentRoutes.segment, userId: segmentRoutes.userId, userName: users.name })
    .from(segmentRoutes)
    .leftJoin(users, eq(users.id, segmentRoutes.userId));
}

export type InquiryFilters = {
  q?: string;
  status?: "yeni" | "okundu" | "randevu" | "kapandi";
  source?: "web" | "telefon" | "whatsapp";
  hideSpam?: boolean;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
};

const SPAM = sql`(
  ${inquiries.requestNote} ilike '%http%' or
  ${inquiries.requestNote} ilike '%[url%' or
  ${inquiries.requestNote} ilike '%www.%' or
  ${inquiries.requestNote} ilike '%.ru%' or
  ${inquiries.requestNote} ilike '%.biz%'
)`;

function inquiryConds(session: SessionUser, f: InquiryFilters): SQL[] {
  const conds: SQL[] = [];
  const ts = tenantWhere(inquiries, session); // Phase 2B-2 READ ISOLATION
  if (ts) conds.push(ts);
  if (!seesAllCenters(session.role) && session.centerId) {
    conds.push(eq(inquiries.centerId, session.centerId));
  }
  if (f.q) {
    const t = `%${f.q}%`;
    conds.push(or(ilike(inquiries.fullName, t), ilike(inquiries.phone, t))!);
  }
  if (f.status) conds.push(eq(inquiries.status, f.status));
  if (f.source) conds.push(eq(inquiries.source, f.source));
  if (f.hideSpam) conds.push(sql`not ${SPAM}`);
  if (f.from) conds.push(gte(sql`${inquiries.createdAt}::date`, f.from));
  if (f.to) conds.push(lte(sql`${inquiries.createdAt}::date`, f.to));
  return conds;
}

export async function getInquiries(
  session: SessionUser,
  f: InquiryFilters = {},
): Promise<{
  rows: {
    id: number;
    fullName: string;
    phone: string | null;
    source: string;
    requestNote: string | null;
    status: "yeni" | "okundu" | "randevu" | "kapandi";
    createdAt: Date;
    branchName: string | null;
    segment: string | null;
  }[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}> {
  const page = Math.max(1, f.page ?? 1);
  const pageSize = f.pageSize ?? 50;
  const conds = inquiryConds(session, f);
  // Yönetici/superadmin hepsini görür; diğerleri yalnızca kendine atanan segmentleri.
  if (session.role !== "admin" && session.role !== "superadmin") {
    const segs = await getUserSegments(session.id);
    if (segs.length === 0) conds.push(sql`false`);
    else conds.push(inArray(inquiries.segment, segs));
  }
  const where = conds.length ? and(...conds) : undefined;

  const [rows, countRes] = await Promise.all([
    db
      .select({
        id: inquiries.id,
        fullName: inquiries.fullName,
        phone: inquiries.phone,
        source: inquiries.source,
        requestNote: inquiries.requestNote,
        status: inquiries.status,
        createdAt: inquiries.createdAt,
        branchName: branches.name,
        segment: inquiries.segment,
      })
      .from(inquiries)
      .leftJoin(branches, eq(inquiries.branchId, branches.id))
      .where(where)
      .orderBy(desc(inquiries.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db.select({ c: sql<number>`count(*)::int` }).from(inquiries).where(where),
  ]);

  const total = countRes[0]?.c ?? 0;
  return { rows, total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
}

export async function getTeamMessages() {
  return db
    .select({
      id: teamMessages.id,
      body: teamMessages.body,
      createdAt: teamMessages.createdAt,
      userId: teamMessages.userId,
      userName: users.name,
    })
    .from(teamMessages)
    .leftJoin(users, eq(teamMessages.userId, users.id))
    .orderBy(asc(teamMessages.createdAt));
}
