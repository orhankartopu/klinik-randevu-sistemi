/**
 * Phase 2B-2 — READ ISOLATION integration test. Throwaway PG (DATABASE_URL).
 * İki tenant (A=1, B=2) + minimum veri. GERÇEK data fonksiyonlarını A/B/superadmin
 * session'larıyla çağırıp cross-tenant read + by-id izolasyonunu doğrular.
 *   DATABASE_URL=postgresql://t:t@localhost:5599/t \
 *     npx tsx --tsconfig tests/tsconfig.itest.json --test tests/tenant-read-isolation.itest.ts
 */
import assert from "node:assert/strict";
import { test, before } from "node:test";
import { sql } from "drizzle-orm";
import { db } from "../src/lib/db";
import { tenants, centers, users, patients, appointments, interviews, inquiries } from "../src/lib/db/schema";
import { getPatients, getPatientDetail } from "../src/lib/data/patients";
import { getAppointments } from "../src/lib/data/appointments";
import { getInquiries } from "../src/lib/data/messages";

type S = Parameters<typeof getPatients>[0];
const sessA: S = { id: 10, name: "RepA", email: "a@a", role: "temsilci", tenantId: 1, centerId: null, doctorId: null };
const sessB: S = { id: 20, name: "RepB", email: "b@b", role: "temsilci", tenantId: 2, centerId: null, doctorId: null };
const sessSuper: S = { id: 1, name: "Super", email: "s@s", role: "superadmin", tenantId: 1, centerId: null, doctorId: null };

let pA = 0, pB = 0;

before(async () => {
  // temiz
  await db.execute(sql`truncate table interviews, appointments, inquiries, patients, users, centers, tenants restart identity cascade`);
  await db.insert(tenants).values([
    { id: 1, name: "Tenant A", slug: "tenant-a" },
    { id: 2, name: "Tenant B", slug: "tenant-b" },
  ]);
  const [cA] = await db.insert(centers).values({ name: "Merkez A", tenantId: 1 }).returning({ id: centers.id });
  const [cB] = await db.insert(centers).values({ name: "Merkez B", tenantId: 2 }).returning({ id: centers.id });
  await db.insert(users).values([
    { id: 10, name: "RepA", email: "a@a", passwordHash: "x", role: "temsilci", tenantId: 1, centerId: cA.id },
    { id: 20, name: "RepB", email: "b@b", passwordHash: "x", role: "temsilci", tenantId: 2, centerId: cB.id },
  ]);
  const [rpA] = await db.insert(patients).values({ fullName: "Hasta A", phone: "5550000001", tenantId: 1, centerId: cA.id, representativeId: 10 }).returning({ id: patients.id });
  const [rpB] = await db.insert(patients).values({ fullName: "Hasta B", phone: "5550000002", tenantId: 2, centerId: cB.id, representativeId: 20 }).returning({ id: patients.id });
  pA = rpA.id; pB = rpB.id;
  await db.insert(appointments).values([
    { patientId: pA, date: "2026-08-20", time: "10:00", type: "randevu", status: "bekliyor", tenantId: 1, centerId: cA.id, representativeId: 10 },
    { patientId: pB, date: "2026-08-20", time: "11:00", type: "randevu", status: "bekliyor", tenantId: 2, centerId: cB.id, representativeId: 20 },
  ]);
  await db.insert(interviews).values([
    { patientId: pA, note: "gorusme A", tenantId: 1, centerId: cA.id, representativeId: 10 },
    { patientId: pB, note: "gorusme B", tenantId: 2, centerId: cB.id, representativeId: 20 },
  ]);
  await db.insert(inquiries).values([
    { fullName: "Talep A", tenantId: 1, centerId: cA.id, source: "web", status: "yeni" },
    { fullName: "Talep B", tenantId: 2, centerId: cB.id, source: "web", status: "yeni" },
  ]);
});

test("getPatients: Tenant A yalnız kendi hastasını görür", async () => {
  const a = await getPatients(sessA, {});
  const ids = a.rows.map((r) => r.id);
  assert.ok(ids.includes(pA), "A kendi hastasını görmeli");
  assert.ok(!ids.includes(pB), "A, B'nin hastasını GÖRMEMELİ");
  assert.equal(a.total, 1);
});

test("getPatients: Tenant B yalnız kendi hastasını görür", async () => {
  const b = await getPatients(sessB, {});
  const ids = b.rows.map((r) => r.id);
  assert.ok(ids.includes(pB) && !ids.includes(pA));
  assert.equal(b.total, 1);
});

test("getPatientDetail by-id: Tenant A, B'nin hasta ID'siyle NULL alır (bilgi sızmaz)", async () => {
  const cross = await getPatientDetail(sessA, pB);
  assert.equal(cross, null, "cross-tenant by-id NULL olmalı");
  const own = await getPatientDetail(sessA, pA);
  assert.ok(own && own.patient.id === pA, "kendi hastası dönmeli");
});

test("getPatientDetail: Tenant B kendi hastasını görür, A'nınkini görmez", async () => {
  assert.ok((await getPatientDetail(sessB, pB))?.patient.id === pB);
  assert.equal(await getPatientDetail(sessB, pA), null);
});

test("getAppointments: tenant izolasyonu", async () => {
  const a = await getAppointments(sessA, { showCancelled: true });
  const pids = a.rows.map((r) => r.patientId);
  assert.ok(pids.includes(pA) && !pids.includes(pB));
});

test("getInquiries: tenant izolasyonu (admin — segment filtresini atlar, tenant-scoped)", async () => {
  // admin platform DEĞİL (yalnız superadmin platform) → tenant-scoped kalır,
  // ama segment filtresini atlayıp tenant'ın tüm taleplerini görür.
  const adminA: S = { id: 30, name: "AdmA", email: "adma", role: "admin", tenantId: 1, centerId: null, doctorId: null };
  const adminB: S = { id: 40, name: "AdmB", email: "admb", role: "admin", tenantId: 2, centerId: null, doctorId: null };
  const a = await getInquiries(adminA, {});
  const na = a.rows.map((r) => r.fullName);
  assert.ok(na.includes("Talep A") && !na.includes("Talep B"), "admin A yalnız tenant-A talebini görmeli");
  assert.equal(a.total, 1);
  const b = await getInquiries(adminB, {});
  const nb = b.rows.map((r) => r.fullName);
  assert.ok(nb.includes("Talep B") && !nb.includes("Talep A"));
});

test("superadmin (platform) HER İKİ tenant'ı görür — mevcut davranış korunur", async () => {
  const all = await getPatients(sessSuper, {});
  assert.equal(all.total, 2, "superadmin tüm tenant'ları görmeli");
});
