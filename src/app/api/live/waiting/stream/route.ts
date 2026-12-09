import { getSession } from "@/lib/auth";
import { subscribeWaiting, unsubscribeWaiting, type WaitingItem } from "@/lib/live/hub";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEARTBEAT_MS = 20000;

/**
 * Online görüşme bekleme odası akışı (SSE) — hasta linke girip "Katıl" deyince
 * doktorun paneline anlık "hasta bekliyor" bildirimi düşer. Paylaşımlı yoklama
 * hub.ts'tedir; bu route yalnız bağlan/dağıt + heartbeat yapar.
 */
export async function GET() {
  const session = await getSession();
  if (!session) return new Response("unauthorized", { status: 401 });

  const encoder = new TextEncoder();
  let heartbeat: ReturnType<typeof setInterval> | null = null;
  let client: Parameters<typeof subscribeWaiting>[0] | null = null;

  const stream = new ReadableStream({
    start(controller) {
      const send = (payload: { count: number; items: WaitingItem[] }) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        } catch {
          /* baglanti kapanmis olabilir */
        }
      };
      client = {
        isAdmin: session.role === "admin" || session.role === "superadmin",
        centerId: session.centerId,
        doctorId: session.doctorId,
        role: session.role,
        send,
      };
      subscribeWaiting(client);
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
      if (client) unsubscribeWaiting(client);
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
