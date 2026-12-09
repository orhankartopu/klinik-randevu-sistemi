import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { SttError, classifyOpenAiSttError, classifyFetchError, classifyAudioFileError } from "@/lib/ai/stt-errors";

/**
 * Çağrı kaydı → metin (OpenAI gpt-4o-transcribe) → özet + yapılandırılmış
 * çıkarım (Claude Sonnet 5). Sunucu tarafı; API anahtarları .env'den okunur.
 */

const DIR = process.env.RECORDINGS_DIR || "/app/recordings";

export type CallInsightStatus = "acik" | "olumlu" | "olumsuz" | "dusunuyor" | "kapandi";

export type CallInsight = {
  summary: string;
  treatment: string | null;
  status: CallInsightStatus;
  callbackDate: string | null; // YYYY-MM-DD | null
};

const VALID_STATUS: CallInsightStatus[] = ["acik", "olumlu", "olumsuz", "dusunuyor", "kapandi"];

/** recordingUrl (/api/recording/<fn>) → diskteki dosya adı */
export function fileNameFromUrl(recordingUrl: string): string | null {
  if (!recordingUrl) return null;
  const m = recordingUrl.match(/^\/api\/recording\/(.+)$/);
  // Önek yoksa (ham dosya adı, ör. "out-...-1010-....wav") olduğu gibi kullan.
  const raw = m ? m[1] : recordingUrl;
  if (!/\.wav$/i.test(raw)) return null; // sadece ses dosyaları
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/**
 * WAV'ı OpenAI ile Türkçe metne çevir. hint: tedavi terimlerini biasla.
 * Hata durumunda GÜVENLİ sınıflandırılmış `SttError` fırlatır (bkz. lib/ai/stt-errors.ts) —
 * provider'ın ham hata gövdesi (faturalandırma/hesap detayı içerebilir) çağırana SIZMAZ.
 */
/**
 * Kayıt dosyasını çöz: düz klasör + tenant alt klasörü + uzantı büyük/küçük harf.
 * (2026-08-31'den beri kayıtlar /app/recordings/tenant_<id>/ altına iniyor.)
 */
async function readRecording(fileName: string, tenantId?: number): Promise<Buffer> {
  const names = [fileName];
  if (/\.wav$/.test(fileName)) names.push(fileName.slice(0, -4) + ".WAV");
  else if (/\.WAV$/.test(fileName)) names.push(fileName.slice(0, -4) + ".wav");
  const dirs = [DIR];
  if (tenantId) dirs.unshift(join(DIR, `tenant_${tenantId}`));
  let lastErr: unknown = new Error("not found");
  for (const d of dirs) {
    for (const n of names) {
      try {
        const b = await readFile(join(d, n));
        if (b.length > 0) return b;
      } catch (e) {
        lastErr = e;
      }
    }
  }
  throw classifyAudioFileError(lastErr);
}

export async function transcribeAudio(fileName: string, tenantId?: number, hint = ""): Promise<string> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new SttError("STT_AUTH_ERROR", "NO_API_KEY");

  const buf = await readRecording(fileName, tenantId);
  if (buf.length === 0) throw new SttError("STT_AUDIO_INVALID", "EMPTY_FILE");

  const fd = new FormData();
  fd.append("file", new Blob([new Uint8Array(buf)], { type: "audio/wav" }), fileName);
  fd.append("model", "gpt-4o-transcribe");
  fd.append("language", "tr");
  if (hint) fd.append("prompt", hint);

  let res: Response;
  try {
    res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}` },
      body: fd,
    });
  } catch (e) {
    throw classifyFetchError(e);
  }
  if (!res.ok) {
    // Yalnız sınıflandırma İÇİN gövdeyi oku — ASLA dışarı taşıma/loglama.
    const bodyText = await res.text().catch(() => "");
    throw classifyOpenAiSttError(res.status, bodyText);
  }
  const j = (await res.json()) as { text?: string };
  // Bos/kisa sonuc burada hata SAYILMAZ (sessiz/kisa cagri gecerli bir durum) —
  // cagiran taraf (route.ts) bunu mevcut "skipped" mantigiyla ele alir; yalnizca
  // GERCEK saglayici/agi/dosya hatalari SttError olarak firlatilir.
  return String(j.text ?? "").trim();
}

/** Transkriptten özet + yapılandırılmış bilgi (Claude Sonnet 5). */
export async function summarizeCall(
  transcript: string,
  ctx: { patientName: string; treatments: string[]; direction: string },
): Promise<CallInsight> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error("ANTHROPIC_API_KEY yok");

  const system =
    "Sen bir estetik/plastik cerrahi kliniğinin çağrı merkezi asistanısın. " +
    "Sana bir telefon görüşmesinin Türkçe dökümü verilecek. Kısa, net bir Türkçe özet çıkar " +
    "ve istenen JSON'u döndür. Uydurma bilgi ekleme; dökümde olmayan şeyi yazma.";

  const user =
    `Hasta: ${ctx.patientName}\n` +
    `Arama yönü: ${ctx.direction === "outbound" ? "giden (klinik aradı)" : "gelen (hasta aradı)"}\n` +
    `Klinikteki tedavi listesi: ${ctx.treatments.slice(0, 120).join(", ")}\n\n` +
    `Görüşme dökümü:\n"""${transcript.slice(0, 12000)}"""\n\n` +
    `SADECE aşağıdaki JSON'u döndür, başka hiçbir şey yazma:\n` +
    `{"summary":"2-4 cümlelik özet: hasta ne istedi, ilgilendiği tedavi, fiyat/randevu konuşuldu mu, sonuç ve varsa tekrar arama planı",` +
    `"treatment":"yukarıdaki listeden en uygun tedavi adı, yoksa null",` +
    `"status":"olumlu | olumsuz | dusunuyor | acik | kapandi (görüşmenin sonucu)",` +
    `"callbackDate":"tekrar aranacaksa YYYY-MM-DD, yoksa null"}`;

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "anthropic-version": "2023-06-01",
      "x-api-key": key,
    },
    body: JSON.stringify({
      model: "claude-sonnet-5",
      max_tokens: 1024,
      thinking: { type: "disabled" },
      system,
      messages: [{ role: "user", content: user }],
    }),
  });
  if (!res.ok) throw new Error(`LLM ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const j = (await res.json()) as { content?: Array<{ type: string; text?: string }> };
  const text = (j.content ?? [])
    .filter((b) => b.type === "text")
    .map((b) => b.text ?? "")
    .join("")
    .trim();

  const raw = text.match(/\{[\s\S]*\}/);
  if (!raw) return { summary: text.slice(0, 800) || "(özet üretilemedi)", treatment: null, status: "acik", callbackDate: null };
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(raw[0]);
  } catch {
    return { summary: text.slice(0, 800), treatment: null, status: "acik", callbackDate: null };
  }
  const status = String(parsed.status ?? "acik") as CallInsightStatus;
  const cb = parsed.callbackDate;
  return {
    summary: String(parsed.summary ?? "").trim() || "(özet boş)",
    treatment: parsed.treatment ? String(parsed.treatment).trim() : null,
    status: VALID_STATUS.includes(status) ? status : "acik",
    callbackDate: typeof cb === "string" && /^\d{4}-\d{2}-\d{2}$/.test(cb) ? cb : null,
  };
}
