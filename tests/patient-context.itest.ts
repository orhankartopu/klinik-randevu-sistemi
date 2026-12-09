import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { getPatientContext, getPatientContextForTenant } from "@/lib/ai/context/patient-context";
import type { SessionUser } from "@/lib/auth";

// Salt-okuma integration testleri. Prod DB'ye YAZMAZ. Gerçek tenant-1 hasta kullanır.
const T1 = { id: 1, name: "t", email: "t@t", role: "admin", centerId: null, doctorId: null, tenantId: 1 } as unknown as SessionUser;
const T2 = { ...T1, tenantId: 2 } as unknown as SessionUser;
const PID = 337191; // tenant-1, zengin geçmiş (Phase 1.21'de doğrulandı)
const FAR_PAST = "2010-01-01T00:00:00Z"; // tüm prod verisinden önce (appts 2015+, calls 2025+)

test("cross-tenant patient -> null (deny, bilgi sızmaz)", async () => {
  assert.equal(await getPatientContext(T2, PID, new Date()), null);
});

test("not-found patient -> null", async () => {
  assert.equal(await getPatientContext(T1, 999_999_999, new Date()), null);
});

test("same-tenant -> context döner, flag'ler true", async () => {
  const c = await getPatientContext(T1, PID, new Date());
  assert.ok(c, "context null olmamalı");
  assert.equal(c!.patient.id, PID);
  assert.equal(c!.patient.tenantId, 1);
  assert.equal(c!.dataQuality.tenantScoped, true);
  assert.equal(c!.dataQuality.pointInTimeSafe, true);
});

test("far-past asOf -> tüm geçmiş 0, daysSince null (no future leakage)", async () => {
  const c = await getPatientContext(T1, PID, FAR_PAST);
  assert.ok(c);
  assert.equal(c!.history.priorCalls, 0);
  assert.equal(c!.history.priorAppointments, 0);
  assert.equal(c!.history.priorAttended, 0);
  assert.equal(c!.history.priorNoShow, 0);
  assert.equal(c!.history.priorOperations, 0);
  assert.equal(c!.history.daysSinceLastCall, null);
  assert.equal(c!.history.daysSinceLastAppointment, null);
  assert.equal(c!.history.daysSinceLastOperation, null);
});

test("asOf'ta monoton: now >= geçmiş (event after asOf hariç)", async () => {
  const mid = await getPatientContext(T1, PID, "2024-01-01T00:00:00Z");
  const now = await getPatientContext(T1, PID, new Date());
  assert.ok(mid && now);
  assert.ok(now!.history.priorCalls >= mid!.history.priorCalls);
  assert.ok(now!.history.priorAppointments >= mid!.history.priorAppointments);
  assert.ok(now!.history.priorAttended >= mid!.history.priorAttended);
  assert.ok(now!.history.priorOperations >= mid!.history.priorOperations);
});

test("prior counts >= 0 ve attended+noshow toplam mantıklı", async () => {
  const c = await getPatientContext(T1, PID, new Date());
  assert.ok(c!.history.priorAttended >= 0 && c!.history.priorNoShow >= 0);
  assert.ok(c!.history.priorOperations >= 0);
  // 337191: çok geldi, en az 1 operasyon (doğrulandı) → pozitif sinyal
  assert.ok(c!.history.priorAttended > 0);
  assert.ok(c!.history.priorOperations > 0);
});

test("deterministik: aynı girdi -> aynı çıktı", async () => {
  const a = await getPatientContext(T1, PID, "2024-06-01T00:00:00Z");
  const b = await getPatientContext(T1, PID, "2024-06-01T00:00:00Z");
  assert.deepEqual(a, b);
});

test("STATİK LEAKAGE: impl KODU (yorumlar hariç) outcome/revenue kolonlarına referans vermez", () => {
  const raw = readFileSync("src/lib/ai/context/patient-context.ts", "utf8");
  // Yorumları çıkar — dokümantasyon amaçlı "HARİÇ: ..." listesi kodda kullanım sayılmaz.
  const src = raw.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  for (const bad of [
    "conversion_training_base",
    "total_revenue_tl",
    "appointment_after_call",
    "attended_after_call",
    "operation_after_call",
    "patient_medisis_enrichment",
    "ml_predictions",
  ]) {
    assert.equal(src.includes(bad), false, `leakage referansı bulundu: ${bad}`);
  }
});

