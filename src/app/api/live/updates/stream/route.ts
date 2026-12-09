import { getSession } from "@/lib/auth";
import { subscribeUpdates, unsubscribeUpdates, type UpdateItem } from "@/lib/live/hub";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEARTBEAT_MS = 20000;

/**
 * Canlı bildirim akışı (SSE) — randevu/işlem eklendiğinde anlık push.
 * Paylaşımlı sunucu-taraflı yoklama hub.ts'te; bu route yalnızca bağlanma/
 * dağıtım (subscribe/unsubscribe) ve heartbeat ile ilgilenir.
 */
export async function GET() {
  const session = await getSession();
  if (!session) {
    return new Response("unauthorized", { status: 401 });
  }

  const encoder = new TextEncoder();
  let heartbeat: ReturnType<typeof setInterval> | null = null;
  let client: Parameters<typeof subscribeUpdates>[0] | null = null;

  const stream = new ReadableStream({
    start(controller) {
      const send = (payload: { maxId: number; todayCount: number; items: UpdateItem[] }) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        } catch {
          /* baglanti kapanmis olabilir — cancel() zaten temizleyecek */
        }
      };
      client = {
        isAdmin: session.role === "admin" || session.role === "superadmin",
        centerId: session.centerId,
        send,
      };
      subscribeUpdates(client);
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
      if (client) unsubscribeUpdates(client);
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
