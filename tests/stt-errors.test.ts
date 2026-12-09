import assert from "node:assert/strict";
import { test } from "node:test";
import {
  SttError, classifyOpenAiSttError, classifyFetchError, classifyAudioFileError, STT_ERROR_KIND,
} from "../src/lib/ai/stt-errors";

test("401/403 → STT_AUTH_ERROR (kalıcı)", () => {
  assert.equal(classifyOpenAiSttError(401, "").code, "STT_AUTH_ERROR");
  assert.equal(classifyOpenAiSttError(403, "").code, "STT_AUTH_ERROR");
  assert.equal(STT_ERROR_KIND.STT_AUTH_ERROR, "permanent");
});

test("429 + insufficient_quota → STT_INSUFFICIENT_QUOTA (kalıcı — sonsuz retry YOK)", () => {
  const body = JSON.stringify({ error: { type: "insufficient_quota", message: "You have no credits remaining." } });
  const e = classifyOpenAiSttError(429, body);
  assert.equal(e.code, "STT_INSUFFICIENT_QUOTA");
  assert.equal(e.kind, "permanent");
});

test("429 kota olmadan → STT_RATE_LIMIT (geçici — retriable)", () => {
  const body = JSON.stringify({ error: { type: "rate_limit_exceeded" } });
  const e = classifyOpenAiSttError(429, body);
  assert.equal(e.code, "STT_RATE_LIMIT");
  assert.equal(e.kind, "transient");
});

test("insufficient_quota ile rate_limit AYRIŞIYOR (aynı HTTP 429, farklı kod)", () => {
  const quota = classifyOpenAiSttError(429, JSON.stringify({ error: { type: "insufficient_quota" } }));
  const rate = classifyOpenAiSttError(429, JSON.stringify({ error: { type: "rate_limit_exceeded" } }));
  assert.notEqual(quota.code, rate.code);
});

test("5xx → STT_PROVIDER_5XX (geçici)", () => {
  assert.equal(classifyOpenAiSttError(500, "").code, "STT_PROVIDER_5XX");
  assert.equal(classifyOpenAiSttError(503, "").code, "STT_PROVIDER_5XX");
  assert.equal(STT_ERROR_KIND.STT_PROVIDER_5XX, "transient");
});

test("400 invalid/format → STT_AUDIO_INVALID", () => {
  const body = JSON.stringify({ error: { type: "invalid_request_error", message: "invalid file format" } });
  assert.equal(classifyOpenAiSttError(400, body).code, "STT_AUDIO_INVALID");
});

test("bilinmeyen durum kodu → STT_UNKNOWN_ERROR (geçici, güvenli varsayılan)", () => {
  const e = classifyOpenAiSttError(418, "");
  assert.equal(e.code, "STT_UNKNOWN_ERROR");
  assert.equal(e.kind, "transient");
});

test("bozuk/parse-edilemeyen gövde çökmez, güvenli sınıflandırır", () => {
  assert.doesNotThrow(() => classifyOpenAiSttError(429, "not json {{{"));
  assert.equal(classifyOpenAiSttError(429, "not json {{{").code, "STT_RATE_LIMIT");
});

test("AbortError → STT_PROVIDER_TIMEOUT (geçici)", () => {
  const err = new Error("aborted");
  err.name = "AbortError";
  assert.equal(classifyFetchError(err).code, "STT_PROVIDER_TIMEOUT");
});

test("genel ağ hatası → STT_NETWORK_ERROR (geçici)", () => {
  assert.equal(classifyFetchError(new Error("fetch failed: ECONNREFUSED")).code, "STT_NETWORK_ERROR");
});

test("zaten SttError ise aynen döner (çift sarmalama yok)", () => {
  const original = new SttError("STT_AUTH_ERROR", "x");
  assert.equal(classifyFetchError(original), original);
});

test("ENOENT → STT_AUDIO_NOT_FOUND (kalıcı)", () => {
  const e = classifyAudioFileError(Object.assign(new Error("no such file"), { code: "ENOENT" }));
  assert.equal(e.code, "STT_AUDIO_NOT_FOUND");
  assert.equal(e.kind, "permanent");
});

test("diğer dosya sistemi hatası → STT_AUDIO_INVALID", () => {
  const e = classifyAudioFileError(Object.assign(new Error("eperm"), { code: "EACCES" }));
  assert.equal(e.code, "STT_AUDIO_INVALID");
});

test("SttError mesajı yalnız güvenli kodu taşır (ham provider metni yok)", () => {
  const e = new SttError("STT_INSUFFICIENT_QUOTA", "HTTP_429_INSUFFICIENT_QUOTA");
  assert.doesNotMatch(e.message, /credit|billing|kart|hasta/i);
});
