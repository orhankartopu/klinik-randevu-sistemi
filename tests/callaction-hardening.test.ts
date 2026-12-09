import assert from "node:assert/strict";
import test from "node:test";
import { isValidCronToken } from "../src/lib/ai/call-action/cron-auth";
import { isSampled } from "../src/lib/ai/call-action/sampling";

const ENV = "AI_CALL_ACTION_CRON_TOKEN";

// ── CRON TOKEN (makine auth, timing-safe) ────────────────────────────────────
test("doğru token kabul", () => {
  process.env[ENV] = "secret-token-123";
  assert.equal(isValidCronToken("secret-token-123"), true);
});
test("yanlış token reddedilir", () => {
  process.env[ENV] = "secret-token-123";
  assert.equal(isValidCronToken("yanlis"), false);
});
test("token yoksa (env boş) reddedilir", () => {
  delete process.env[ENV];
  assert.equal(isValidCronToken("herhangi"), false);
});
test("sağlanan token boşsa reddedilir", () => {
  process.env[ENV] = "secret-token-123";
  assert.equal(isValidCronToken(null), false);
  assert.equal(isValidCronToken(""), false);
});
test("farklı uzunluk güvenli reddedilir", () => {
  process.env[ENV] = "secret-token-123";
  assert.equal(isValidCronToken("secret-token-1234567"), false);
  assert.equal(isValidCronToken("kisa"), false);
});

// ── DETERMİNİSTİK ÖRNEKLEME ──────────────────────────────────────────────────
test("aynı çağrı için örnekleme SABİT", () => {
  for (const id of [1, 42, 999, 100000]) {
    const a = isSampled(id, 20), b = isSampled(id, 20), c = isSampled(id, 20);
    assert.equal(a, b); assert.equal(b, c);
  }
});
test("percent 0 → hiç seçilmez", () => {
  for (const id of [1, 2, 3, 500, 12345]) assert.equal(isSampled(id, 0), false);
});
test("percent 100 → hepsi seçilir", () => {
  for (const id of [1, 2, 3, 500, 12345]) assert.equal(isSampled(id, 100), true);
});
test("örneklem yaklaşık orantılı (istatistiksel)", () => {
  let n = 0; const N = 5000;
  for (let id = 1; id <= N; id++) if (isSampled(id, 20)) n++;
  const pct = (n / N) * 100;
  assert.ok(pct > 15 && pct < 25, `beklenen ~20, bulunan ${pct.toFixed(1)}`);
});
test("sampling versiyonu değişince dağılım değişir", () => {
  const v1 = []; const v2 = [];
  for (let id = 1; id <= 200; id++) { if (isSampled(id, 50, "sample@1")) v1.push(id); if (isSampled(id, 50, "sample@2")) v2.push(id); }
  assert.notDeepEqual(v1, v2); // farklı versiyon → farklı seçim
});
