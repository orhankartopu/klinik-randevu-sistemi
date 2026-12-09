/**
 * Sentetik smoke testi — gerçek Anthropic tool_use entegrasyonunu DOĞRULAR.
 * DB'ye YAZMAZ, gerçek hasta verisi KULLANMAZ, ham response LOGLAMAZ.
 * Çalıştırma:  ANTHROPIC_API_KEY=... pnpm exec tsx scripts/ai-call-action-smoke.ts
 * API key yoksa güvenli biçimde çıkar.
 */
import { generateCallActionSuggestion } from "../src/lib/ai/call-action/generate";
import { anthropicToolCall } from "../src/lib/ai/call-action/anthropic";

// SENTETİK (kurgu) — gerçek hasta/telefon/sağlık verisi YOK
const SYNTHETIC_TRANSCRIPT = [
  "Temsilci: Merhaba, Avrupa Cerrahi. Size nasıl yardımcı olabilirim?",
  "Arayan: Merhaba, hemoroid tedavisi için bilgi almak istiyorum.",
  "Temsilci: Tabii, ameliyatsız yöntemlerimiz var, muayeneyle netleşir.",
  "Arayan: Fiyat ne kadar acaba? Biraz yüksek gelirse düşünmem gerek.",
  "Temsilci: Muayene sonrası net fiyat veriyoruz, uygun ödeme seçenekleri de var.",
  "Arayan: Anladım, bir düşüneyim, birkaç gün sonra tekrar arayın lütfen.",
].join("\n");

async function main() {
  if (!process.env.ANTHROPIC_API_KEY) {
    console.log("ANTHROPIC_API_KEY yok — gerçek çağrı atlandı (script sağlam).");
    process.exit(0);
  }
  const r = await generateCallActionSuggestion({
    callLogId: 0,
    transcript: SYNTHETIC_TRANSCRIPT,
    direction: "inbound",
    treatments: ["Hemoroid", "Anal Fistül", "Anal Fissür"],
    treatmentByName: new Map([["hemoroid", 1]]),
    now: new Date(),
    provider: anthropicToolCall,
  });

  // Yalnız GÜVENLİ teknik sonuç (ham model çıktısı / özet / evidence loglanmaz)
  if (r.outcome === "completed") {
    console.log(JSON.stringify({
      schemaValid: true,
      policyResult: r.normalized.gate,
      actionType: r.normalized.actionType,
      model: r.model.name,
      promptVersion: r.fingerprint.promptVersion,
      schemaVersion: r.fingerprint.schemaVersion,
      latencyMs: r.latencyMs,
      inputTokens: r.usage.inputTokens,
      outputTokens: r.usage.outputTokens,
      estimatedCostUsd: r.usage.estimatedCostUsd,
    }, null, 2));
  } else {
    console.log(JSON.stringify({ outcome: r.outcome, schemaValid: r.outcome !== "invalid_output" }, null, 2));
  }
}

main().catch((e) => {
  // Hata mesajı yalnız teknik; hasta içeriği taşımaz
  console.error("smoke hatası:", String((e as Error).message ?? "unknown").slice(0, 100));
  process.exit(1);
});
