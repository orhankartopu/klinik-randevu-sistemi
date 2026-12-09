import "server-only";
import { eq, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { getSession, type SessionUser } from "@/lib/auth";
import { DEFAULT_TENANT_ID } from "@/lib/db/schema";

/**
 * Tenant bağlamı yardımcısı (Phase 1 — çok-kiracılık temeli).
 *
 * Bu fazda AMAÇ yalnızca bağlamı erişilebilir kılmaktır; hiçbir sorguya
 * zorunlu tenant filtresi EKLENMEZ. Mevcut davranış birebir korunur.
 * Phase 2'de data/action katmanı izolasyon filtrelerinde bu helper kullanılır.
 */

export { DEFAULT_TENANT_ID };

/**
 * Aktif oturumun tenant id'sini döndürür. Oturum yoksa veya (eski JWT nedeniyle)
 * tenantId taşımıyorsa default tenant'a düşer — böylece geriye uyumluluk korunur.
 */
export async function getCurrentTenantId(): Promise<number> {
  const session = await getSession();
  return session?.tenantId ?? DEFAULT_TENANT_ID;
}

/**
 * Verili bir oturumdan (elde varsa) tenant id çıkarır — ekstra bir getSession
 * çağrısı yapmadan. Zaten `requireSession()` çağırmış kod bunu kullanabilir.
 */
export function tenantIdOf(session: { tenantId?: number | null } | null | undefined): number {
  return session?.tenantId ?? DEFAULT_TENANT_ID;
}

/* ------------------------------------------------------------------ */
/*  Phase 2B-2 — READ ISOLATION yardımcıları                          */
/* ------------------------------------------------------------------ */

/**
 * Platform seviyesi kapsam mı? superadmin bugün tüm veriyi görür (platform sahibi
 * gibi) — bu davranış KORUNUR. Diğer tüm roller (admin dahil) tenant-scoped'dur.
 * (İleride ayrı bir "platform_owner" rolüne çekilmesi önerilir — bkz. rapor.)
 */
export function isPlatformScope(session: Pick<SessionUser, "role">): boolean {
  return session.role === "superadmin";
}

/**
 * Merkezi tenant READ filtresi. Platform kullanıcısı için `undefined` (filtre yok,
 * mevcut cross-tenant davranış korunur); diğer roller için `eq(table.tenant_id,
 * session.tenantId)`. Drizzle `and(...)` undefined'ı yok saydığından güvenle
 * `and(mevcutKoşul, tenantWhere(table, session))` biçiminde kullanılır.
 *
 * NOT: yalnızca `tenantId` kolonu OLAN tablolarla kullanılır (tip düzeyinde zorlanır).
 * Tek-tenant üretimde session.tenantId=1 ve tüm satırlar tenant 1 → sonuç kümesi AYNI.
 */
export function tenantWhere(
  table: { tenantId: PgColumn },
  session: Pick<SessionUser, "role" | "tenantId">,
): SQL | undefined {
  if (isPlatformScope(session)) return undefined;
  return eq(table.tenantId, session.tenantId);
}

/**
 * Verili tabloya, MEVCUT oturumdan tenant READ filtresi üretir (session parametresi
 * ALMAYAN data fonksiyonları için — imza/çağıran değişmeden). Oturum yoksa güvenli
 * tarafta kalır: default tenant'a scope eder.
 */
export async function currentTenantWhere(
  table: { tenantId: PgColumn },
): Promise<SQL | undefined> {
  const session = await getSession();
  if (!session) return eq(table.tenantId, DEFAULT_TENANT_ID);
  return tenantWhere(table, session);
}

/**
 * Bir kaydın tenant'a ait olup olmadığını doğrular. Phase 2B-3 (WRITE OWNERSHIP)
 * için hazır tutulan güvenli yardımcı — BU FAZDA (read isolation) KULLANILMAZ.
 */
export function assertTenantOwned(
  row: { tenantId: number } | null | undefined,
  session: Pick<SessionUser, "role" | "tenantId">,
): boolean {
  if (!row) return false;
  if (isPlatformScope(session)) return true;
  return row.tenantId === session.tenantId;
}
