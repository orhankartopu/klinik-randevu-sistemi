import "server-only";
import { getSession, type SessionUser } from "@/lib/auth";
import { getAiCallActionMode, modeAllows } from "./mode";
import type { FeatureMode } from "./config";

/** AI Faz 1 erişim türleri — feature mode ile eşleşir. */
export type AiAccessKind = "read" | "generate" | "mutate";

export class AiAccessError extends Error {
  constructor(public code: 403 | 404 = 403, msg = "Yetkisiz") { super(msg); }
}

/**
 * KESİN ERİŞİM FORMÜLÜ: (rol === superadmin) VE (feature mode ilgili işlemi mümkün kılıyor).
 * İstemciden gelen role ASLA güvenilmez; güvenilir server-side session esas alınır.
 * API/server-action için; başarısızlıkta AiAccessError fırlatır (403 → çağıran döndürür).
 * Hasta içeriği (transkript/özet/ad/telefon) hata mesajına KONMAZ.
 */
export async function requireAiCallActionAccess(
  kind: AiAccessKind,
): Promise<{ session: SessionUser; mode: FeatureMode }> {
  const session = await getSession();
  if (!session || session.role !== "superadmin") throw new AiAccessError(403, "Yetkisiz");
  const mode = await getAiCallActionMode();

  const ok =
    kind === "read" ? mode === "shadow" || modeAllows.showCard(mode)
    : kind === "generate" ? modeAllows.generate(mode)
    : modeAllows.mutate(mode); // "mutate"
  if (!ok) throw new AiAccessError(403, "Özellik bu modda kapalı");
  return { session, mode };
}
