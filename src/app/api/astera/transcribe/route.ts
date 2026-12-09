import { NextResponse } from "next/server";
import { sql, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { callLogs, interviews, patients, treatments } from "@/lib/db/schema";
import { fileNameFromUrl, transcribeAudio, summarizeCall } from "@/lib/ai/call-insight";
import { SttError } from "@/lib/ai/stt-errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// STT maliyet tavanı (gpt-4o-transcribe ~ $0.006/dk). app_state ile yönetilir:
//   stt_budget_cap_usd (0 = sınırsız/kapalı), stt_spent_usd (harcanan, otomatik artar).
const STT_COST_PER_MIN = 0.006;

/**
 * Çağrı kayıtlarını AI ile işler: ses→metin (OpenAI) + özet (Claude),
 * özeti otomatik "görüşme" notu olarak hastaya ekler.
 *   POST /api/astera/transcribe?limit=5   Header: x-clinic-token
 * Her turda `limit` kadar (görüşülen, sesi yüklü, ≥20 sn, hastaya eşleşmiş)
 * işlenmemiş kaydı alır. Cron ile 5 dk'da bir çağrılır.
 */
export async function POST(req: Request) {
  const token = process.env.ASTERA_TOKEN;
  if (!token) return NextResponse.json({ ok: false, error: "ASTERA_TOKEN yok" }, { status: 500 });
  if (req.headers.get("x-clinic-token") !== token) {
    return NextResponse.json({ ok: false, error: "Yetkisiz" }, { status: 401 });
  }
  const url = new URL(req.url);
  const limit = Math.min(20, Math.max(1, Number(url.searchParams.get("limit") ?? 5)));
  const daysParam = url.searchParams.get("days");
  const dayFloor = daysParam ? Math.min(3650, Math.max(1, Number(daysParam))) : null;
  // Yalnızca son N günü işle (eski yığını kendiliğinden işlememesi için)
  const floor = dayFloor ? sql`AND started_at >= now() - (${dayFloor} * interval '1 day')` : sql``;
  // Değer-seçimi parametreleri: uzun/inbound konuşmaları önceliklendirmek için (pilot batch).
  const minDur = Math.min(3600, Math.max(20, Number(url.searchParams.get("minDur") ?? 20)));
  const maxDurParam = url.searchParams.get("maxDur");
  const maxDurFilter = maxDurParam ? sql`AND duration_sec <= ${Math.min(7200, Math.max(20, Number(maxDurParam)))}` : sql``;
  const dirParam = url.searchParams.get("dir");
  const dirFilter = dirParam === "inbound" || dirParam === "outbound"
    ? sql`AND direction = ${dirParam}` : sql``;
  const byValue = url.searchParams.get("order") === "value";
  // Sesi DİSKTE olanı (yüklenmiş, /api/recording/ öneki) önce işle; ham/yüklenmemiş
  // (out-...wav) olanlar geride kalsın (dosya köprüden gelince denenir). Boşa deneme azalır.
  const orderBy = byValue
    ? sql`ORDER BY (recording_url LIKE '/api/recording/%') DESC, duration_sec DESC`
    : sql`ORDER BY (recording_url LIKE '/api/recording/%') DESC, started_at DESC`;

  // STT bütçe tavanı: dolmuşsa hiç işlem yapma (en yeni çağrılardan başlayıp $cap'e kadar).
  const cfg = (await db.execute(sql`SELECT key, value FROM app_state WHERE key IN ('stt_budget_cap_usd','stt_spent_usd')`)).rows as Array<{ key: string; value: string }>;
  const cfgMap = new Map(cfg.map((c) => [c.key, c.value]));
  const budgetCap = Number(cfgMap.get("stt_budget_cap_usd") ?? 0) || 0;
  let spent = Number(cfgMap.get("stt_spent_usd") ?? 0) || 0;
  if (budgetCap > 0 && spent >= budgetCap) {
    return NextResponse.json({ ok: true, islenen: 0, kalan: 0, budget_exhausted: true, spent: Math.round(spent * 100) / 100, cap: budgetCap });
  }

  // Onceki bir tur deploy/restart ile yarida kesilirse ai_status='pending' sonsuza
  // kadar takili kalir (claim sorgusu yalnizca IS NULL alir, bu satirlar bir daha
  // hic denenmez). Cron 10dk'da bir calisiyor ve bir tur en fazla 5dk suruyor
  // (maxDuration=300) - gercek es-zamanlilik riski yok, o yuzden her tur basinda
  // onceki turdan kalan pending'leri guvenle NULL'a dondurup yeniden denenebilir yapiyoruz.
  await db.execute(sql`UPDATE call_logs SET ai_status = NULL WHERE ai_status = 'pending'`);

  // Atomik "claim": işlenecek kayıtları pending'e al (çakışan cron'ları önler)
  const claimed = await db.execute(sql`
    UPDATE call_logs SET ai_status = 'pending'
    WHERE id IN (
      SELECT id FROM call_logs
      WHERE (recording_url LIKE '/api/recording/%' OR recording_url ~* '\\.wav$')
        AND ai_status IS NULL
        AND ai_attempts < 6
        AND call_result = 'görüşüldü'
        AND duration_sec >= ${minDur}
        ${maxDurFilter}
        AND patient_id IS NOT NULL
        ${dirFilter}
        ${floor}
      ${orderBy}
      LIMIT ${limit}
    )
    RETURNING id, recording_url, patient_id, direction, tenant_id, duration_sec
  `);
  const rows = (claimed.rows ?? []) as Array<{
    id: number;
    recording_url: string;
    patient_id: number;
    direction: string;
    tenant_id: number;
    duration_sec: number | null;
  }>;

  if (!rows.length) return NextResponse.json({ ok: true, islenen: 0, kalan: 0 });

  // Aktif tedavi listesi (özet için bağlam + eşleme)
  const trows = await db
    .select({ id: treatments.id, name: treatments.name })
    .from(treatments);
  const treatmentNames = trows.map((t) => t.name);
  const treatmentByName = new Map(trows.map((t) => [t.name.toLocaleLowerCase("tr"), t.id]));

  let done = 0;
  let failed = 0;
  for (const r of rows) {
    // Bütçe doldu → kalan claim'li kayıtlar pending kalır, sonraki turda NULL'a döner.
    if (budgetCap > 0 && spent >= budgetCap) break;
    try {
      const fn = fileNameFromUrl(r.recording_url);
      if (!fn) throw new Error("dosya adı yok");

      const [p] = await db
        .select({
          fullName: patients.fullName,
          representativeId: patients.representativeId,
          centerId: patients.centerId,
          tenantId: patients.tenantId,
        })
        .from(patients)
        .where(eq(patients.id, r.patient_id));
      if (!p) throw new Error("hasta yok");

      // Tenant tutarlılığı: call_log ile hasta AYNI tenant'ta olmalı. Değilse
      // cross-tenant bağlantı — interview ÜRETME (güvenli atla), hata sayılmaz.
      if (p.tenantId !== r.tenant_id) {
        await db
          .update(callLogs)
          .set({ aiStatus: "skipped", aiProcessedAt: new Date(), sttErrorCode: "TENANT_MISMATCH" })
          .where(eq(callLogs.id, r.id));
        continue;
      }

      // STT'ye tedavi listesini ipucu OLARAK VERME: sessiz kayıtlarda geri
      // yankılanıp sahte döküm üretiyor. Terim bağlamı özet aşamasında Claude'a veriliyor.
      const transcript = await transcribeAudio(fn, r.tenant_id);
      // STT API çağrıldı → maliyet oluştu (boş sonuç olsa bile). Bütçeye ATOMİK ekle
      // (eşzamanlı cron+backfill sayacı ezmesin → $20 tavanı kesin tutsun).
      const cost = ((r.duration_sec ?? 0) / 60) * STT_COST_PER_MIN;
      spent += cost;
      if (budgetCap > 0) {
        await db.execute(sql`UPDATE app_state SET value = (COALESCE(value,'0')::numeric + ${cost})::text WHERE key = 'stt_spent_usd'`);
      }
      if (!transcript || transcript.replace(/\s/g, "").length < 12) {
        // Sessiz/boş kayıt — atla, tekrar deneme (hata SAYILMAZ; yalnız görünürlük
        // için güvenli kod işaretlenir — health/readiness ekranında ayırt edilebilsin).
        await db
          .update(callLogs)
          .set({ aiStatus: "skipped", aiProcessedAt: new Date(), sttErrorCode: "STT_EMPTY_RESULT" })
          .where(eq(callLogs.id, r.id));
        continue;
      }

      const insight = await summarizeCall(transcript, {
        patientName: p.fullName,
        treatments: treatmentNames,
        direction: r.direction,
      });

      const treatmentId = insight.treatment
        ? treatmentByName.get(insight.treatment.toLocaleLowerCase("tr")) ?? null
        : null;

      // Otomatik görüşme notu
      await db.insert(interviews).values({
        patientId: r.patient_id,
        representativeId: p.representativeId,
        treatmentId,
        status: insight.status,
        closeStatus: "AI çağrı özeti",
        note: `🤖 ${insight.summary}`,
        aiGenerated: true,
        centerId: p.centerId,
        tenantId: r.tenant_id,
        callLogId: r.id, // Phase 1.22B: bu AI notunu üreten çağrı (correlation zinciri; r.id = call_logs.id; TENANT_MISMATCH guard'ı same-tenant garantiler)
      });

      await db
        .update(callLogs)
        .set({
          transcript,
          summary: insight.summary,
          aiStatus: "done",
          aiProcessedAt: new Date(),
        })
        .where(eq(callLogs.id, r.id));
      done++;
    } catch (e) {
      failed++;
      const sttCode = e instanceof SttError ? e.code : "STT_UNKNOWN_ERROR";
      // Dosya henüz diske SENKRON olmamış olabilir → kalıcı 'failed' yapma, NULL bırak
      // (sonraki turda yeniden denensin). ai_attempts artar; claim filtresi 6 denemeden
      // sonra havuzdan düşürür (sonsuz döngü olmaz).
      const retryable = sttCode === "STT_AUDIO_NOT_FOUND";
      await db
        .update(callLogs)
        .set({
          aiStatus: retryable ? null : "failed",
          aiAttempts: sql`${callLogs.aiAttempts} + 1`,
          aiProcessedAt: new Date(),
          sttErrorCode: sttCode,
        })
        .where(eq(callLogs.id, r.id));
      // Yalnız GÜVENLİ kod loglanır — provider'ın ham hata metni/gövdesi ASLA burada değil.
      console.error(`[transcribe] call ${r.id}: ${sttCode}`);
    }
  }

  // (Harcama artık her transkriptte atomik yazılıyor — burada toplu yazma yok.)

  // Kalan işlenmemiş sayısı
  const [{ kalan }] = (await db.execute(sql`
    SELECT count(*)::int AS kalan FROM call_logs
    WHERE (recording_url LIKE '/api/recording/%' OR recording_url ~* '\\.wav$')
      AND ai_status IS NULL AND call_result = 'görüşüldü'
      AND duration_sec >= ${minDur} AND patient_id IS NOT NULL
      ${floor}
  `)).rows as Array<{ kalan: number }>;

  return NextResponse.json({
    ok: true, islenen: done, hata: failed, kalan,
    spent: Math.round(spent * 100) / 100, cap: budgetCap,
  });
}
