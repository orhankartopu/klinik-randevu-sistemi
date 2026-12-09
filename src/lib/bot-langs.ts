/**
 * Sohbet asistanı dilleri — paneldeki ortak liste (istemci + sunucu güvenli:
 * db/server importu YOK, bu yüzden client bileşenlerden de import edilebilir).
 * Yeni bir dilde bot açılırsa tek yer burasıdır.
 */
export const BOT_LANGS: { key: string; label: string; short: string }[] = [
  { key: "tr", label: "Türkçe", short: "TR" },
  { key: "en", label: "İngilizce", short: "EN" },
  { key: "ar", label: "Arapça", short: "AR" },
  { key: "ru", label: "Rusça", short: "RU" },
  { key: "bg", label: "Bulgarca", short: "BG" },
  { key: "ro", label: "Romence", short: "RO" },
  { key: "el", label: "Yunanca", short: "EL" },
  { key: "sr", label: "Sırpça", short: "SR" },
  { key: "sr-cyrl", label: "Sırpça (Kiril)", short: "SR-K" },
  { key: "al", label: "Arnavutça", short: "AL" },
  { key: "az", label: "Azerice", short: "AZ" },
  { key: "fa", label: "Farsça", short: "FA" },
  { key: "fr", label: "Fransızca", short: "FR" },
  { key: "es", label: "İspanyolca", short: "ES" },
  { key: "it", label: "İtalyanca", short: "IT" },
];

export const BOT_LANG_KEYS: string[] = BOT_LANGS.map((l) => l.key);
export const BOT_LANG_LABEL: Record<string, string> = Object.fromEntries(
  BOT_LANGS.map((l) => [l.key, l.label]),
);
export const BOT_LANG_SHORT: Record<string, string> = Object.fromEntries(
  BOT_LANGS.map((l) => [l.key, l.short]),
);

/** Geçerli bir dil kodu mu (bilinmeyen/çöp değerleri eler). */
export function isBotLang(x: unknown): x is string {
  return typeof x === "string" && BOT_LANG_KEYS.includes(x);
}
