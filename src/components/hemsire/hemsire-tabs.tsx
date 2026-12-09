import Link from "next/link";
import { cn } from "@/lib/utils";

export function HemsireTabs({ active }: { active: "bugun" | "gecmis" }) {
  const tabs = [
    { key: "bugun", label: "Bugün", href: "/hemsire/islemler" },
    { key: "gecmis", label: "Geçmiş", href: "/hemsire/islemler/gecmis" },
  ] as const;

  return (
    <div className="inline-flex rounded-full bg-slate-100 p-1">
      {tabs.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          className={cn(
            "rounded-full px-4 py-1.5 text-sm font-semibold transition-colors",
            active === t.key
              ? "bg-white text-brand-700 shadow-sm"
              : "text-slate-500 hover:text-slate-700",
          )}
        >
          {t.label}
        </Link>
      ))}
    </div>
  );
}
