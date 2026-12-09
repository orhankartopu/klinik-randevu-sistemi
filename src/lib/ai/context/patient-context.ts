import "server-only";
import { and, eq, sql } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { db } from "@/lib/db";
import { patients, appointments, callLogs } from "@/lib/db/schema";
import { tenantWhere, tenantIdOf } from "@/lib/tenant";
import type { SessionUser } from "@/lib/auth";

/**
 * PatientContext v1 — merkezi, tenant-safe, POINT-IN-TIME-safe hasta bağlamı.
 *
 * FOUNDATION ONLY: hiçbir mevcut AI servisi bunu HENÜZ kullanmaz.
 * T3 / call-action / advisor / conversion_training_base / UI DEĞİŞMEZ.
 *
 * İki erişim yolu:
 *  - `getPatientContext(session, ...)`  — public/user-facing; session'ın tenant/platform
 *    (superadmin) semantiğini KORUR (mevcut davranış birebir).
 *  - `getPatientContextForTenant(tenantId, ...)` — session'sız internal resolver; YALNIZ
 *    numeric tenantId ile çalışır, HER sorguya `tenant_id = tenantId` uygular, platform/
 *    superadmin bypass'ı YOKTUR, geçersiz tenantId'yi reddeder. (T3 gibi session'sız
 *    tüketiciler içindir.)
 *
 * Sözleşme:
 *  - `asOf` sert zaman sınırıdır. Yalnız `asOf`'tan ÖNCE bilinebilen bilgi girer.
 *  - Salt-okuma, yan etkisiz, deterministik.
 *  - Cross-tenant patientId → `null` (NOT FOUND eşdeğeri, bilgi sızmaz).
 *
 * KESİNLİKLE HARİÇ (v1): lifetime revenue, future/current outcome (appointment/attended/
 * operation sonrası), çağrının KENDİ AI insight'ı, prediction chaining, gerçek agent
 * kimliği, price/waitlist/recall status.
 */

export type PatientContext = {
  asOf: string; // ISO
  patient: {
    id: number;
    tenantId: number;
    source: string | null; // patients.call_type (lead kaynağı) — gerçek agent DEĞİL
    city: string | null;
    country: string | null;
    createdAt: string | Date | null;
  };
  history: {
    priorCalls: number;
    // priorAppointments: geriye-uyum ALIAS'ı = priorAppointmentsKnown (created_at < asOf).
    priorAppointments: number;
    // priorAppointmentsKnown: appointments.created_at < asOf (asOf'ta BİLİNEN randevu; ileri-tarihli/anchor dahil).
    priorAppointmentsKnown: number;
    // priorAppointmentsOccurred: appointments.date < asOf(gün) (GERÇEKLEŞMİŞ randevu; anchor/gelecek hariç).
    priorAppointmentsOccurred: number;
    priorAttended: number;
    priorNoShow: number;
    // priorUnreachedCount: appointments.date < asOf(gün) AND status='ulasilamadi'.
    priorUnreachedCount: number;
    priorOperations: number;
    daysSinceLastCall: number | null;
    daysSinceLastAppointment: number | null;
    daysSinceLastOperation: number | null;
  };
  currentState: {
    knownPendingAppointment: boolean;
  };
  dataQuality: {
    pointInTimeSafe: boolean;
    tenantScoped: boolean;
    warnings: string[];
  };
};

/** Bağlam kapsamı: ya oturum (platform/tenant semantiği) ya da salt tenant (internal, bypass yok). */
type ContextScope =
  | { kind: "session"; session: SessionUser }
  | { kind: "tenant"; tenantId: number };

/** Kapsama göre tenant filtresi. session → tenantWhere (superadmin=platform); tenant → HER ZAMAN eq (bypass yok). */
function scopedTenantFilter(table: { tenantId: PgColumn }, scope: ContextScope) {
  if (scope.kind === "session") return tenantWhere(table, scope.session);
  return eq(table.tenantId, scope.tenantId);
}
function scopeTenantId(scope: ContextScope): number {
  return scope.kind === "tenant" ? scope.tenantId : tenantIdOf(scope.session);
}

const N = (v: unknown): number => Number(v ?? 0) || 0;
function daysBetween(fromDate: Date, toDate: Date): number {
  return Math.floor((toDate.getTime() - fromDate.getTime()) / 86_400_000);
}

/**
 * PUBLIC — oturum tabanlı. superadmin/platform semantiği KORUNUR (mevcut davranış).
 * Başka tenant / bulunamayan hasta → `null`.
 */
export async function getPatientContext(
  session: SessionUser,
  patientId: number,
  asOf: Date | string,
): Promise<PatientContext | null> {
  return resolvePatientContext({ kind: "session", session }, patientId, asOf);
}

/**
 * INTERNAL — session'sız, salt tenant-scoped. T3 gibi yalnız numeric tenantId taşıyan
 * tüketiciler içindir. Platform/superadmin bypass YOKTUR; her sorgu `tenant_id = tenantId`.
 * Geçersiz tenantId (0/negatif/tam-sayı-değil/undefined) → reddedilir.
 */
export async function getPatientContextForTenant(
  tenantId: number,
  patientId: number,
  asOf: Date | string,
): Promise<PatientContext | null> {
  if (!Number.isInteger(tenantId) || tenantId <= 0) {
    throw new Error(
      "getPatientContextForTenant: geçersiz tenantId (pozitif tam sayı zorunlu; platform/superadmin bypass yok).",
    );
  }
  return resolvePatientContext({ kind: "tenant", tenantId }, patientId, asOf);
}

