/**
 * Deterministik shadow örnekleme. Aynı çağrı her worker çalışmasında AYNI kararı alır
 * (bazen seçilip bazen seçilmeme YOK). Yalnız güvenli teknik identifier kullanılır —
 * hasta adı/telefon/transkript/sağlık verisi ASLA.
 */
import { createHash } from "node:crypto";
import { SAMPLING_VERSION } from "./config";

/** stableHash(callLogId + samplingVersion) % 100 < percent */
export function isSampled(callLogId: number, percent: number, version: string = SAMPLING_VERSION): boolean {
  if (percent <= 0) return false;
  if (percent >= 100) return true;
  const h = createHash("sha256").update(`${callLogId}:${version}`, "utf8").digest();
  const bucket = h.readUInt32BE(0) % 100; // 0..99
  return bucket < percent;
}
