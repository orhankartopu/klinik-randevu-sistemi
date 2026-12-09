import "server-only";
import { cookies } from "next/headers";
import { SignJWT, jwtVerify } from "jose";
import bcrypt from "bcryptjs";
import { DEFAULT_TENANT_ID, type Role } from "@/lib/db/schema";

const COOKIE_NAME = "ac_session";
const secret = new TextEncoder().encode(
  process.env.AUTH_SECRET ?? "dev-insecure-secret-change-me",
);

export type SessionUser = {
  id: number;
  name: string;
  email: string;
  role: Role;
  /** Phase 1 çok-kiracılık: kullanıcının tenant'ı. Eski JWT'lerde yoksa
   *  getSession default tenant'a (DEFAULT_TENANT_ID) düşürür (geriye uyum). */
  tenantId: number;
  centerId: number | null;
  doctorId: number | null;
  /** JWT iat — bu OTURUMUN login zamanı (saniye). Vardiya-dışı neden oturum-başı sorulur. */
  loginAt?: number;
  /** Süper admin başka bir kullanıcı olarak giriş yaptıysa (impersonation) — geri dönüş için. */
  impersonatedBy?: { id: number; name: string };
};

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(
  password: string,
  hash: string,
): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export async function createSession(user: SessionUser): Promise<void> {
  const token = await new SignJWT({ user })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(secret);

  const store = await cookies();
  store.set(COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
}

export async function getSession(): Promise<SessionUser | null> {
  const store = await cookies();
  const token = store.get(COOKIE_NAME)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret);
    const u = payload.user as SessionUser | undefined;
    if (!u) return null;
    // Geriye uyum: Phase 1 öncesi imzalanmış JWT'lerde tenantId yoktur →
    // default tenant. Böylece mevcut kullanıcılar TEKRAR GİRİŞ YAPMADAN çalışır.
    return {
      ...u,
      tenantId: typeof u.tenantId === "number" ? u.tenantId : DEFAULT_TENANT_ID,
      loginAt: typeof payload.iat === "number" ? payload.iat : undefined,
    };
  } catch {
    return null;
  }
}

export async function destroySession(): Promise<void> {
  const store = await cookies();
  store.delete(COOKIE_NAME);
}

/** Oturum yoksa login'e yönlendirir (server component/action içinde çağır). */
export async function requireSession(): Promise<SessionUser> {
  const session = await getSession();
  if (!session) {
    const { redirect } = await import("next/navigation");
    redirect("/giris");
  }
  return session!;
}

/**
 * Yazma yetkisi gerektiren işlemler için. Salt-okunur roller (ör. Hemşire)
 * bu noktada Randevular sayfasına yönlendirilir — kayıt oluşturamaz/değiştiremez.
 * UI zaten yazma kontrollerini gizler; bu, sunucu tarafı ikinci savunma katmanıdır.
 */
export async function requireWriter(): Promise<SessionUser> {
  const session = await requireSession();
  const { READONLY_ROLES } = await import("@/lib/constants");
  if (READONLY_ROLES.includes(session.role)) {
    const { redirect } = await import("next/navigation");
    redirect("/randevular");
  }
  return session;
}

/**
 * requireWriter() ile aynı, ancak LIMITED_WRITE_USER_IDS'teki kullanıcılar (örn.
 * Sorumlu hemşire/hemşire) için de geçer — yalnızca randevu ekleme ve isim/telefon
 * düzenleme aksiyonlarında kullanılır (diğer yazma aksiyonları hâlâ requireWriter()
 * kullanır, bu istisnayı almaz).
 */
export async function requireWriterOrLimited(): Promise<SessionUser> {
  const session = await requireSession();
  const { READONLY_ROLES, hasLimitedWriteAccess } = await import("@/lib/constants");
  if (READONLY_ROLES.includes(session.role) && !hasLimitedWriteAccess(session.id)) {
    const { redirect } = await import("next/navigation");
    redirect("/randevular");
  }
  return session;
}

/**
 * Salt-okunur rolleri (Hemşire) bu sayfadan uzak tutar → hasta listesine yönlendirir.
 * Hemşire yalnızca hasta/randevu görüntüler; rapor vb. sayfalara erişemez.
 */
export async function requireNonReadonly(): Promise<SessionUser> {
  const session = await requireSession();
  const { READONLY_ROLES } = await import("@/lib/constants");
  if (READONLY_ROLES.includes(session.role)) {
    const { redirect } = await import("next/navigation");
    redirect("/hastalar");
  }
  return session;
}

/**
 * Hemşire Kuyruğu sayfası için: hemşire (herkes, tek kullanıcı istisnası değil —
 * bkz LIMITED_WRITE_USER_IDS, o farklı bir amaç için) + admin/superadmin görebilir.
 * Diğer roller (temsilci, vezne, doktor) buraya giremez.
 */
export async function requireHemsireOrAdmin(): Promise<SessionUser> {
  const session = await requireSession();
  const { isAdmin } = await import("@/lib/constants");
  if (session.role !== "hemsire" && !isAdmin(session.role)) {
    const { redirect } = await import("next/navigation");
    redirect("/randevular");
  }
  return session;
}

/** Yalnızca yönetici/superadmin'e izin verir; değilse anasayfaya yönlendirir. */
export async function requireAdmin(): Promise<SessionUser> {
  const session = await requireSession();
  if (session.role !== "admin" && session.role !== "superadmin") {
    const { redirect } = await import("next/navigation");
    redirect("/");
  }
  return session;
}

/**
 * Yalnızca süperadmin. Diğer TÜM roller (admin dahil) anasayfaya yönlendirilir.
 * AI Faz 1 gibi süperadmin-özel özellikler için merkezi guard.
 */
export async function requireSuperadmin(): Promise<SessionUser> {
  const session = await requireSession();
  if (session.role !== "superadmin") {
    const { redirect } = await import("next/navigation");
    redirect("/");
  }
  return session;
}