/** Ortak çözümleyici — SQL/mantık tek yerde; yalnız tenant filtresi kapsama göre değişir. */
async function resolvePatientContext(
  scope: ContextScope,
  patientId: number,
  asOf: Date | string,
): Promise<PatientContext | null> {
  const asOfTs = asOf instanceof Date ? asOf : new Date(asOf);
  if (Number.isNaN(asOfTs.getTime())) throw new Error("resolvePatientContext: geçersiz asOf");
  const asOfIso = asOfTs.toISOString();
  const asOfDate = asOfIso.slice(0, 10); // 'YYYY-MM-DD' — DATE kolonları için gün sınırı (strict <)

  // 1) Hasta — tenant zorunlu. Başka tenant id'si → satır dönmez → null (bilgi sızmaz).
  const [patient] = await db
    .select({
      id: patients.id,
      tenantId: patients.tenantId,
      source: patients.callType,
      city: patients.city,
      country: patients.country,
      createdAt: patients.createdAt,
    })
    .from(patients)
    .where(and(eq(patients.id, patientId), scopedTenantFilter(patients, scope)));
  if (!patient) return null;

  // 2) Randevu geçmişi — tek sorgu (tenant-scoped, point-in-time).
  const [appt] = await db
    .select({
      priorAppointmentsKnown: sql<number>`count(*) filter (where ${appointments.createdAt} < ${asOfIso})`,
      priorAppointmentsOccurred: sql<number>`count(*) filter (where ${appointments.date} < ${asOfDate})`,
      priorAttended: sql<number>`count(*) filter (where ${appointments.date} < ${asOfDate} and ${appointments.status} = 'geldi')`,
      priorNoShow: sql<number>`count(*) filter (where ${appointments.date} < ${asOfDate} and ${appointments.status} = 'gelmedi')`,
      priorUnreached: sql<number>`count(*) filter (where ${appointments.date} < ${asOfDate} and ${appointments.status} = 'ulasilamadi')`,
      priorOperations: sql<number>`count(*) filter (where ${appointments.type} = 'operasyon' and ${appointments.status} = 'geldi' and ${appointments.date} < ${asOfDate})`,
      lastApptDate: sql<string | null>`max(${appointments.date}) filter (where ${appointments.date} < ${asOfDate})`,
      lastOpDate: sql<string | null>`max(${appointments.date}) filter (where ${appointments.type} = 'operasyon' and ${appointments.status} = 'geldi' and ${appointments.date} < ${asOfDate})`,
      pending: sql<number>`count(*) filter (where ${appointments.createdAt} < ${asOfIso} and ${appointments.date} >= ${asOfDate})`,
    })
    .from(appointments)
    .where(and(eq(appointments.patientId, patientId), scopedTenantFilter(appointments, scope)));

  // 3) Çağrı geçmişi — tek sorgu.
  const [call] = await db
    .select({
      priorCalls: sql<number>`count(*) filter (where ${callLogs.startedAt} < ${asOfIso})`,
      lastCallAt: sql<string | null>`max(${callLogs.startedAt}) filter (where ${callLogs.startedAt} < ${asOfIso})`,
    })
    .from(callLogs)
    .where(and(eq(callLogs.patientId, patientId), scopedTenantFilter(callLogs, scope)));

  const lastCallAt = call?.lastCallAt ? new Date(call.lastCallAt) : null;
  const lastApptDate = appt?.lastApptDate ? new Date(appt.lastApptDate + "T00:00:00Z") : null;
  const lastOpDate = appt?.lastOpDate ? new Date(appt.lastOpDate + "T00:00:00Z") : null;
  const asOfMidnight = new Date(asOfDate + "T00:00:00Z");

  const warnings: string[] = [];
  warnings.push("appointment.status current değeri kullanılır (date<asOf için outcome realize kabul edilir).");

  return {
    asOf: asOfIso,
    patient: {
      id: patient.id,
      tenantId: N(patient.tenantId) || scopeTenantId(scope),
      source: patient.source ?? null,
      city: patient.city ?? null,
      country: patient.country ?? null,
      createdAt: patient.createdAt ?? null,
    },
    history: {
      priorCalls: N(call?.priorCalls),
      // priorAppointments = Known (geriye-uyum alias; mevcut davranış korunur).
      priorAppointments: N(appt?.priorAppointmentsKnown),
      priorAppointmentsKnown: N(appt?.priorAppointmentsKnown),
      priorAppointmentsOccurred: N(appt?.priorAppointmentsOccurred),
      priorAttended: N(appt?.priorAttended),
      priorNoShow: N(appt?.priorNoShow),
      priorUnreachedCount: N(appt?.priorUnreached),
      priorOperations: N(appt?.priorOperations),
      daysSinceLastCall: lastCallAt ? daysBetween(lastCallAt, asOfTs) : null,
      daysSinceLastAppointment: lastApptDate ? daysBetween(lastApptDate, asOfMidnight) : null,
      daysSinceLastOperation: lastOpDate ? daysBetween(lastOpDate, asOfMidnight) : null,
    },
    currentState: {
      knownPendingAppointment: N(appt?.pending) > 0,
    },
    dataQuality: {
      pointInTimeSafe: true,
      tenantScoped: true,
      warnings,
    },
  };
}
