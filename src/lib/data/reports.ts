import "server-only";
import { seesAllCenters } from "@/lib/constants";
import { tenantWhere } from "@/lib/tenant";
import { and, eq, gte, lte, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { patients, interviews, appointments, inquiries } from "@/lib/db/schema";
import type { SessionUser } from "@/lib/auth";
import type { AppointmentType, CallType } from "@/lib/db/schema";

export async function getReportData(
  session: SessionUser,
  range: { from: string; to: string },
) {
  const isAdmin = seesAllCenters(session.role);
  const cid = session.centerId ?? -1;

  const patScope = and(tenantWhere(patients, session), isAdmin ? undefined : eq(patients.centerId, cid));
  const ivScope = and(tenantWhere(interviews, session), isAdmin ? undefined : eq(interviews.centerId, cid));
  const apScope = and(tenantWhere(appointments, session), isAdmin ? undefined : eq(appointments.centerId, cid));

  const [patCount, ivCount, apCount, breakdown] = await Promise.all([
    db
      .select({ c: sql<number>`count(*)::int` })
      .from(patients)
      .where(
        and(
          gte(sql`${patients.createdAt}::date`, range.from),
          lte(sql`${patients.createdAt}::date`, range.to),
          patScope,
        ),
      ),
    db
      .select({ c: sql<number>`count(*)::int` })
      .from(interviews)
      .where(
        and(
          gte(sql`${interviews.createdAt}::date`, range.from),
          lte(sql`${interviews.createdAt}::date`, range.to),
          ivScope,
        ),
      ),
    db
      .select({ c: sql<number>`count(*)::int` })
      .from(appointments)
      .where(
        and(
          gte(appointments.date, range.from),
          lte(appointments.date, range.to),
          apScope,
        ),
      ),
    // Donut: "Gelen Hasta" — sadece gelen (geldi) randevular, tipe göre
    db
      .select({
        type: appointments.type,
        c: sql<number>`count(*)::int`,
      })
      .from(appointments)
      .where(
        and(
          gte(appointments.date, range.from),
          lte(appointments.date, range.to),
          eq(appointments.status, "geldi"),
          apScope,
        ),
      )
      .groupBy(appointments.type),
  ]);

  const byType: Record<AppointmentType, number> = {
    randevu: 0,
    kontrol: 0,
    seans: 0,
    operasyon: 0,
  };
  for (const b of breakdown) byType[b.type] = b.c;

  return {
    patientCount: patCount[0]?.c ?? 0,
    interviewCount: ivCount[0]?.c ?? 0,
    appointmentCount: apCount[0]?.c ?? 0,
    byType,
    total: Object.values(byType).reduce((a, b) => a + b, 0),
  };
}

const cnt = sql<number>`count(*)::int`;

/**
 * Dönüşüm hunisi: Talep → Görüşme → Randevu → Geldi → Operasyon.
 * Talep/Görüşme kayıt tarihine, Randevu/Geldi/Operasyon randevu tarihine göre
 * dönem içi hacmi gösterir (kohort değil, dönemsel aktivite).
 */
export async function getFunnelData(
  session: SessionUser,
  range: { from: string; to: string },
) {
  const isAdmin = seesAllCenters(session.role);
  const cid = session.centerId ?? -1;
  const inqScope = and(tenantWhere(inquiries, session), isAdmin ? undefined : eq(inquiries.centerId, cid));
  const ivScope = and(tenantWhere(interviews, session), isAdmin ? undefined : eq(interviews.centerId, cid));
  const apScope = and(tenantWhere(appointments, session), isAdmin ? undefined : eq(appointments.centerId, cid));

  const [talep, gorusme, randevu, geldi, operasyon] = await Promise.all([
    db.select({ c: cnt }).from(inquiries).where(
      and(
        gte(sql`${inquiries.createdAt}::date`, range.from),
        lte(sql`${inquiries.createdAt}::date`, range.to),
        inqScope,
      ),
    ),
    db.select({ c: cnt }).from(interviews).where(
      and(
        gte(sql`${interviews.createdAt}::date`, range.from),
        lte(sql`${interviews.createdAt}::date`, range.to),
        ivScope,
      ),
    ),
    db.select({ c: cnt }).from(appointments).where(
      and(gte(appointments.date, range.from), lte(appointments.date, range.to), apScope),
    ),
    db.select({ c: cnt }).from(appointments).where(
      and(
        gte(appointments.date, range.from),
        lte(appointments.date, range.to),
        eq(appointments.status, "geldi"),
        apScope,
      ),
    ),
    db.select({ c: cnt }).from(appointments).where(
      and(
        gte(appointments.date, range.from),
        lte(appointments.date, range.to),
        eq(appointments.status, "geldi"),
        eq(appointments.type, "operasyon"),
        apScope,
      ),
    ),
  ]);

  return {
    talep: talep[0]?.c ?? 0,
    gorusme: gorusme[0]?.c ?? 0,
    randevu: randevu[0]?.c ?? 0,
    geldi: geldi[0]?.c ?? 0,
    operasyon: operasyon[0]?.c ?? 0,
  };
}

/**
 * Kaynak analizi: hastalar kayıt kaynağına (web/telefon/whatsapp) göre.
 * Her kaynak için dönemde kayıt olan hasta sayısı + o kaynaktan gelen
 * (dönem içinde gerçekleşen) operasyon sayısı.
 */
export async function getSourceData(
  session: SessionUser,
  range: { from: string; to: string },
) {
  const isAdmin = seesAllCenters(session.role);
  const cid = session.centerId ?? -1;
  const patScope = and(tenantWhere(patients, session), isAdmin ? undefined : eq(patients.centerId, cid));
  const apScope = and(tenantWhere(appointments, session), isAdmin ? undefined : eq(appointments.centerId, cid));

  const [byPatient, byOperation] = await Promise.all([
    db
      .select({ source: patients.callType, c: cnt })
      .from(patients)
      .where(
        and(
          gte(sql`${patients.createdAt}::date`, range.from),
          lte(sql`${patients.createdAt}::date`, range.to),
          patScope,
        ),
      )
      .groupBy(patients.callType),
    db
      .select({ source: patients.callType, c: cnt })
      .from(appointments)
      .innerJoin(patients, eq(appointments.patientId, patients.id))
      .where(
        and(
          gte(appointments.date, range.from),
          lte(appointments.date, range.to),
          eq(appointments.status, "geldi"),
          eq(appointments.type, "operasyon"),
          apScope,
        ),
      )
      .groupBy(patients.callType),
  ]);

  const sources: CallType[] = ["web", "telefon", "whatsapp"];
  const patMap = new Map(byPatient.map((r) => [r.source, r.c]));
  const opMap = new Map(byOperation.map((r) => [r.source, r.c]));

  return sources.map((s) => ({
    source: s,
    patients: patMap.get(s) ?? 0,
    operations: opMap.get(s) ?? 0,
  }));
}
