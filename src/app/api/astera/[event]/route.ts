import { NextResponse } from "next/server";
import { eq, and, desc } from "drizzle-orm";
import { db } from "@/lib/db";
import { callLogs } from "@/lib/db/schema";
import { verifyAsteraSignature, matchPatientByPhone, resolveAsteraTenant } from "@/lib/astera";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Astera çağrı merkezi webhook alıcısı. Santralin (yerel) POST ettiği olaylar:
 *   POST /api/astera/call-started     { astera_call_id, phone_number, agent_extension, agent_name, queue_name }
 *   POST /api/astera/call-ended       { astera_call_id, duration, call_result }
 *   POST /api/astera/recording-ready  { astera_call_id, recording_url }
 *
 * Güvenlik: x-clinic-token: <ASTERA_TOKEN>  +  x-webhook-signature: hex(hmac_sha256(rawBody, token))
 * Eşleşmeyen numaralar patient_id=null olarak saklanır (kaybolmaz).
 */

const EVENTS = ["call-started", "call-ended", "recording-ready", "cdr"] as const;
type Event = (typeof EVENTS)[number];

function bad(status: number, error: string) {
  return NextResponse.json({ ok: false, error }, { status });
}

/** Bir CDR kaydını call_logs değerlerine çevirir (telefon→hasta eşleştirmesiyle). */
async function buildCdrValues(rec: Record<string, unknown>, now: Date, tenantId: number) {
  const phone = String(rec.phone_number ?? "").trim() || null;
  const patientId = phone ? await matchPatientByPhone(phone, tenantId) : null;
  const duration = Number(rec.duration ?? 0) || 0;
  let result = String(rec.call_result ?? "").trim();
  if (!result) result = duration < 15 ? "ulaşılamadı" : "görüşüldü";
  const startedAt = rec.started_at ? new Date(String(rec.started_at)) : now;
  return {
    matched: !!patientId,
    values: {
      asteraCallId: (String(rec.astera_call_id ?? "").trim() || null) as string | null,
      patientId,
      tenantId,
      phone,
      direction: String(rec.direction ?? "inbound") === "outbound" ? "outbound" : "inbound",
      agentExtension: (String(rec.agent_extension ?? "").trim() || null) as string | null,
      agentName: (String(rec.agent_name ?? "").trim() || null) as string | null,
      queueName: (String(rec.queue_name ?? "").trim() || null) as string | null,
      durationSec: duration,
      callResult: result,
      recordingUrl: (String(rec.recording_url ?? "").trim() || null) as string | null,
      status: "ended",
      startedAt: isNaN(startedAt.getTime()) ? now : startedAt,
      endedAt: now,
      raw: rec,
    },
  };
}

