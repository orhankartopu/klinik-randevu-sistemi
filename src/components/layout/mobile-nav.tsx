"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Menu, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { navFor } from "@/components/layout/sidebar";
import { useMessagesLive } from "@/components/layout/messages-live";
import type { Role } from "@/lib/db/schema";

/** Mobil/tablet (<lg) navigasyon: hamburger + soldan açılan çekmece. */
export function MobileNav({ role, extraAllowedHrefs = [] }: { role: Role; extraAllowedHrefs?: string[] }) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const pathname = usePathname();
  const sections = navFor(role, extraAllowedHrefs);
  const { unreadCount } = useMessagesLive();

  useEffect(() => {
    setMounted(true);
  }, []);

  // Sayfa değişince çekmeceyi kapat
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  // Çekmece açıkken arka planı kaydırma
  useEffect(() => {
    if (open) document.body.style.overflow = "hidden";
    else document.body.style.overflow = "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  const isActive = (href: string, exact?: boolean) =>
    exact ? pathname === href : pathname === href || pathname.startsWith(href + "/");

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="relative flex h-10 w-10 items-center justify-center rounded-xl text-slate-600 transition-colors hover:bg-slate-100 lg:hidden"
        title="Menü"
        aria-label="Menüyü aç"
      >
        <Menu className="h-5 w-5" />
        {unreadCount > 0 && (
          <span className="absolute right-1.5 top-1.5 h-2.5 w-2.5 rounded-full bg-rose-500 ring-2 ring-white" />
        )}
      </button>

      {open && mounted && createPortal(
        <div className="fixed inset-0 z-[100] lg:hidden">
          {/* Arka plan */}
          <div
            className="absolute inset-0 bg-black/40"
            onClick={() => setOpen(false)}
          />
          {/* Panel */}
          <aside className="absolute inset-y-0 left-0 flex w-72 max-w-[85%] flex-col bg-sidebar shadow-2xl">
            <div className="flex h-16 items-center justify-between px-5">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/15">
                  <span className="text-lg font-black italic text-white">AC</span>
                </div>
                <div className="leading-tight">
                  <p className="text-sm font-semibold text-white">Avrupa Cerrahi</p>
                  <p className="text-[11px] text-sidebar-fg">Randevu Sistemi</p>
                </div>
              </div>
              <button
                onClick={() => setOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-sidebar-fg hover:bg-sidebar-hover hover:text-white"
                aria-label="Menüyü kapat"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-4 no-scrollbar">
              {sections.map((section) => (
                <div key={section.group}>
                  <p className="px-3 pb-2 text-[11px] font-semibold uppercase tracking-wider text-sidebar-fg/60">
                    {section.group}
                  </p>
                  <ul className="space-y-1">
                    {section.items.map((item) => {
                      const active = isActive(item.href, item.exact);
                      return (
                        <li key={item.href}>
                          <Link
                            href={item.href}
                            onClick={() => setOpen(false)}
                            className={cn(
                              "group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors",
                              active
                                ? "bg-brand-500 text-white shadow-sm shadow-brand-900/40"
                                : "text-sidebar-fg hover:bg-sidebar-hover hover:text-white",
                            )}
                          >
                            <item.icon className="h-[18px] w-[18px] shrink-0" />
                            {item.label}
                            {item.href === "/mesajlar" && unreadCount > 0 && (
                              <span className="ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-500 px-1.5 text-[11px] font-bold text-white ring-2 ring-sidebar">
                                {unreadCount > 99 ? "99+" : unreadCount}
                              </span>
                            )}
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </nav>
          </aside>
        </div>,
        document.body,
      )}
    </>
  );
}
