"use client";

import Link from "next/link";
import { cn } from "@/lib/utils";

/**
 * Lab merkez sekme çubuğu — ilgili özellikleri tek sayfada sekmelerle toplar.
 * Her sekme ?tab= ile aynı hub sayfasına gider; server aktif sekmenin verisini çeker.
 */
export function LabTabs({
  base,
  active,
  tabs,
}: {
  base: string;
  active: string;
  tabs: { key: string; label: string }[];
}) {
  return (
    <div className="mb-6 flex flex-wrap items-center gap-1.5 border-b border-slate-200/80 pb-2">
      {tabs.map((t) => {
        const on = t.key === active;
        return (
          <Link
            key={t.key}
            href={`${base}?tab=${t.key}`}
            className={cn(
              "rounded-xl px-4 py-2 text-sm font-medium transition-colors",
              on
                ? "bg-brand-600 text-white shadow-sm"
                : "text-slate-500 hover:bg-slate-100 hover:text-slate-800",
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </div>
  );
}
