/**
 * AI worker MAKİNE kimlik doğrulaması — ayrı token (ASTERA_TOKEN DEĞİL).
 * Sabit-zamanlı karşılaştırma; farklı uzunluk güvenli reddedilir. Secret log'lanmaz.
 */
import { timingSafeEqual } from "node:crypto";
import { CRON_TOKEN_ENV } from "./config";

export function isValidCronToken(provided: string | null | undefined): boolean {
  const expected = process.env[CRON_TOKEN_ENV];
  if (!expected || !provided) return false; // token yoksa worker kapalı
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false; // uzunluk farkı → güvenli reddet
  try {
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}