/* ---- Phase 1.24C: known vs occurred appointment semantiği ---- */

test("known >= occurred (her zaman)", async () => {
  const c = await getPatientContext(T1, PID, new Date());
  assert.ok(c!.history.priorAppointmentsKnown >= c!.history.priorAppointmentsOccurred);
});

test("priorAppointments = priorAppointmentsKnown (geriye-uyum alias)", async () => {
  const c = await getPatientContext(T1, PID, new Date());
  assert.equal(c!.history.priorAppointments, c!.history.priorAppointmentsKnown);
});

test("anchor/gelecek: created_at<asOf ama date>=asOf -> known dahil, occurred hariç", async () => {
  // pid 422803, ilk muayenesini gününden önce almış (parity örneği): known=1, occurred=0.
  const c = await getPatientContext(T1, 422803, "2026-07-14T00:00:00Z");
  assert.ok(c, "hasta bulunmalı");
  assert.equal(c!.history.priorAppointmentsOccurred, 0);
  assert.ok(c!.history.priorAppointmentsKnown >= 1);
  assert.ok(c!.history.priorAppointmentsKnown > c!.history.priorAppointmentsOccurred);
});

test("date<asOf & created_at<asOf: ikisine de dahil (occurred>0 örneği)", async () => {
  const c = await getPatientContext(T1, PID, new Date());
  assert.ok(c!.history.priorAppointmentsOccurred > 0);
  assert.ok(c!.history.priorAppointmentsKnown >= c!.history.priorAppointmentsOccurred);
});

test("far-past: known ve occurred ikisi de 0", async () => {
  const c = await getPatientContext(T1, PID, FAR_PAST);
  assert.equal(c!.history.priorAppointmentsKnown, 0);
  assert.equal(c!.history.priorAppointmentsOccurred, 0);
});

/* ---- Phase 1.24F: session'sız internal tenant resolver ---- */

const SUPERADMIN = { id: 9, name: "s", email: "s@s", role: "superadmin", centerId: null, doctorId: null, tenantId: 1 } as unknown as SessionUser;

test("internal: same tenant -> context döner", async () => {
  const c = await getPatientContextForTenant(1, PID, new Date());
  assert.ok(c, "context null olmamalı");
  assert.equal(c!.patient.id, PID);
  assert.equal(c!.patient.tenantId, 1);
});

test("internal: cross-tenant -> null (bypass yok, data leak yok)", async () => {
  const c = await getPatientContextForTenant(2, PID, new Date()); // PID tenant-1
  assert.equal(c, null);
});

test("internal: geçersiz tenantId -> reject (throw)", async () => {
  for (const bad of [0, -1, 1.5, Number.NaN, undefined as unknown as number]) {
    await assert.rejects(() => getPatientContextForTenant(bad, PID, new Date()));
  }
});

test("internal ≡ public(admin) aynı tenant için (deepEqual)", async () => {
  const asOf = "2024-06-01T00:00:00Z";
  const pub = await getPatientContext(T1, PID, asOf);       // admin, tenant 1
  const int = await getPatientContextForTenant(1, PID, asOf);
  assert.deepEqual(int, pub);
});

test("public superadmin: platform semantiği korunur (tenant-1 hasta erişilebilir)", async () => {
  const c = await getPatientContext(SUPERADMIN, PID, new Date());
  assert.ok(c, "superadmin platform scope ile hastayı görmeli");
  assert.equal(c!.patient.id, PID);
});

/* ---- Phase 1.24G: priorUnreachedCount ---- */

test("priorUnreachedCount alanı mevcut ve >= 0", async () => {
  const c = await getPatientContext(T1, PID, new Date());
  assert.equal(typeof c!.history.priorUnreachedCount, "number");
  assert.ok(c!.history.priorUnreachedCount >= 0);
});

test("priorUnreachedCount far-past = 0 (no future leakage)", async () => {
  const c = await getPatientContext(T1, PID, FAR_PAST);
  assert.equal(c!.history.priorUnreachedCount, 0);
});
