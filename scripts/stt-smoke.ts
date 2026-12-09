/**
 * STT (ses→metin) sentetik smoke testi — GERÇEK hasta verisi KULLANMAZ.
 * Fixture: scripts/fixtures/stt-smoke-sample.wav (macOS TTS ile üretilmiş,
 * kişisel veri içermeyen kısa Türkçe cümle — "Merhaba, bu sentetik bir test
 * kaydıdır. Gerçek hasta verisi içermez.").
 *
 * DB'ye YAZMAZ, call_logs'u DEĞİŞTİRMEZ, transkriptin TAMAMINI loglamaz —
 * yalnız karakter sayısı + ilk birkaç karakter (doğrulama amaçlı) + güvenli
 * sınıflandırılmış sonuç yazdırır. API key yoksa güvenli biçimde çıkar
 * (gerçek ağ çağrısı YAPMAZ).
 *
 * Çalıştırma:
 *   OPENAI_API_KEY=... pnpm exec tsx scripts/stt-smoke.ts
 */
import { readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { SttError, classifyOpenAiSttError, classifyFetchError } from "../src/lib/ai/stt-errors";

const __dirname = dirname(fileURLToPath(import.meta.url));
const FIXTURE = join(__dirname, "fixtures", "stt-smoke-sample.wav");

type SmokeResult =
  | { providerReachable: true; transcriptionSucceeded: true; model: string; latencyMs: number; characters: number; errorCode: null }
  | { providerReachable: boolean; transcriptionSucceeded: false; errorCode: string };

async function main() {
  const key = process.env.OPENAI_API_KEY;
  if (!key) {
    console.log(JSON.stringify({ providerReachable: false, transcriptionSucceeded: false, errorCode: "NO_API_KEY" } satisfies SmokeResult, null, 2));
    process.exit(0);
  }

  const buf = await readFile(FIXTURE);
  const fd = new FormData();
  fd.append("file", new Blob([new Uint8Array(buf)], { type: "audio/wav" }), "stt-smoke-sample.wav");
  fd.append("model", "gpt-4o-transcribe");
  fd.append("language", "tr");

  const startedMs = Date.now();
  let res: Response;
  try {
    res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}` },
      body: fd,
    });
  } catch (e) {
    const err = classifyFetchError(e);
    console.log(JSON.stringify({ providerReachable: false, transcriptionSucceeded: false, errorCode: err.code } satisfies SmokeResult, null, 2));
    process.exit(1);
  }

  if (!res.ok) {
    const bodyText = await res.text().catch(() => "");
    const err = classifyOpenAiSttError(res.status, bodyText);
    // Sağlayıcıya ULAŞILDI (HTTP yanıtı geldi) ama transkripsiyon BAŞARISIZ.
    console.log(JSON.stringify({ providerReachable: true, transcriptionSucceeded: false, errorCode: err.code } satisfies SmokeResult, null, 2));
    process.exit(1);
  }

  const j = (await res.json()) as { text?: string };
  const text = String(j.text ?? "").trim();
  const latencyMs = Date.now() - startedMs;

  if (!text) {
    console.log(JSON.stringify({ providerReachable: true, transcriptionSucceeded: false, errorCode: "STT_EMPTY_RESULT" } satisfies SmokeResult, null, 2));
    process.exit(1);
  }

  // Yalnız karakter sayısı + kısa bir doğrulama alıntısı (ilk 24 karakter) yazdırılır —
  // fixture zaten sentetik/PII-siz olduğu için bu güvenlidir; gerçek çağrıda BU DESEN
  // kullanılmaz (transcribeAudio/route.ts hiçbir transkript metnini loglamaz).
  console.log(JSON.stringify({
    providerReachable: true, transcriptionSucceeded: true,
    model: "gpt-4o-transcribe", latencyMs, characters: text.length,
    errorCode: null,
  } satisfies SmokeResult, null, 2));
}

main().catch((e) => {
  const err = e instanceof SttError ? e.code : "STT_UNKNOWN_ERROR";
  console.error(JSON.stringify({ providerReachable: false, transcriptionSucceeded: false, errorCode: err }));
  process.exit(1);
});
