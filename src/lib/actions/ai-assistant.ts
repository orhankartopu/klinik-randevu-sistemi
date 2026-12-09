"use server";

import { requireAdmin } from "@/lib/auth";
import { isPlatformScope } from "@/lib/tenant";
import { logActivity } from "@/lib/log";
import { guardSql } from "@/lib/ai/ai-sql-guard";
import { generateSql, explainResult } from "@/lib/ai/text-to-sql";
import { runReadOnlyQuery, maskPiiForLlm, type RoQueryResult } from "@/lib/db/ro";

/**
 * GÜVENLİK AĞI: sonuç tablosunda ham para/gelir kolonlarını maskele.
 * Gelir yalnız GÖRECELİ ifade edilir (yönetici ham TL görmesin). Kolon ADI para çağrıştırıyorsa
 * ve değer sayısalsa "•••" ile değiştir. Asıl kural LLM prompt'unda (göreceli bant); bu son emniyet.
 */
const MONEY_COL = /(ciro|gelir|revenue|tutar|tahsilat|kazanc|kazan|\bpara\b|odenen|odeme|_tl\b|\btl\b|milyon|total_revenue)/i;
function redactMoneyForDisplay<T extends { columns: string[]; rows: Record<string, unknown>[] }>(r: T): T {
  const moneyCols = r.columns.filter((c) => MONEY_COL.test(c));
  if (moneyCols.length === 0) return r;
  const rows = r.rows.map((row) => {
    const copy = { ...row };
    for (const c of moneyCols) {
      const v = copy[c];
      if (v != null && v !== "" && !isNaN(Number(v))) copy[c] = "•••";
    }
    return copy;
  });
  return { ...r, rows };
}

export type AiAnswer = {
  ok: boolean;
  question: string;
  sql: string | null;       // çalıştırılan (guard'dan geçmiş) SQL — şeffaflık için gösterilir
  note: string;             // asistanın notu / hata nedeni
  explanation: string;      // doğal dil açıklama
  result: RoQueryResult | null;
  error?: string;
};

/**
 * AI Yönetici Asistanı — güvenli Text-to-SQL akışı:
 * superadmin → LLM SQL üret → guardSql → salt-okunur çalıştır → PII maskele → LLM açıkla → audit log.
 */
export async function askAssistant(question: string): Promise<AiAnswer> {
  const session = await requireAdmin();
  const q = String(question ?? "").trim();
  const base: AiAnswer = { ok: false, question: q, sql: null, note: "", explanation: "", result: null };

  if (q.length < 3) return { ...base, error: "Lütfen bir soru yazın." };
  if (q.length > 2000) return { ...base, error: "Soru çok uzun." };

  try {
    // 1) LLM SQL üretir
    const plan = await generateSql(q);
    if (!plan.sql) {
      await logActivity(session, null, "ai_asistan_sorgu", `Soru: ${q.slice(0, 200)} — SQL üretilemedi`);
      return { ...base, note: plan.note || "Bu soru mevcut veriyle cevaplanamıyor." };
    }

    // 2) Güvenlik doğrulaması
    const guarded = guardSql(plan.sql);
    if (!guarded.ok) {
      await logActivity(session, null, "ai_asistan_red", `Soru: ${q.slice(0, 150)} — Red: ${guarded.reason}`);
      return { ...base, note: plan.note, sql: plan.sql, error: `Güvenlik reddi: ${guarded.reason}` };
    }

    // 3) Salt-okunur çalıştır — tenant-scoped (RLS). Platform (superadmin) → tüm tenant'lar.
    const scope = isPlatformScope(session) ? "ALL" : String(session.tenantId);
    const result = await runReadOnlyQuery(guarded.sql, scope);

    // 4) PII maskele → 5) LLM açıklar
    const masked = maskPiiForLlm(result);
    const explanation = await explainResult(q, guarded.sql, masked).catch(() => "");

    // 6) Audit log (hangi soru, hangi SQL, kaç satır)
    await logActivity(
      session, null, "ai_asistan_sorgu",
      `Soru: ${q.slice(0, 200)} | SQL: ${guarded.sql.slice(0, 300)} | ${result.rowCount} satır`,
    );

    return { ok: true, question: q, sql: guarded.sql, note: plan.note, explanation, result: redactMoneyForDisplay(result) };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Bilinmeyen hata";
    await logActivity(session, null, "ai_asistan_hata", `Soru: ${q.slice(0, 150)} — ${msg.slice(0, 200)}`).catch(() => {});
    return { ...base, error: `Sorgu çalıştırılamadı: ${msg.slice(0, 200)}` };
  }
}
