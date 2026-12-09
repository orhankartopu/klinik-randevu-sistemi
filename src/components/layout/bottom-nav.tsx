"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Menu, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { navFor } from "@/components/layout/sidebar";
import { useMessagesLive } from "@/components/layout/messages-live";
import type { Role } from "@/lib/db/schema";
import styles from "./bottom-nav.module.css";

/**
 * Magic Navigation Menu — mobil/tablet (<lg) alt bar.
 * İlk 4 ana sayfa + "Menü" (tüm öğeler için alttan açılan sheet).
 * Aktif ikon renkli çember olarak yükselir, barda içbükey çentik oluşur,
 * sekme değişince JS ile ölçülen merkeze kayar.
 */
export function BottomNav({
  role,
  extraAllowedHrefs = [],
}: {
  role: Role;
  extraAllowedHrefs?: string[];
}) {
  const pathname = usePathname();
  const sections = navFor(role, extraAllowedHrefs);
  const primary = sections.flatMap((s) => s.items).slice(0, 4);
  const { unreadCount } = useMessagesLive();
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);

  const listRef = useRef<HTMLDivElement>(null);
  const indRef = useRef<HTMLSpanElement>(null);

  useEffect(() => setMounted(true), []);
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (open) document.body.style.overflow = "hidden";
    else document.body.style.overflow = "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  const isActive = (href: string, exact?: boolean) =>
    exact ? pathname === href : pathname === href || pathname.startsWith(href + "/");

  const menuActive = primary.findIndex((i) => isActive(i.href, i.exact)) === -1;
  const messagesInPrimary = primary.some((i) => i.href === "/mesajlar");

  useEffect(() => {
    const nav = listRef.current,
      ind = indRef.current;
    if (!nav || !ind) return;
    const move = () => {
      const active = nav.querySelector('[data-active="true"]') as HTMLElement | null;
      if (!active) {
        ind.style.opacity = "0";
        return;
      }
      const navRect = nav.getBoundingClientRect();
      const r = active.getBoundingClientRect();
      if (r.width === 0) {
        ind.style.opacity = "0";
        return;
      }
      const center = r.left - navRect.left + r.width / 2;
      ind.style.transform = `translateX(${center}px)`;
      ind.style.opacity = "1";
    };
    move();
    const id = requestAnimationFrame(move);
    window.addEventListener("resize", move);
    return () => {
      cancelAnimationFrame(id);
      window.removeEventListener("resize", move);
    };
  }, [pathname, role]);

  return (
    <>
      <nav className={cn(styles.nav, "lg:hidden")} aria-label="Alt menü">
        <div ref={listRef} className={styles.list}>
          <span ref={indRef} className={styles.indicator} aria-hidden />

          {primary.map((item) => {
            const active = isActive(item.href, item.exact);
            const showBadge = item.href === "/mesajlar" && unreadCount > 0;
            return (
              <Link
                key={item.href}
                href={item.href}
                data-active={active ? "true" : undefined}
                className={cn(styles.item, active && styles.active)}
              >
                <span className={styles.icon}>
                  <item.icon className="h-[22px] w-[22px]" />
                </span>
                <span className={styles.label}>{item.label}</span>
                {showBadge && (
                  <span className={styles.badge}>
                    {unreadCount > 99 ? "99+" : unreadCount}
                  </span>
                )}
              </Link>
            );
          })}

          <button
            type="button"
            onClick={() => setOpen(true)}
            data-active={menuActive ? "true" : undefined}
            className={cn(styles.item, menuActive && styles.active)}
          >
            <span className={styles.icon}>
              <Menu className="h-[22px] w-[22px]" />
            </span>
            <span className={styles.label}>Menü</span>
            {!messagesInPrimary && unreadCount > 0 && (
              <span className={styles.badge}>
                {unreadCount > 99 ? "99+" : unreadCount}
              </span>
            )}
          </button>
        </div>
      </nav>

      {open &&
        mounted &&
        createPortal(
          <div className="lg:hidden">
            <div className={styles.sheetOverlay} onClick={() => setOpen(false)} />
            <div className={styles.sheet} role="dialog" aria-label="Tüm menü">
              <div className={styles.grip} />
              <div className={styles.sheetHead}>
                <span className={styles.sheetTitle}>Menü</span>
                <button
                  className={styles.sheetClose}
                  onClick={() => setOpen(false)}
                  aria-label="Kapat"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className={styles.sheetBody}>
                {sections.map((section) => (
                  <div key={section.group}>
                    <p className={styles.sheetGroup}>{section.group}</p>
                    {section.items.map((item) => {
                      const active = isActive(item.href, item.exact);
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          onClick={() => setOpen(false)}
                          className={cn(
                            styles.sheetLink,
                            active && styles.sheetLinkActive,
                          )}
                        >
                          <item.icon className="h-[18px] w-[18px] shrink-0" />
                          <span>{item.label}</span>
                          {item.href === "/mesajlar" && unreadCount > 0 && (
                            <span className={styles.sheetBadge}>
                              {unreadCount > 99 ? "99+" : unreadCount}
                            </span>
                          )}
                        </Link>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
