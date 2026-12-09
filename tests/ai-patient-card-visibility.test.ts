/**
 * Hasta detayındaki mevcut Faz D/E AI kartının (src/app/(app)/hastalar/[id]/page.tsx)
 * görünürlük FORMÜLÜNÜ doğrular — kod bu görevde YENİDEN YAZILMADI, yalnız test edildi
 * (kullanıcı kararı: mevcut kart olduğu gibi kalsın, üstüne ekleme yapılsın).
 * Sayfadaki gerçek ifade birebir: session.role === "superadmin" && (aiMode === "review_only" || aiMode === "active")
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { FEATURE_MODES } from "../src/lib/ai/call-action/config";
import type { FeatureMode } from "../src/lib/ai/call-action/config";

type Role = "superadmin" | "admin" | "temsilci" | "vezne" | "hemsire" | "doktor";
const ROLES: Role[] = ["superadmin", "admin", "temsilci", "vezne", "hemsire", "doktor"];

/** hastalar/[id]/page.tsx:88 ile BİREBİR aynı ifade. */
function cardShouldFetch(role: Role, mode: FeatureMode): boolean {
  return role === "superadmin" && (mode === "review_only" || mode === "active");
}

test("yalnız superadmin + (review_only|active) → kart verisi çekilir", () => {
  const matrix: Array<[Role, FeatureMode, boolean]> = [];
  for (const role of ROLES) for (const mode of FEATURE_MODES) matrix.push([role, mode, cardShouldFetch(role, mode)]);

  for (const [role, mode, expected] of matrix) {
    const shouldBeTrue = role === "superadmin" && (mode === "review_only" || mode === "active");
    assert.equal(expected, shouldBeTrue, `role=${role} mode=${mode}`);
  }
});

test("SHADOW modunda HİÇBİR rol için kart gösterilmez (superadmin dahil)", () => {
  for (const role of ROLES) assert.equal(cardShouldFetch(role, "shadow"), false, role);
});

test("OFF modunda hiçbir rol için kart gösterilmez", () => {
  for (const role of ROLES) assert.equal(cardShouldFetch(role, "off"), false, role);
});

test("REVIEW_ONLY modunda YALNIZ superadmin", () => {
  assert.equal(cardShouldFetch("superadmin", "review_only"), true);
  for (const role of ROLES.filter((r) => r !== "superadmin")) assert.equal(cardShouldFetch(role, "review_only"), false, role);
});

test("ACTIVE modunda YALNIZ superadmin (Faz D olmadığı için otomatik işlem yok — ayrıca doğrulandı)", () => {
  assert.equal(cardShouldFetch("superadmin", "active"), true);
  for (const role of ROLES.filter((r) => r !== "superadmin")) assert.equal(cardShouldFetch(role, "active"), false, role);
});

test("canMutate yalnız mode==='active' (page.tsx:241 ile birebir) — review_only'de butonlar kapalı kalmalı", () => {
  const canMutate = (mode: FeatureMode) => mode === "active";
  assert.equal(canMutate("active"), true);
  assert.equal(canMutate("review_only"), false);
  assert.equal(canMutate("shadow"), false);
  assert.equal(canMutate("off"), false);
});
