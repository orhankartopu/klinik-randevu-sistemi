import "server-only";
import { SignJWT } from "jose";
import { createHash, randomBytes } from "node:crypto";

/**
 * Online görüşme (Jitsi self-host) token + oda yardımcıları.
 *
 * - Oda adı: tahmin edilemez, benzersiz. Jitsi tarafında oda yalnızca geçerli
 *   JWT ile açılır (prosody mod_token_verification), yani oda adını bilen biri
 *   token olmadan giremez.
 * - Jitsi JWT: doktor `moderator`, hasta katılımcı. HS256, JITSI_JWT_SECRET ile.
 * - Hasta katılım tokeni: Jitsi JWT'den AYRIDIR. Linkte giden kısa ömürlü
 *   rastgele dizedir; DB'de yalnız SHA-256 hash'i durur. Hasta sayfası bu tokeni
 *   doğruladıktan SONRA kendisine ait Jitsi JWT'si sunucuda üretilir.
 */

const DEV_FALLBACK = "dev-insecure-secret-change-me";

export const JITSI_DOMAIN = process.env.JITSI_DOMAIN ?? "gorusme.panel.example.com";
const JITSI_APP_ID = process.env.JITSI_APP_ID ?? "ac-randevu";
const jitsiSecret = new TextEncoder().encode(process.env.JITSI_JWT_SECRET ?? DEV_FALLBACK);

/** Kamuya açık katılım sayfasının temel adresi (hasta linki buradan türer). */
export const PUBLIC_BASE_URL = (process.env.PUBLIC_BASE_URL ?? "https://panel.example.com").replace(/\/+$/, "");

export function newRoomName(): string {
  return "ac_" + randomBytes(12).toString("hex"); // ac_ + 24 hex
}

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

/** Hasta linki için tek kullanımlık token üretir; { token (linkte), hash (DB) }. */
export function makePatientToken(): { token: string; hash: string } {
  const token = randomBytes(24).toString("base64url"); // ~32 char, URL-güvenli
  return { token, hash: sha256(token) };
}

export function patientJoinUrl(token: string): string {
  return `${PUBLIC_BASE_URL}/gorusme/${token}`;
}

/**
 * Jitsi JWT üretir. Doktor için isModerator=true.
 * recording/livestreaming Faz 1'de kapalı; ekran paylaşımı açık.
 */
export async function mintJitsiJwt(opts: {
  room: string;
  name: string;
  isModerator: boolean;
  userId?: string;
  email?: string;
  ttlSeconds?: number;
}): Promise<string> {
  // Üretimde zayıf/varsayılan sır = sahte moderator token riski. Sessizce izin verme.
  if (process.env.NODE_ENV === "production" && (process.env.JITSI_JWT_SECRET ?? DEV_FALLBACK) === DEV_FALLBACK) {
    throw new Error("JITSI_JWT_SECRET üretimde tanımlı değil — görüşme tokeni üretilemez.");
  }
  const now = Math.floor(Date.now() / 1000);
  const ttl = opts.ttlSeconds ?? 60 * 60 * 3; // 3 saat
  return new SignJWT({
    context: {
      user: {
        name: opts.name,
        id: opts.userId ?? "",
        email: opts.email ?? "",
        moderator: opts.isModerator,
      },
      features: {
        recording: false,
        livestreaming: false,
        transcription: false,
        "screen-sharing": true,
      },
    },
    room: opts.room,
    moderator: opts.isModerator,
  })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer(JITSI_APP_ID)
    .setAudience("jitsi")
    .setSubject(JITSI_DOMAIN)
    .setIssuedAt(now)
    .setNotBefore(now - 10)
    .setExpirationTime(now + ttl)
    .sign(jitsiSecret);
}
