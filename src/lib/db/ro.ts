import "server-only";
import { Pool } from "pg";

/**
 * Salt-okunur veritabanı havuzu — AI Text-to-SQL için AYRI, kısıtlı bağlantı.
 * Rol: acrandevu_ro (yalnız SELECT grant'ı, tc_no/password_hash yok, statement_timeout=5s).
 * Bu havuz asla yazma işlemi için kullanılmaz.
 */

const globalForRo = globalThis as unknown as { roPool: Pool | undefined };

function makePool(): Pool | null {
  const url = process.env.DATABASE_URL_RO;
  if (!url) return null;
  const pool = new Pool({
    connectionString: url,
    keepAlive: true,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    max: 4,
  });
  pool.on("error", (err) => console.error("[pg RO pool] boşta bağlantı hatası:", err.message));
  return pool;
}

const roPool = globalForRo.roPool ?? makePool();
if (process.env.NODE_ENV !== "production" && roPool) globalForRo.roPool = roPool;

export type RoQueryResult = {
  columns: string[];
  rows: Record<string, unknown>[];
  rowCount: number;
  truncated: boolean;
};

const MAX_ROWS = 500;

/**
 * Doğrulanmış (guardSql'den geçmiş) tek SELECT'i salt-okunur transaction içinde çalıştırır.
 * READ ONLY transaction + rol seviyesi statement_timeout = çift koruma.
 */
/**
 * @param tenantScope RLS için tenant bağlamı: tenant id'nin string hali (ör. "1")
 *   VEYA platform (superadmin) için "ALL". Bu değer SUNUCU tarafından üretilir,
 *   ASLA kullanıcı/LLM girdisinden gelmez. RLS policy'leri `app.current_tenant`
 *   session değişkenini okur; set edilmezse RO rol HİÇBİR satır göremez (fail-safe).
 */
export async function runReadOnlyQuery(sql: string, tenantScope: string): Promise<RoQueryResult> {
  if (!roPool) throw new Error("Salt-okunur DB bağlantısı yapılandırılmamış (DATABASE_URL_RO yok).");
  const client = await roPool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET TRANSACTION READ ONLY");
    await client.query("SET LOCAL statement_timeout = '5s'");
    // Tenant bağlamı — RLS bunu okur (parametreli; string interpolation YOK)
    await client.query("SELECT set_config('app.current_tenant', $1, true)", [tenantScope]);
    const res = await client.query(sql);
    await client.query("ROLLBACK");
    const columns = res.fields?.map((f) => f.name) ?? [];
    const rows = (res.rows as Record<string, unknown>[]).slice(0, MAX_ROWS);
    return {
      columns,
      rows,
      rowCount: res.rowCount ?? rows.length,
      truncated: (res.rows?.length ?? 0) > MAX_ROWS,
    };
  } catch (e) {
    try { await client.query("ROLLBACK"); } catch { /* yut */ }
    throw e;
  } finally {
    client.release();
  }
}

// LLM açıklama adımına gönderilirken maskelenecek PII kolonları (KVKK).
const PII_COLUMNS = new Set(["full_name", "phone", "phone2", "email", "note"]);

/** Sonuçları LLM'e göndermeden önce PII kolonlarını maskele. */
export function maskPiiForLlm(result: RoQueryResult): RoQueryResult {
  const piiCols = result.columns.filter((c) => PII_COLUMNS.has(c.toLowerCase()));
  if (piiCols.length === 0) return result;
  const rows = result.rows.map((r) => {
    const copy = { ...r };
    for (const c of piiCols) if (copy[c] != null) copy[c] = "***";
    return copy;
  });
  return { ...result, rows };
}
