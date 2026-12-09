import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { liveCoachSessions, liveCoachCues, DEFAULT_TENANT_ID } from "@/lib/db/schema";

/**
 * Canlı Koç beyni — ÇAĞRI SIRASINDA gerçek-zamanlı yönlendirme.
 * call_qa_scores ile aynı 6 boyut: acilis/kesif/deger/itiraz/kapanis/teyit.
 * Beyin TAKILABİLİR (LIVE_COACH_BRAIN): "kural" (yedek/hızlı) | "claude" (Sonnet 5).
 */

export type CoachDimension =
  | "acilis" | "kesif" | "deger" | "itiraz" | "kapanis" | "teyit";

export interface Cue {
  dimension: CoachDimension | null;
  cueText: string;
  source: string;
}

const DIMS: CoachDimension[] = ["acilis", "kesif", "deger", "itiraz", "kapanis", "teyit"];

/* --- Kural tabanlı beyin (yedek / anahtar yokken) --- */
const RULES: { dim: CoachDimension; re: RegExp; cue: string }[] = [
  { dim: "itiraz", re: /fiyat|ne kadar|kaç para|ücret|pahal[ıi]/i,
    cue: "Telefonda NET fiyat verme → değer + konfor + ameliyatsız anlat, MUAYENEYE davet et." },
  { dim: "deger", re: /ameliyat|cerrahi|ağr[ıi]|korkuyorum|riskli/i,
    cue: "Ameliyatsız tedavi avantajını vurgula; konfor ve güven ver." },
  { dim: "itiraz", re: /uzak|şehir dışı|başka şehir|il dışı|gelemem/i,
    cue: "Uzaktan hasta → gelmeye değeceğine ikna et, uygun günü ayarla." },
  { dim: "kapanis", re: /düşüneyim|bakar[ıi]m|sonra dön|emin değil/i,
    cue: "Tereddüt → kapatma, nedenini sor, muayeneye çağır (bağlayıcı değil)." },
  { dim: "teyit", re: /randevu|ne zaman gel|müsait misiniz|hangi gün|gelebilir/i,
    cue: "Gelme sinyali → somut MUAYENE günü öner ve teyit et." },
];
function ruleBrain(text: string): Cue[] {
  const out: Cue[] = [];
  for (const r of RULES) if (r.re.test(text)) out.push({ dimension: r.dim, cueText: r.cue, source: "kural" });
  return out;
}

/* --- Claude Sonnet 5 beyni (asıl zeka) — call-qa.ts ile aynı istemci deseni --- */
const LIVE_SYSTEM =
  "Sen bir sağlık kliniği (proktoloji/genel cerrahi) çağrı merkezinde temsilciye CANLI yardım eden bir koçsun. " +
  "Çağrı DEVAM EDERKEN konuşmanın o ana kadarki dökümünü görürsün ve temsilciye O AN ne yapması/söylemesi gerektiğini " +
  "kısa, uygulanabilir ipuçları (cue) olarak verirsin.\n\n" +
  "Klinik duruşu:\n" +
  "- KONFOR satılır, ucuzluk değil. Ana fark: AMELİYATSIZ tedaviler.\n" +
  "- Amaç: hastayı MUAYENEYE getirmek. Telefonda net fiyat verme; değere bağla, somut muayene tarihine yönlendir.\n" +
  "- Fiyat/çekince itirazında ERKEN PES ETME (ödeme kolaylığı, ikinci değerlendirme). Görüşmeyi muallakta bırakma.\n\n" +
  "6 boyut (her cue'yu biriyle etiketle): acilis, kesif, deger, itiraz, kapanis, teyit.\n\n" +
  "Kurallar:\n" +
  "- SADECE o an gerçekten faydalı, aksiyon alınabilir cue ver. Gerek yoksa boş liste döndür.\n" +
  "- Cue KISA olmalı (temsilci konuşurken göz ucuyla okuyacak), tek satır, yol gösterici.\n" +
  "- En fazla 3 cue. Türkçe. 'kocluk' aracını kullan.";

