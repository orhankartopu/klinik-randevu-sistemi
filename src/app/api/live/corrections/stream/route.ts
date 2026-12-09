import { getSession } from "@/lib/auth";
import { canWrite } from "@/lib/constants";
import { subscribeCorrections, unsubscribeCorrections, type CorrectionItem } from "@/lib/live/hub";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEARTBEAT_MS = 20000;

/**
 * Canlı "hemşire notu düzeltmesi" akışı (SSE) — kilitli bir nota düzeltme
 * eklendiğinde temsilci/admin ekranına anlık push. Paylaşımlı yoklama hub.ts'te.
 */
export async function GET() {
  const session = await getSession();
  if (!session || !canWrite(session.role)) {
    return new Response("unauthorized", { status: 401 });
  }

  const encoder = new TextEncoder();
  let heartbeat: ReturnType<typeof setInterval> | null = null;
  let client: Parameters<typeof subscribeCorrections>[0] | null = null;

  const stream = new ReadableStream({
    start(controller) {
      const send = (payload: { maxId: number; unreadCount: number; items: CorrectionItem[] }) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        } catch {
          /* baglanti kapanmis olabilir — cancel() zaten temizleyecek */
        }
      };
      client = { send };
      subscribeCorrections(client);
      heartbeat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(`: ping\n\n`));
        } catch {
          /* yut */
        }
      }, HEARTBEAT_MS);
    },
    cancel() {
      if (heartbeat) clearInterval(heartbeat);
      if (client) unsubscribeCorrections(client);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
