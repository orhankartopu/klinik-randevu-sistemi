import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { segmentRoutes } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { subscribeMessages, unsubscribeMessages, type MessageItem } from "@/lib/live/hub";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEARTBEAT_MS = 20000;

/**
 * Canlı "Gelen Talep" akışı (SSE) — yeni talep geldiğinde anlık push.
 * Paylaşımlı sunucu-taraflı yoklama hub.ts'te.
 */
export async function GET() {
  const session = await getSession();
  if (!session) {
    return new Response("unauthorized", { status: 401 });
  }

  const isAdmin = session.role === "admin" || session.role === "superadmin";
  let segments: string[] = [];
  if (!isAdmin) {
    const rows = await db
      .select({ segment: segmentRoutes.segment })
      .from(segmentRoutes)
      .where(eq(segmentRoutes.userId, session.id));
    segments = rows.map((r) => r.segment);
  }

  const encoder = new TextEncoder();
  let heartbeat: ReturnType<typeof setInterval> | null = null;
  let client: Parameters<typeof subscribeMessages>[0] | null = null;

  const stream = new ReadableStream({
    start(controller) {
      const send = (payload: { maxId: number; unreadCount: number; items: MessageItem[] }) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        } catch {
          /* baglanti kapanmis olabilir — cancel() zaten temizleyecek */
        }
      };
      client = { isAdmin, segments, send };
      subscribeMessages(client);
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
      if (client) unsubscribeMessages(client);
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
