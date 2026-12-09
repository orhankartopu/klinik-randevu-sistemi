import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** 2026-07-26 -> 26.07.2026 */
export function formatDate(value: string | Date | null | undefined): string {
  if (!value) return "-";
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) {
    // plain date string like "2026-07-26"
    if (typeof value === "string" && value.includes("-")) {
      const [y, m, day] = value.split("T")[0].split("-");
      return `${day}.${m}.${y}`;
    }
    return "-";
  }
  return d.toLocaleDateString("tr-TR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function formatDateTime(value: string | Date | null | undefined): string {
  if (!value) return "-";
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleString("tr-TR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  });
}

/** Doktor adını görüntü için sadeleştirir: baştaki "OP." unvanını atar. (DB değişmez) */
export function cleanDoctorName(name: string | null | undefined): string {
  if (!name) return name ?? "";
  return name.replace(/^\s*OP\.\s*/i, "").trim();
}

/** Tanı adını görüntü için sadeleştirir: "Ameliyatsız" ve parantez içi tüm ifadeler kaldırılır. (DB değişmez) */
export function cleanTreatmentName(name: string | null | undefined): string {
  if (!name) return name ?? "";
  return name
    .replace(/Ameliyatsız/gi, "")
    .replace(/\s*\([^)]*\)/g, "") // parantez içindeki tüm ifadeler
    .replace(/\s*tedavisi\b/gi, "") // "Tedavisi" kelimesi — sadece tanı adı kalsın
    .replace(/\s{2,}/g, " ")
    .trim();
}

/** İlk 2 harften baş harfleri (avatar için) */
export function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}
