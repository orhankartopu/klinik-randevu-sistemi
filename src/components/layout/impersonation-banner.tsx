"use client";

import { useTransition } from "react";
import { UserCog, LogOut } from "lucide-react";
import { stopImpersonation } from "@/lib/actions/impersonate";

/**
 * Süper admin başka bir kullanıcı olarak giriş yaptığında üstte sabit uyarı şeridi.
 * "Geri dön" ile orijinal süper admin hesabına döner.
 */
export function ImpersonationBanner({
  currentName,
  by,
}: {
  currentName: string;
  by?: { id: number; name: string };
}) {
  const [pending, start] = useTransition();
  if (!by) return null;

  return (
    <div className="sticky top-0 z-50 flex items-center justify-center gap-3 bg-violet-600 px-4 py-2 text-sm font-medium text-white">
      <UserCog className="h-4 w-4 shrink-0" />
      <span>
        <b>{currentName}</b> hesabını görüntülüyorsunuz{" "}
        <span className="opacity-80">(süper admin: {by.name})</span>
      </span>
      <button
        onClick={() => start(() => stopImpersonation())}
        disabled={pending}
        className="inline-flex items-center gap-1.5 rounded-lg bg-white/20 px-3 py-1 text-xs font-semibold transition-colors hover:bg-white/30 disabled:opacity-60"
      >
        <LogOut className="h-3.5 w-3.5" />
        {pending ? "Dönülüyor..." : "Kendine dön"}
      </button>
    </div>
  );
}