export async function POST(
  req: Request,
  ctx: { params: Promise<{ event: string }> },
) {
  const token = process.env.ASTERA_TOKEN;
  if (!token) return bad(500, "ASTERA_TOKEN yapılandırılmamış.");

  const { event } = await ctx.params;
  if (!EVENTS.includes(event as Event)) return bad(404, "Bilinmeyen olay.");

  // Tenant çözümü + yetki: x-tenant-secret (tenant-bazlı) VEYA global x-clinic-token
  // (geriye uyumluluk → varsayılan tenant). Geçersiz → 401. Secret loglanmaz.
  const tenantId = await resolveAsteraTenant(req);
  if (!tenantId) return bad(401, "Yetkisiz.");

  // Ham gövde (imza doğrulaması ham gövde üzerinden yapılır)
  const rawBody = await req.text();
  const sig = req.headers.get("x-webhook-signature");
  // İmza gönderildiyse doğrula; gönderilmediyse token yeterli (yerel santral).
  if (sig && !verifyAsteraSignature(rawBody, sig)) return bad(401, "İmza geçersiz.");

  let body: Record<string, unknown>;
  try {
    body = rawBody ? JSON.parse(rawBody) : {};
  } catch {
    return bad(400, "Geçersiz JSON.");
  }

  const callId = String(body.astera_call_id ?? "").trim() || null;
  const now = new Date();

  // Köprü (bridge): tek çağrı (canlı) veya toplu geçmiş aktarımı (backfill)
  if (event === "cdr") {
    // Toplu: { records: [...], matchedOnly: true }
    if (Array.isArray(body.records)) {
      const recs = body.records as Record<string, unknown>[];
      const matchedOnly = body.matchedOnly === true;
      const toInsert: Awaited<ReturnType<typeof buildCdrValues>>["values"][] = [];
      let matched = 0;
      for (const r of recs) {
        const { values, matched: m } = await buildCdrValues(r, now, tenantId);
        if (m) matched++;
        if (matchedOnly && !m) continue;
        toInsert.push(values);
      }
      if (toInsert.length) await db.insert(callLogs).values(toInsert);
      // Eşleşen kayıtlardan ses dosyası olanların adları → köprü bunları yükler
      const recordings = toInsert
        .map((v) => v.recordingUrl)
        .filter((u): u is string => !!u && !u.startsWith("/"));
      return NextResponse.json({
        ok: true,
        total: recs.length,
        matched,
        inserted: toInsert.length,
        skipped: recs.length - toInsert.length,
        recordings,
      });
    }

    // Tekil (canlı): astera_call_id ile upsert
    const { values, matched } = await buildCdrValues(body, now, tenantId);
    const existing = callId
      ? await db.select({ id: callLogs.id }).from(callLogs).where(and(eq(callLogs.asteraCallId, callId), eq(callLogs.tenantId, tenantId))).limit(1)
      : [];
    if (existing.length) {
      await db.update(callLogs).set(values).where(eq(callLogs.id, existing[0].id));
      return NextResponse.json({ ok: true, id: existing[0].id, matched });
    }
    const [row] = await db.insert(callLogs).values(values).returning({ id: callLogs.id });
    return NextResponse.json({ ok: true, id: row.id, matched });
  }

  if (event === "call-started") {
    const phone = String(body.phone_number ?? "").trim() || null;
    const patientId = phone ? await matchPatientByPhone(phone, tenantId) : null;

    // Aynı astera_call_id varsa güncelle, yoksa ekle
    const existing = callId
      ? await db.select({ id: callLogs.id }).from(callLogs).where(and(eq(callLogs.asteraCallId, callId), eq(callLogs.tenantId, tenantId))).limit(1)
      : [];

    const values = {
      asteraCallId: callId,
      patientId,
      tenantId,
      phone,
      direction: "inbound",
      agentExtension: (String(body.agent_extension ?? "").trim() || null) as string | null,
      agentName: (String(body.agent_name ?? "").trim() || null) as string | null,
      queueName: (String(body.queue_name ?? "").trim() || null) as string | null,
      status: "started",
      startedAt: now,
      raw: body,
    };

    if (existing.length) {
      await db.update(callLogs).set(values).where(eq(callLogs.id, existing[0].id));
      return NextResponse.json({ ok: true, id: existing[0].id, matched: !!patientId });
    }
    const [row] = await db.insert(callLogs).values(values).returning({ id: callLogs.id });
    return NextResponse.json({ ok: true, id: row.id, matched: !!patientId });
  }

  if (event === "call-ended") {
    const duration = Number(body.duration ?? 0) || 0;
    let result = String(body.call_result ?? "").trim();
    if (!result) result = duration < 15 ? "ulaşılamadı" : "görüşüldü";

    const existing = callId
      ? await db.select({ id: callLogs.id }).from(callLogs).where(and(eq(callLogs.asteraCallId, callId), eq(callLogs.tenantId, tenantId))).orderBy(desc(callLogs.id)).limit(1)
      : [];

    if (existing.length) {
      await db
        .update(callLogs)
        .set({ durationSec: duration, callResult: result, status: "ended", endedAt: now })
        .where(eq(callLogs.id, existing[0].id));
      return NextResponse.json({ ok: true, id: existing[0].id });
    }
    // call-started kaçırıldıysa yine de kaydet
    const [row] = await db
      .insert(callLogs)
      .values({ asteraCallId: callId, tenantId, durationSec: duration, callResult: result, status: "ended", endedAt: now, raw: body })
      .returning({ id: callLogs.id });
    return NextResponse.json({ ok: true, id: row.id });
  }

  // recording-ready
  const url = String(body.recording_url ?? "").trim() || null;
  if (callId) {
    const [row] = await db
      .update(callLogs)
      .set({ recordingUrl: url })
      .where(and(eq(callLogs.asteraCallId, callId), eq(callLogs.tenantId, tenantId)))
      .returning({ id: callLogs.id });
    if (row) return NextResponse.json({ ok: true, id: row.id });
  }
  return NextResponse.json({ ok: true, id: null, note: "eşleşen çağrı bulunamadı" });
}
