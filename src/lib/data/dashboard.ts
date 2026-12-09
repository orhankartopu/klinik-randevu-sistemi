import "server-only";
import { and, eq, gte, lte, desc, asc, sql, type SQL } from "drizzle-orm";
import { tenantWhere } from "@/lib/tenant";
import { db } from "@/lib/db";
import {
  appointments,
  inquiries,
  reminders,
  recalls,
  patients,
  doctors,
  treatments,
  users,
  interviews,
} from "@/lib/db/schema";
import type { SessionUser } from "@/lib/auth";
import type { AppointmentType } from "@/lib/db/schema";

const MONTHS_SHORT = [
  "Oca", "Şub", "Mar", "Nis", "May", "Haz",
  "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara",
];
function pad(n: number) {
  return String(n).padStart(2, "0");
}

export async function getDashboardData(session: SessionUser, dateStr: string) {
  const isAdmin = session.role === "admin" || session.role === "superadmin";
  const cid = session.centerId ?? -1;

  // Phase 2B-2 READ ISOLATION: tenant (superadmin=platform→undefined) + mevcut center scope.
  const apScope = and(tenantWhere(appointments, session), isAdmin ? undefined : eq(appointments.centerId, cid));
  const inqScope = and(tenantWhere(inquiries, session), isAdmin ? undefined : eq(inquiries.centerId, cid));
  const remScope = and(tenantWhere(reminders, session), isAdmin ? undefined : eq(reminders.centerId, cid));
  const recScope = and(tenantWhere(recalls, session), isAdmin ? undefined : eq(recalls.centerId, cid));
  const patScope = and(tenantWhere(patients, session), isAdmin ? undefined : eq(patients.centerId, cid));
  const ivScope = tenantWhere(interviews, session);

  // Tarih sınırları
  const now = new Date(dateStr + "T00:00:00Z");
  const monthStart = `${now.getUTCFullYear()}-${pad(now.getUTCMonth() + 1)}-01`;
  const lastDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
  const monthEnd = `${now.getUTCFullYear()}-${pad(now.getUTCMonth() + 1)}-${pad(lastDay)}`;
  const months: { key: string; label: string }[] = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    months.push({
      key: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`,
      label: MONTHS_SHORT[d.getUTCMonth()],
    });
  }
  const sixStart = `${months[0].key}-01`;

  const one = (v: number | undefined) => v ?? 0;

  const [
    totalPatients,
    monthNewPatients,
    monthAppts,
    newInquiries,
    totalInterviews,
    trendRows,
    typeRows,
    repRows,
    upcomingAppts,
    reminderList,
    recallList,
    inquiryList,
  ] = await Promise.all([
    db.select({ c: sql<number>`count(*)::int` }).from(patients).where(patScope),
    db.select({ c: sql<number>`count(*)::int` }).from(patients)
      .where(and(gte(sql`${patients.createdAt}::date`, monthStart), patScope)),
    db.select({ c: sql<number>`count(*)::int` }).from(appointments)
      .where(and(gte(appointments.date, monthStart), lte(appointments.date, monthEnd), apScope)),
    db.select({ c: sql<number>`count(*)::int` }).from(inquiries)
      .where(and(eq(inquiries.status, "yeni"), inqScope)),
    db.select({ c: sql<number>`count(*)::int` }).from(interviews).where(ivScope),
    // aylık trend (son 6 ay)
    db.select({
      ym: sql<string>`to_char(${appointments.date}::date, 'YYYY-MM')`,
      c: sql<number>`count(*)::int`,
    }).from(appointments)
      .where(and(gte(appointments.date, sixStart), lte(appointments.date, monthEnd), apScope))
      .groupBy(sql`to_char(${appointments.date}::date, 'YYYY-MM')`),
    // tip dağılımı (son 6 ay)
    db.select({ type: appointments.type, c: sql<number>`count(*)::int` }).from(appointments)
      .where(and(gte(appointments.date, sixStart), lte(appointments.date, monthEnd), apScope))
      .groupBy(appointments.type),
    // temsilci performansı (bu ay yeni hasta)
    db.select({ name: users.name, c: sql<number>`count(*)::int` })
      .from(patients)
      .innerJoin(users, eq(patients.representativeId, users.id))
      .where(and(gte(sql`${patients.createdAt}::date`, monthStart), patScope))
      .groupBy(users.name)
      .orderBy(desc(sql`count(*)`))
      .limit(6),
    // yaklaşan randevular
    db.select({
      id: appointments.id,
      date: appointments.date,
      time: appointments.time,
      type: appointments.type,
      status: appointments.status,
      patientId: appointments.patientId,
      patientName: patients.fullName,
      doctorName: doctors.name,
      treatmentName: treatments.name,
    }).from(appointments)
      .innerJoin(patients, eq(appointments.patientId, patients.id))
      .leftJoin(doctors, eq(appointments.doctorId, doctors.id))
      .leftJoin(treatments, eq(appointments.treatmentId, treatments.id))
      .where(and(gte(appointments.date, dateStr), apScope))
      .orderBy(asc(appointments.date), asc(appointments.time))
      .limit(8),
    // yaklaşan hatırlatmalar
    db.select({
      id: reminders.id, remindAt: reminders.remindAt, note: reminders.note,
      patientName: patients.fullName, repName: users.name,
    }).from(reminders)
      .leftJoin(patients, eq(reminders.patientId, patients.id))
      .leftJoin(users, eq(reminders.representativeId, users.id))
      .where(and(eq(reminders.isDone, false), gte(reminders.remindAt, dateStr), remScope))
      .orderBy(asc(reminders.remindAt)).limit(6),
    // tekrar ara
    db.select({
      id: recalls.id, recallAt: recalls.recallAt, note: recalls.note,
      patientName: patients.fullName, repName: users.name,
    }).from(recalls)
      .leftJoin(patients, eq(recalls.patientId, patients.id))
      .leftJoin(users, eq(recalls.representativeId, users.id))
      .where(and(eq(recalls.status, "bekliyor"), gte(recalls.recallAt, dateStr), recScope))
      .orderBy(asc(recalls.recallAt)).limit(6),
    // son gelen talepler
    db.select({
      id: inquiries.id, fullName: inquiries.fullName, phone: inquiries.phone,
      source: inquiries.source, status: inquiries.status, createdAt: inquiries.createdAt,
    }).from(inquiries)
      .where(inqScope)
      .orderBy(desc(inquiries.createdAt)).limit(6),
  ]);

  // trend haritası
  const trendMap = new Map(trendRows.map((r) => [r.ym, r.c]));
  const trend = months.map((m) => ({ label: m.label, count: trendMap.get(m.key) ?? 0 }));
  const trendMax = Math.max(1, ...trend.map((t) => t.count));

  const byType: Record<AppointmentType, number> = { randevu: 0, kontrol: 0, seans: 0, operasyon: 0 };
  for (const t of typeRows) byType[t.type] = t.c;

  return {
    kpi: {
      totalPatients: one(totalPatients[0]?.c),
      monthNewPatients: one(monthNewPatients[0]?.c),
      monthAppts: one(monthAppts[0]?.c),
      newInquiries: one(newInquiries[0]?.c),
      totalInterviews: one(totalInterviews[0]?.c),
    },
    trend,
    trendMax,
    byType,
    typeTotal: Object.values(byType).reduce((a, b) => a + b, 0),
    topReps: repRows,
    upcomingAppts,
    reminderList,
    recallList,
    inquiryList,
  };
}
