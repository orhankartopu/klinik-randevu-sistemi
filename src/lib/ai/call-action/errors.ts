/** Hata sınıflandırma: geçici (retry) vs kalıcı (retry yok). Mesajlarda PII YOK. */
export type ErrorKind = "transient" | "permanent";

export class ProviderError extends Error {
  constructor(public kind: ErrorKind, public code: string, msg?: string) {
    super(msg ?? code); // msg yalnız teknik kod/durum; hasta içeriği KONMAZ
  }
}

/** HTTP durumundan geçici/kalıcı sınıflandırma. */
export function classifyHttpStatus(status: number): ErrorKind {
  if (status === 429 || status >= 500) return "transient";
  return "permanent"; // 400/401/403/422 vs → kalıcı
}
