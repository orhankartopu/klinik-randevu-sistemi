import { NextResponse, type NextRequest } from "next/server";
import { jwtVerify } from "jose";

const PUBLIC_PATHS = ["/giris", "/api/auth", "/api/live/coach", "/api/intake", "/api/bot-kayit", "/api/reminders", "/api/astera", "/api/mail", "/api/ads", "/api/ai/call-action/generate", "/api/notifications/daily-brief", "/api/audit", "/api/qa", "/tv", "/api/tv", "/denetim", "/api/denetim",
  // Online görüşme — HASTA tarafı oturumsuzdur. YALNIZCA bu iki önek public:
  // hasta katılım sayfası ve hasta katılım API'si. Doktor API'leri / SSE korumalı kalır.
  "/gorusme", "/api/video/patient-join"];
const COOKIE_NAME = "ac_session";
const secret = new TextEncoder().encode(
  process.env.AUTH_SECRET ?? "dev-insecure-secret-change-me",
);

/**
 * Çerez VAR mı diye bakmak yetmez — imzası artık geçersiz olabilir (ör. AUTH_SECRET
 * döndürüldüğünde tüm oturumlar zorla kapatılır). Sadece varlığa bakan eski kontrol,
 * geçersiz-ama-hâlâ-tarayıcıda-duran bir çerezle şu sonsuz döngüyü yaratıyordu:
 * "/" oturum geçersiz -> /giris'e yönlendir -> proxy "çerez var" sanıp /giris'ten
 * hemen "/"e geri yönlendirir -> ERR_TOO_MANY_REDIRECTS. Gerçek doğrulama bunu engeller.
 */
async function hasValidSession(request: NextRequest): Promise<boolean> {
  const token = request.cookies.get(COOKIE_NAME)?.value;
  if (!token) return false;
  try {
    await jwtVerify(token, secret);
    return true;
  } catch {
    return false;
  }
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  const isPublic = PUBLIC_PATHS.some((p) => pathname.startsWith(p));
  const valid = await hasValidSession(request);

  // Geçersiz (ör. döndürülmüş secret'tan kalma) çerezi tarayıcıdan temizle —
  // aksi halde her istekte aynı ölü çerez taşınmaya devam eder.
  const hadCookie = request.cookies.has(COOKIE_NAME);
  const clearStaleCookie = (res: NextResponse) => {
    if (hadCookie && !valid) res.cookies.delete(COOKIE_NAME);
    return res;
  };

  // Giriş yapmış kullanıcı /giris'e giderse panele yönlendir
  if (pathname.startsWith("/giris") && valid) {
    return NextResponse.redirect(new URL("/", request.url));
  }

  if (isPublic) return clearStaleCookie(NextResponse.next());

  if (!valid) {
    const url = new URL("/giris", request.url);
    return clearStaleCookie(NextResponse.redirect(url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|logo|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
