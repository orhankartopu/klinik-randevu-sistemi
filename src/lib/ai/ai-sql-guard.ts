import "server-only";

/**
 * AI Text-to-SQL güvenlik doğrulayıcısı (savunma katmanı #2).
 * Asıl güvence salt-okunur DB rolü (acrandevu_ro: sadece SELECT, tc_no/password_hash yok);
 * bu validator ek katman: tek SELECT ifadesi, yazma/DDL/yorum/sistem-tablosu engeli, zorunlu LIMIT.
 */

// AI'nın sorgulayabileceği tablolar (salt-okunur rolde de yalnız bunlara izin var).
export const ALLOWED_TABLES = [
  "appointments", "patients", "doctors", "treatments", "insurances",
  "centers", "branches", "interviews", "users", "patient_medisis_enrichment",
  "ad_spend", "call_logs", "recalls", "waitlist",
];

// Kesinlikle yasak anahtar kelimeler (tam kelime).
const FORBIDDEN = [
  "insert", "update", "delete", "drop", "alter", "truncate", "create", "grant",
  "revoke", "copy", "vacuum", "reindex", "refresh", "call", "merge", "into",
  "lock", "execute", "prepare", "listen", "notify", "dblink", "pg_sleep",
  "pg_read_file", "current_setting", "set_config", "lo_import", "lo_export",
];

export type GuardResult =
  | { ok: true; sql: string }
  | { ok: false; reason: string };

export function guardSql(raw: string): GuardResult {
  if (!raw || typeof raw !== "string") return { ok: false, reason: "Boş sorgu." };
  let sql = raw.trim();

  // Kod bloğu işaretleri temizle (LLM bazen ```sql ... ``` döndürür)
  sql = sql.replace(/^```(?:sql)?/i, "").replace(/```$/,"").trim();

  // Yorum satırı yok (-- ve /* */): SQL injection/gizli komut engeli
  if (sql.includes("--") || sql.includes("/*") || sql.includes("*/")) {
    return { ok: false, reason: "Yorum içeren sorgu reddedildi." };
  }

  // Tek ifade: sondaki ; hariç başka ; olamaz (çoklu-statement engeli)
  const noTrailing = sql.replace(/;\s*$/, "");
  if (noTrailing.includes(";")) {
    return { ok: false, reason: "Yalnızca tek bir sorgu çalıştırılabilir." };
  }
  sql = noTrailing;

  const lower = sql.toLowerCase();

  // SELECT veya WITH ile başlamalı
  if (!/^\s*(select|with)\b/.test(lower)) {
    return { ok: false, reason: "Yalnızca SELECT sorgularına izin verilir." };
  }

  // Yasak anahtar kelimeler (tam kelime sınırı)
  for (const kw of FORBIDDEN) {
    if (new RegExp(`\\b${kw}\\b`, "i").test(lower)) {
      return { ok: false, reason: `İzin verilmeyen ifade: ${kw.toUpperCase()}` };
    }
  }

  // Sistem şema/tablolarına erişim engeli
  if (/\b(pg_catalog|information_schema|pg_[a-z_]+)\b/i.test(lower)) {
    return { ok: false, reason: "Sistem tablolarına erişilemez." };
  }

  // from/join sonrası gelen tablo isimleri whitelist'te olmalı (heuristik ek kontrol)
  // CTE adlarını (WITH x AS (...), , y AS (...)) topla — bunlar tablo değil, izinli sayılır
  const cteNames = new Set(
    [...lower.matchAll(/\b([a-z_][a-z0-9_]*)\s+as\s*\(/g)].map((m) => m[1]),
  );
  // EXTRACT(field FROM ...) / substring/trim/overlay/position(... FROM ...) içindeki FROM tablo DEĞİL — tara öncesi nötrle
  const scan = lower
    .replace(/(\bextract\s*\(\s*\w+\s+)from\b/gi, "$1 ")
    .replace(/(\b(?:substring|overlay|position|trim)\s*\([^()]*?\s+)from\b/gi, "$1 ");
  const tableRefs = [...scan.matchAll(/\b(?:from|join)\s+([a-z_][a-z0-9_]*)/g)].map((m) => m[1]);
  for (const t of tableRefs) {
    if (!ALLOWED_TABLES.includes(t) && !cteNames.has(t)) {
      return { ok: false, reason: `İzin verilmeyen tablo: ${t}` };
    }
  }

  // Zorunlu LIMIT (yoksa ekle) — büyük tarama koruması
  if (!/\blimit\s+\d+/i.test(lower)) {
    sql = `${sql} LIMIT 500`;
  }

  return { ok: true, sql };
}
