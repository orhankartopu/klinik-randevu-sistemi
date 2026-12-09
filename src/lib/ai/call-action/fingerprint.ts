/**
 * Üretim parmak izi + idempotency. Ham transkript ASLA hash dışında tutulmaz/loglanmaz.
 * inputHash = SHA-256(redactedTranscript) → aynı girdi+config tekrar analiz edilmez.
 */
import { createHash } from "node:crypto";

export function sha256(input: string): string {
  return createHash("sha256").update(input, "utf8").digest("hex");
}

export type Fingerprint = {
  callLogId: number;
  promptVersion: string;
  schemaVersion: string;
  modelName: string;
  redactionVersion: string;
  inputHash: string; // SHA-256(redactedTranscript)
};

/** Deterministik parmak izi anahtarı — aynı girdi+config için sabit. */
export function fingerprintKey(fp: Fingerprint): string {
  return [
    fp.callLogId, fp.promptVersion, fp.schemaVersion, fp.modelName, fp.redactionVersion, fp.inputHash,
  ].join("|");
}

/** call_ai_suggestions.idempotency_key için kısa, çakışmaz anahtar (ham veri içermez). */
export function idempotencyKey(fp: Fingerprint): string {
  return sha256(fingerprintKey(fp)).slice(0, 48);
}
