import "server-only";
import { and, desc, eq, gte, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { appState, shiftAssignments, shiftOverrides, users } from "@/lib/db/schema";
import type { SessionUser } from "@/lib/auth";
import { onDutySlot, type ShiftSlot } from "@/lib/shift";

const TODAY = sql`(now() at time zone 'Europe/Istanbul')::date`;

/** Nöbet (vardiya) kurallarının ana açık/kapalı anahtarı (app_state). */
export const SHIFT_RULES_KEY = "shift_rules_enabled";

/**
 * Nöbetçi kuralları AKTİF mi? app_state'teki anahtar 'false' ise pasiftir.
 * Varsayılan (anahtar yok) = AKTİF (mevcut davranış korunur).
 * Pasifken isOutOfShift hep false, isOnDutyNow hep true → tüm kurallar devre dışı.
 */
export async function shiftRulesEnabled(): Promise<boolean> {
  const [r] = await db
    .select({ value: appState.value })
    .from(appState)
    .where(eq(appState.key, SHIFT_RULES_KEY))
    .limit(1);
  return r?.value !== "false";
}

/**
 * Bu OTURUMDA (login sonrası) girilmiş vardiya-dışı çalışma nedeni (varsa).
 * Neden oturum-başı sorulur: her yeni girişte (yeni login = yeni iat) tekrar istenir.
 * loginAt yoksa güvenlik için gün-bazlı davranır.
 */
export async function shiftOverrideForSession(
  userId: number,
  loginAt?: number,
): Promise<string | null> {
  const conds: SQL[] = [eq(shiftOverrides.userId, userId)];
  if (loginAt) conds.push(gte(shiftOverrides.createdAt, sql`to_timestamp(${loginAt})`));
  else conds.push(eq(shiftOverrides.day, TODAY));
  const [r] = await db
    .select({ reason: shiftOverrides.reason })
    .from(shiftOverrides)
    .where(and(...conds))
    .orderBy(desc(shiftOverrides.createdAt))
    .limit(1);
  return r?.reason ?? null;
}

/** Çizelgedeki tüm atamalar (slot → kullanıcı adı/id). Editör ve engelleme için. */
export async function getShiftMap(): Promise<
  Record<string, { userId: number; userName: string | null }>
> {
  const rows = await db
    .select({
      slot: shiftAssignments.slot,
      userId: shiftAssignments.userId,
      userName: users.name,
    })
    .from(shiftAssignments)
    .leftJoin(users, eq(users.id, shiftAssignments.userId));

  const map: Record<string, { userId: number; userName: string | null }> = {};
  for (const r of rows) {
    if (r.userId != null) map[r.slot] = { userId: r.userId, userName: r.userName };
  }
  return map;
}

/** İstanbul saatine göre "şu an" gün (0=Paz..6=Cmt) ve dakikayı verir. */
function istanbulNow(): { day: number; mins: number } {
  const now = new Date();
  const local = new Date(now.toLocaleString("en-US", { timeZone: "Europe/Istanbul" }));
  return { day: local.getDay(), mins: local.getHours() * 60 + local.getMinutes() };
}

/**
 * Kullanıcı şu an yazma işlemi yapabilir mi? Yapamıyorsa (nöbet dışı) hata mesajı,
 * yapabiliyorsa null döner.
 *  - Yönetici her zaman serbest.
 *  - Çizelge boşsa kural kapalıdır (kimse kısıtlanmaz).
 *  - Kullanıcı çizelgede yoksa serbest.
 *  - O anki nöbet slotu boşsa (kimse atanmamışsa) engelleme yapılmaz.
 */
/**
 * Kullanıcı ŞU AN kendi vardiyası DIŞINDA mı? (çizelgeye tabi ama nöbet slotu başkasında.)
 * Yönetici asla dışında sayılmaz. Denetim/loglama için kullanılır (override'dan bağımsız).
 */
export async function isOutOfShift(session: SessionUser): Promise<boolean> {
  if (!(await shiftRulesEnabled())) return false; // ana şalter pasif → kural yok
  if (session.role === "admin" || session.role === "superadmin") return false;
  const map = await getShiftMap();
  const assignedUserIds = new Set(Object.values(map).map((v) => v.userId));
  if (assignedUserIds.size === 0) return false; // çizelge boş → kural kapalı
  if (!assignedUserIds.has(session.id)) return false; // çizelgede değil → serbest
  const { day, mins } = istanbulNow();
  const duty = map[onDutySlot(day, mins) as ShiftSlot];
  if (!duty) return false; // slot boş → engelleme yok
  return duty.userId !== session.id; // nöbetçi başka biriyse → vardiya dışı
}

/**
 * Yazma işlemi engellensin mi? Vardiya dışıysa VE o gün için neden GİRİLMEMİŞSE engeller;
 * neden girilmişse (override) serbest bırakır. Vardiya içindeyse/serbestse null.
 */
export async function shiftBlockReason(session: SessionUser): Promise<string | null> {
  if (!(await isOutOfShift(session))) return null;
  if (await shiftOverrideForSession(session.id, session.loginAt)) return null; // bu oturumda neden girilmiş → serbest
  return "Vardiyanız dışındasınız. İşlem yapmadan önce nedenini girmelisiniz.";
}

/** Uygulama açılışında modal göstermek için: vardiya dışı VE bu OTURUMDA neden girilmemiş mi? */
export async function shiftNeedsReason(session: SessionUser): Promise<boolean> {
  if (!(await isOutOfShift(session))) return false;
  return !(await shiftOverrideForSession(session.id, session.loginAt));
}

/**
 * Kullanıcı ŞU AN nöbetçi (gündüzçü/aktif vardiya) mi?
 *  - Yönetici her zaman true.
 *  - O anki nöbet slotunun atanmış kişisi kullanıcıysa true, aksi halde false.
 *  - Çizelge boşsa / slot boşsa / kullanıcı o slotta değilse false.
 */
export async function isOnDutyNow(session: SessionUser): Promise<boolean> {
  if (!(await shiftRulesEnabled())) return true; // ana şalter pasif → herkes serbest
  if (session.role === "admin" || session.role === "superadmin") return true;
  const map = await getShiftMap();
  const { day, mins } = istanbulNow();
  const slot: ShiftSlot = onDutySlot(day, mins);
  const duty = map[slot];
  return !!duty && duty.userId === session.id;
}
