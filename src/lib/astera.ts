import "server-only";
import crypto from "node:crypto";
import { sql, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { patients, tenants, DEFAULT_TENANT_ID } from "@/lib/db/schema";

/**
 * Astera webhook'unun hangi tenant adına çalıştığını çözer.
 * Öncelik: tenant-bazlı `x-tenant-secret` (tenants.webhook_secret). Yoksa (geriye
 * uyumluluk — mevcut köprü) global `x-clinic-token = ASTERA_TOKEN` → varsayılan tenant.
 * Payload'daki tenant_id'ye ASLA güvenilmez. Geçersiz secret → null (reddet).
 * Secret değerleri loglanmaz.
 */
export async function resolveAsteraTenant(req: Request): Promise<number | null> {
  const secret = req.headers.get("x-tenant-secret");
  if (secret) {
    const [t] = await db
      .select({ id: tenants.id })
      .from(tenants)
      .where(eq(tenants.webhookSecret, secret))
      .limit(1);
    return t?.id ?? null;
  }
  const token = req.headers.get("x-clinic-token");
  if (token && process.env.ASTERA_TOKEN && token === process.env.ASTERA_TOKEN) {
    return DEFAULT_TENANT_ID;
  }
  return null;
}

export function isAsteraConfigured(): boolean {
  return !!process.env.ASTERA_TOKEN;
}

/** Telefonu yalnız rakamlara indirger ve son 10 haneyi döndürür (0/+90 farkını yok sayar). */
export function normalizePhone(raw: string | null | undefined): string {
  const digits = String(raw ?? "").replace(/\D/g, "");
  return digits.slice(-10);
}

/** HMAC-SHA256(rawBody, token) === imza (hex). Sabit-zamanlı karşılaştırma. */
export function verifyAsteraSignature(rawBody: string, signature: string | null): boolean {
  const token = process.env.ASTERA_TOKEN;
  if (!token || !signature) return false;
  const expected = crypto.createHmac("sha256", token).update(rawBody).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Telefon numarasından hasta id'si bulur — YALNIZCA verilen tenant içinde
 * (phone veya phone2, son 10 hane). Cross-tenant eşleşme İMKÂNSIZ.
 */
export async function matchPatientByPhone(phone: string, tenantId: number): Promise<number | null> {
  const norm = normalizePhone(phone);
  if (norm.length < 10) return null;
  // Çöp numaralar (0000000000, 1111111111 ...) tek karta yığılmasın
  if (/^(\d)\1{9}$/.test(norm)) return null;
  const [row] = await db
    .select({ id: patients.id })
    .from(patients)
    .where(
      sql`${patients.tenantId} = ${tenantId}
          and (right(regexp_replace(coalesce(${patients.phone}, ''), '[^0-9]', '', 'g'), 10) = ${norm}
               or right(regexp_replace(coalesce(${patients.phone2}, ''), '[^0-9]', '', 'g'), 10) = ${norm})`,
    )
    .limit(1);
  return row?.id ?? null;
}
