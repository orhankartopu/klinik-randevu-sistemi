import "server-only";

/**
 * Basit bellek-içi login brute-force koruması. Uygulama tek container (tek instance)
 * çalıştığı için Map yeterli. Anahtar = IP+email; pencere içinde MAX başarısız denemeden
 * sonra BLOCK süresi boyunca kilitlenir. Başarılı girişte sıfırlanır.
 */
type Rec = { fails: number; firstAt: number; until: number };
const M = new Map<string, Rec>();

const MAX = 6; // pencere içinde izin verilen başarısız deneme
const WINDOW = 15 * 60_000; // 15 dk
const BLOCK = 15 * 60_000; // kilit süresi 15 dk

/** Kilitliyse kalan saniyeyi, değilse 0 döndürür. */
export function loginBlockedSeconds(key: string): number {
  const r = M.get(key);
  if (!r) return 0;
  const now = Date.now();
  if (r.until > now) return Math.ceil((r.until - now) / 1000);
  return 0;
}

export function loginFail(key: string): void {
  const now = Date.now();
  let r = M.get(key);
  if (!r || now - r.firstAt > WINDOW) r = { fails: 0, firstAt: now, until: 0 };
  r.fails += 1;
  if (r.fails >= MAX) r.until = now + BLOCK;
  M.set(key, r);
  // Belleği sınırla: eski kayıtları temizle
  if (M.size > 5000) {
    for (const [k, v] of M) if (v.until < now && now - v.firstAt > WINDOW) M.delete(k);
  }
}

export function loginSuccess(key: string): void {
  M.delete(key);
}
