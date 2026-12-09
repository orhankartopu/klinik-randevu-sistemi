import type { AppointmentType } from "@/lib/db/schema";

export type Combo = {
  id: number;
  doctorId: number | null;
  treatmentId: number | null;
  appointmentType: AppointmentType | null;
  durationMinutes: number;
  note: string | null;
};

/**
 * Seçilen doktor + tedavi + işlem tipi için en spesifik kombinasyon kuralını bulur.
 * Boş (null) alanlar joker'dir ("hepsi"). Daha çok alanı eşleşen kural daha spesifiktir;
 * eşitlikte en yeni (büyük id) kural kazanır.
 */
export function matchCombo(
  combos: Combo[],
  doctorId: number | null,
  treatmentId: number | null,
  type: AppointmentType | null,
): Combo | null {
  let best: Combo | null = null;
  let bestScore = -1;
  for (const c of combos) {
    if (c.doctorId != null && c.doctorId !== doctorId) continue;
    if (c.treatmentId != null && c.treatmentId !== treatmentId) continue;
    if (c.appointmentType != null && c.appointmentType !== type) continue;
    const score =
      (c.doctorId != null ? 4 : 0) +
      (c.treatmentId != null ? 2 : 0) +
      (c.appointmentType != null ? 1 : 0);
    if (score > bestScore || (score === bestScore && best != null && c.id > best.id)) {
      best = c;
      bestScore = score;
    }
  }
  return best;
}
