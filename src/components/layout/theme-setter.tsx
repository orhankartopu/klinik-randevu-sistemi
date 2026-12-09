"use client";

import { useEffect } from "react";

/**
 * Süper admin gece modu: <html> elementine data-theme="dark" ekler ki
 * Radix portal'ları (dialog/dropdown/popover) ve toast'lar da koyu temayı alsın
 * — bunlar <body> altına render olduğu için (app) wrapper scope'una girmez.
 */
export function ThemeSetter({ dark }: { dark: boolean }) {
  useEffect(() => {
    const el = document.documentElement;
    if (dark) el.setAttribute("data-theme", "dark");
    else el.removeAttribute("data-theme");
    return () => el.removeAttribute("data-theme");
  }, [dark]);
  return null;
}
