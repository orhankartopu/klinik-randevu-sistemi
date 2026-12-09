/**
 * Anthropic tool_use çağrısı — tek sorumluluk. Test edilebilirlik için `ProviderCall`
 * arayüzü enjekte edilebilir (gerçek ağ yerine mock). Hata mesajlarında PII/hasta içeriği YOK.
 */
import { ProviderError, classifyHttpStatus } from "./errors";

export type ProviderResult = { toolInput: unknown; inputTokens: number; outputTokens: number };
export type ProviderCall = (args: {
  model: string;
  system: string;
  userMessage: string;
  tool: unknown;
  toolName: string;
  maxTokens: number;
  timeoutMs: number;
}) => Promise<ProviderResult>;

/** Gerçek Anthropic çağrısı (structured tool_use, zorunlu). */
export const anthropicToolCall: ProviderCall = async (args) => {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new ProviderError("permanent", "NO_API_KEY");

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), args.timeoutMs);
  let res: Response;
  try {
    res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "anthropic-version": "2023-06-01", "x-api-key": key },
      body: JSON.stringify({
        model: args.model,
        max_tokens: args.maxTokens,
        thinking: { type: "disabled" },
        system: args.system,
        tools: [args.tool],
        tool_choice: { type: "tool", name: args.toolName },
        messages: [{ role: "user", content: args.userMessage }],
      }),
      signal: ctrl.signal,
    });
  } catch {
    // abort/network → geçici (yeniden denenebilir). Body/PII loglanmaz.
    throw new ProviderError("transient", "TIMEOUT_OR_NETWORK");
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    // Durum KODUNU al; response BODY'sini alma (prompt echo/PII riski).
    throw new ProviderError(classifyHttpStatus(res.status), `HTTP_${res.status}`);
  }
  const j = (await res.json()) as {
    content?: Array<{ type: string; input?: unknown }>;
    usage?: { input_tokens?: number; output_tokens?: number };
  };
  const tu = (j.content ?? []).find((b) => b.type === "tool_use");
  if (!tu || tu.input == null) throw new ProviderError("permanent", "NO_TOOL_USE");
  return {
    toolInput: tu.input,
    inputTokens: j.usage?.input_tokens ?? 0,
    outputTokens: j.usage?.output_tokens ?? 0,
  };
};
