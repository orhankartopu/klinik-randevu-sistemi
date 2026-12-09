import assert from "node:assert/strict";
import test from "node:test";
import { SignJWT, jwtVerify } from "jose";
import { DEFAULT_TENANT_ID } from "../src/lib/db/schema";

/**
 * Phase 1 — Tenant Foundation birim testleri.
 * Amaç: SessionUser.tenantId + getSession geriye-uyum davranışını doğrulamak.
 * Not: getSession/tenant.ts "server-only" içerdiğinden (next/headers) burada
 * import edilmez; getSession'ın uyguladığı kuralın BİREBİR kopyası test edilir.
 */

const secret = new TextEncoder().encode("test-secret-only-for-unit-test");

/** src/lib/auth.ts getSession içindeki geriye-uyum kuralının aynısı. */
function resolveTenantId(u: { tenantId?: unknown }): number {
  return typeof u.tenantId === "number" ? u.tenantId : DEFAULT_TENANT_ID;
}

test("DEFAULT_TENANT_ID sabiti 1 (migration ile uyumlu)", () => {
  assert.equal(DEFAULT_TENANT_ID, 1);
});

test("SessionUser tenantId taşıyorsa aynen korunur", () => {
  assert.equal(resolveTenantId({ id: 5, tenantId: 7 } as { tenantId?: unknown }), 7);
});

test("legacy JWT (tenantId YOK) → default tenant'a düşer, tekrar giriş gerekmez", async () => {
  // Phase 1 ÖNCESİ imzalanmış gibi: user.tenantId yok
  const legacyUser = { id: 1, name: "Eski", email: "e@e", role: "admin", centerId: null, doctorId: null };
  const token = await new SignJWT({ user: legacyUser })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(secret);

  const { payload } = await jwtVerify(token, secret);
  const u = payload.user as { tenantId?: unknown };
  assert.equal(u.tenantId, undefined); // eski token'da alan yok
  assert.equal(resolveTenantId(u), DEFAULT_TENANT_ID); // ama getSession default'a düşürür
});

test("yeni JWT (tenantId VAR) → round-trip'te korunur", async () => {
  const newUser = { id: 2, name: "Yeni", email: "y@y", role: "temsilci", tenantId: 3, centerId: null, doctorId: null };
  const token = await new SignJWT({ user: newUser })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(secret);

  const { payload } = await jwtVerify(token, secret);
  assert.equal(resolveTenantId(payload.user as { tenantId?: unknown }), 3);
});
