import { NextResponse } from "next/server";
import { CRON_HEADER, CRON_TOKEN_ENV } from "@/lib/ai/call-action/config";
import { isValidCronToken } from "@/lib/ai/call-action/cron-auth";
import { getAiCallActionMode } from "@/lib/ai/call-action/mode";
import { runShadowGeneration } from "@/lib/ai/call-action/worker";
import { anthropicToolCall } from "@/lib/ai/call-action/anthropic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * AI Faz 1 SHADOW üretim worker'ı — MAKİNE erişimi (kullanıcı oturumu DEĞİL).
 * Auth: AYRI token AI_CALL_ACTION_CRON_TOKEN (ASTERA_TOKEN DEĞİL, fallback YOK).
 * Yalnız POST. Süperadmin session tek başına çalıştıramaz. Mode off → güvenli no-op.
 * Yanıt yalnız aggregate sayaç; hasta verisi İÇERMEZ. Secret log/response'a yazılmaz.
 *   POST /api/ai/call-action/generate   Header: x-clinic-token: <AI_CALL_ACTION_CRON_TOKEN>
 */
export async function POST(req: Request) {
  if (!process.env[CRON_TOKEN_ENV]) {
    // Token yapılandırılmadı → worker güvenli kapalı (legacy Astera etkilenmez)
    return NextResponse.json({ ok: false, error: "worker_disabled" }, { status: 503 });
  }
  if (!isValidCronToken(req.headers.get(CRON_HEADER))) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  const mode = await getAiCallActionMode();
  try {
    const r = await runShadowGeneration({ now: new Date(), provider: anthropicToolCall, mode });
    return NextResponse.json({
      ok: true, mode: r.mode, claimed: r.claimed, completed: r.completed,
      invalid: r.invalid, failed: r.failed, retryExhausted: r.retryExhausted,
      skipped: r.skipped, capReached: r.capReached,
    });
  } catch {
    return NextResponse.json({ ok: false, error: "generation_error" }, { status: 500 });
  }
}