async function claudeBrain(transcript: string, latest: string): Promise<Cue[]> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return ruleBrain(latest); // anahtar yoksa kurala düş
  const user = `KONUŞMA (şimdiye kadar):\n${transcript.slice(-6000)}\n\nEn son söylenen: "${latest}"`;
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "anthropic-version": "2023-06-01", "x-api-key": key },
      body: JSON.stringify({
        model: "claude-sonnet-5",
        max_tokens: 600,
        thinking: { type: "disabled" },
        system: LIVE_SYSTEM,
        tools: [{
          name: "kocluk",
          input_schema: {
            type: "object",
            properties: {
              cues: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    dimension: { type: "string", enum: DIMS },
                    cue: { type: "string", description: "temsilciye tek satır, kısa, uygulanabilir ipucu" },
                  },
                  required: ["dimension", "cue"],
                },
              },
            },
            required: ["cues"],
          },
        }],
        tool_choice: { type: "tool", name: "kocluk" },
        messages: [{ role: "user", content: user }],
      }),
    });
    if (!res.ok) return [];
    const j = (await res.json()) as {
      content?: Array<{ type: string; input?: { cues?: Array<{ dimension?: string; cue?: string }> } }>;
    };
    const input = (j.content ?? []).find((b) => b.type === "tool_use")?.input;
    const cues = input?.cues ?? [];
    return cues
      .filter((c) => c && c.cue)
      .slice(0, 3)
      .map((c) => ({
        dimension: (DIMS.find((d) => d === c.dimension) ?? null) as CoachDimension | null,
        cueText: String(c.cue).slice(0, 300),
        source: "claude",
      }));
  } catch {
    return [];
  }
}

async function runBrain(latest: string, transcript: string): Promise<Cue[]> {
  const mode = process.env.LIVE_COACH_BRAIN || "kural";
  if (mode === "claude") return claudeBrain(transcript, latest);
  return ruleBrain(latest);
}

export async function startSession(input: {
  agentName?: string | null;
  source?: string | null;
  callLogId?: number | null;
}): Promise<number> {
  const [row] = await db
    .insert(liveCoachSessions)
    .values({
      agentName: input.agentName ?? null,
      source: input.source ?? null,
      callLogId: input.callLogId ?? null,
      tenantId: DEFAULT_TENANT_ID,
    })
    .returning({ id: liveCoachSessions.id });
  return row.id;
}

export async function coachTurn(input: { sessionId: number; text: string }): Promise<Cue[]> {
  // Oturumun dökümünü al, yeni satırı ekle (bağlam için).
  const [sess] = await db
    .select({ transcript: liveCoachSessions.transcript })
    .from(liveCoachSessions)
    .where(eq(liveCoachSessions.id, input.sessionId))
    .limit(1);
  const prev = sess?.transcript ?? "";
  const transcript = (prev + (prev ? "\n" : "") + input.text).slice(-8000);
  await db.update(liveCoachSessions).set({ transcript }).where(eq(liveCoachSessions.id, input.sessionId));

  const cues = await runBrain(input.text, transcript);
  if (cues.length) {
    await db.insert(liveCoachCues).values(
      cues.map((c) => ({
        sessionId: input.sessionId,
        dimension: c.dimension ?? null,
        cueText: c.cueText,
        transcriptChunk: input.text,
        source: c.source,
        tenantId: DEFAULT_TENANT_ID,
      })),
    );
  }
  return cues;
}

export async function endSession(sessionId: number): Promise<void> {
  await db
    .update(liveCoachSessions)
    .set({ status: "ended", endedAt: new Date() })
    .where(eq(liveCoachSessions.id, sessionId));
}

/* --- Canlı ses için ek yardımcılar --- */
// Ses parçasını (WAV buffer) OpenAI ile Türkçe metne çevir (call-insight.ts ile aynı STT).
export async function transcribeBuffer(buf: Buffer, hint = ""): Promise<string> {
  const key = process.env.OPENAI_API_KEY;
  if (!key || process.env.LIVE_COACH_STT !== "openai") return "";
  const fd = new FormData();
  fd.append("file", new Blob([new Uint8Array(buf)], { type: "audio/wav" }), "chunk.wav");
  fd.append("model", "gpt-4o-transcribe");
  fd.append("language", "tr");
  if (hint) fd.append("prompt", hint);
  try {
    const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST",
      headers: { authorization: "Bearer " + key },
      body: fd,
    });
    if (!res.ok) return "";
    const j = (await res.json()) as { text?: string };
    return (j.text || "").trim();
  } catch {
    return "";
  }
}

// Konuşmayı oturum dökümüne ekle (cue üretmeden — bağlam için, ör. temsilci konuşması).
export async function appendTranscript(sessionId: number, text: string): Promise<void> {
  const [sess] = await db
    .select({ transcript: liveCoachSessions.transcript })
    .from(liveCoachSessions)
    .where(eq(liveCoachSessions.id, sessionId))
    .limit(1);
  const prev = sess?.transcript ?? "";
  const transcript = (prev + (prev ? "\n" : "") + text).slice(-8000);
  await db.update(liveCoachSessions).set({ transcript }).where(eq(liveCoachSessions.id, sessionId));
}
