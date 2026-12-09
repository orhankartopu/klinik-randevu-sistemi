/**
 * STT (ses→metin, OpenAI) hata sınıflandırması. Legacy transkripsiyon hattı
 * (`call-insight.ts` → `/api/astera/transcribe`) için ortak, güvenli kod seti.
 * İlke `call-action/errors.ts` ile aynı: yalnız DURUM KODU saklanır/loglanır,
 * provider'ın ham hata metni (body) ASLA DB'ye veya console'a yazılmaz —
 * hasta/finans/PII sızıntısı ve prompt-echo riski taşır.
 */

export type SttErrorKind = "transient" | "permanent";

export const STT_ERROR_CODES = [
  "STT_AUTH_ERROR",
  "STT_INSUFFICIENT_QUOTA",
  "STT_RATE_LIMIT",
  "STT_PROVIDER_TIMEOUT",
  "STT_PROVIDER_5XX",
  "STT_AUDIO_NOT_FOUND",
  "STT_AUDIO_INVALID",
  "STT_EMPTY_RESULT",
  "STT_NETWORK_ERROR",
  "STT_UNKNOWN_ERROR",
] as const;
export type SttErrorCode = (typeof STT_ERROR_CODES)[number];

/** Geçici (retry edilebilir) vs kalıcı (retry FAYDASIZ — insan/ops müdahalesi gerekir). */
export const STT_ERROR_KIND: Record<SttErrorCode, SttErrorKind> = {
  STT_AUTH_ERROR: "permanent",
  // Kredi/kota bitmesi asla kendi kendine düzelmez — sonsuz retry oluşturmamak
  // için KALICI sayılır (bkz. görev kuralı: "kredi yetersizliği sonsuz retry
  // oluşturmamalı"). Legacy claim sorgusu zaten 'failed' satırları hiç yeniden
  // denemiyor (yalnız ai_status IS NULL claim edilir) — bu davranışla tutarlı.
  STT_INSUFFICIENT_QUOTA: "permanent",
  STT_RATE_LIMIT: "transient",
  STT_PROVIDER_TIMEOUT: "transient",
  STT_PROVIDER_5XX: "transient",
  STT_AUDIO_NOT_FOUND: "permanent",
  STT_AUDIO_INVALID: "permanent",
  STT_EMPTY_RESULT: "permanent",
  STT_NETWORK_ERROR: "transient",
  STT_UNKNOWN_ERROR: "transient",
};

export class SttError extends Error {
  code: SttErrorCode;
  kind: SttErrorKind;
  constructor(code: SttErrorCode, msg?: string) {
    // msg yalnız teknik/güvenli olmalı (çağıran taraf ham body GEÇMEMELİ).
    super(msg ?? code);
    this.code = code;
    this.kind = STT_ERROR_KIND[code];
    this.name = "SttError";
  }
}

/**
 * OpenAI hata gövdesinden (varsa) yalnız `error.type`/`error.code` alanını okur —
 * `error.message` OKUNMAZ/DÖNDÜRÜLMEZ (faturalandırma/hesap detayı taşıyabilir).
 */
function safeOpenAiErrorHint(bodyText: string): { type?: string; code?: string } {
  try {
    const j = JSON.parse(bodyText) as { error?: { type?: unknown; code?: unknown } };
    const type = typeof j.error?.type === "string" ? j.error.type : undefined;
    const code = typeof j.error?.code === "string" ? j.error.code : undefined;
    return { type, code };
  } catch {
    return {};
  }
}

/**
 * HTTP durumu + (varsa) OpenAI hata gövdesinden güvenli bir `SttError` üretir.
 * `bodyText` yalnız YEREL sınıflandırma için kullanılır — asla dışarı taşınmaz.
 */
export function classifyOpenAiSttError(status: number, bodyText: string): SttError {
  const hint = safeOpenAiErrorHint(bodyText);
  const typeOrCode = `${hint.type ?? ""} ${hint.code ?? ""}`.toLowerCase();

  if (status === 401 || status === 403) return new SttError("STT_AUTH_ERROR", `HTTP_${status}`);

  if (status === 429) {
    if (typeOrCode.includes("insufficient_quota") || typeOrCode.includes("billing")) {
      return new SttError("STT_INSUFFICIENT_QUOTA", "HTTP_429_INSUFFICIENT_QUOTA");
    }
    return new SttError("STT_RATE_LIMIT", "HTTP_429_RATE_LIMIT");
  }

  if (status === 400 && (typeOrCode.includes("invalid") || typeOrCode.includes("format") || typeOrCode.includes("decod"))) {
    return new SttError("STT_AUDIO_INVALID", `HTTP_${status}`);
  }

  if (status >= 500) return new SttError("STT_PROVIDER_5XX", `HTTP_${status}`);

  return new SttError("STT_UNKNOWN_ERROR", `HTTP_${status}`);
}

/** fetch/AbortController seviyesinde yakalanan hatalar (body YOK) için sınıflandırma. */
export function classifyFetchError(e: unknown): SttError {
  if (e instanceof SttError) return e;
  const name = e instanceof Error ? e.name : "";
  const msg = e instanceof Error ? e.message : String(e);
  if (name === "AbortError" || /timeout/i.test(msg)) return new SttError("STT_PROVIDER_TIMEOUT", "TIMEOUT");
  return new SttError("STT_NETWORK_ERROR", "NETWORK");
}

/** Diskten ses dosyası okurken oluşan hatalar için sınıflandırma (readFile). */
export function classifyAudioFileError(e: unknown): SttError {
  const code = (e as { code?: string } | null)?.code;
  if (code === "ENOENT") return new SttError("STT_AUDIO_NOT_FOUND", "ENOENT");
  return new SttError("STT_AUDIO_INVALID", code ?? "FS_ERROR");
}
