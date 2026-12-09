import assert from "node:assert/strict";
import test from "node:test";
import {
  allowedStatusesFor,
  canDelete,
  canWrite,
  isAdmin,
  seesAllCenters,
  ATTENDANCE_ROLES,
} from "../src/lib/constants";
import type { Role } from "../src/lib/db/schema";

const ALL_ROLES: Role[] = ["superadmin", "admin", "temsilci", "doktor", "vezne", "hemsire"];

test("tek-merkez: tüm roller tüm merkezleri görür", () => {
  for (const r of ALL_ROLES) assert.equal(seesAllCenters(r), true);
});

test("yönetici yalnızca admin + superadmin", () => {
  assert.equal(isAdmin("admin"), true);
  assert.equal(isAdmin("superadmin"), true);
  for (const r of ["temsilci", "doktor", "vezne", "hemsire"] as Role[]) {
    assert.equal(isAdmin(r), false);
  }
});

test("salt-okunur yalnızca hemşiredir (yazamaz/silemez)", () => {
  assert.equal(canWrite("hemsire"), false);
  assert.equal(canDelete("hemsire"), false);
  for (const r of ["superadmin", "admin", "temsilci", "doktor", "vezne"] as Role[]) {
    assert.equal(canWrite(r), true);
  }
});

test("silme yetkisi: yalnızca yönetici + vezne", () => {
  for (const r of ["admin", "superadmin", "vezne"] as Role[]) assert.equal(canDelete(r), true);
  for (const r of ["temsilci", "doktor", "hemsire"] as Role[]) assert.equal(canDelete(r), false);
});

test("randevu durum yetkileri rol bazında sınırlıdır", () => {
  const hepsi = ["bekliyor", "geldi", "ulasilamadi", "gelmedi", "iptal"];
  for (const r of ["admin", "superadmin", "vezne"] as Role[]) {
    assert.deepEqual(allowedStatusesFor(r), hepsi);
  }
  assert.deepEqual(allowedStatusesFor("temsilci"), ["bekliyor", "ulasilamadi"]);
  assert.deepEqual(allowedStatusesFor("doktor"), []);
  assert.deepEqual(allowedStatusesFor("hemsire"), []);
});

test("katılım (geliş/gelmedi) rolleri: vezne + yönetici", () => {
  assert.deepEqual([...ATTENDANCE_ROLES].sort(), ["admin", "superadmin", "vezne"]);
});
