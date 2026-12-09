import { test } from "node:test";
import assert from "node:assert/strict";
import { assertTenantOwned, isPlatformScope, tenantWhere } from "@/lib/tenant";
import { patients, appointments } from "@/lib/db/schema";

test("assertTenantOwned: cross-tenant DENY, same ALLOW, superadmin bypass", () => {
  const repA = { role: "temsilci" as const, tenantId: 1 };
  assert.equal(assertTenantOwned({ tenantId: 2 }, repA), false);
  assert.equal(assertTenantOwned({ tenantId: 1 }, repA), true);
  assert.equal(assertTenantOwned(null, repA), false);
  assert.equal(assertTenantOwned({ tenantId: 2 }, { role: "superadmin" as const, tenantId: 1 }), true);
});

test("isPlatformScope: yalnız superadmin", () => {
  assert.equal(isPlatformScope({ role: "superadmin" }), true);
  assert.equal(isPlatformScope({ role: "admin" }), false);
  assert.equal(isPlatformScope({ role: "vezne" }), false);
});

test("tenantWhere: superadmin=undefined (bypass), diğer roller=koşul", () => {
  assert.equal(tenantWhere(patients, { role: "superadmin", tenantId: 1 }), undefined);
  assert.notEqual(tenantWhere(appointments, { role: "temsilci", tenantId: 1 }), undefined);
});
