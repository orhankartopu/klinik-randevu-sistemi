"use client";

import { useState } from "react";
import styles from "./theme-toggle.module.css";

/**
 * Koyu/Açık tema anahtarı — skeuomorfik dikey rocker switch.
 * Tercih cookie'de saklanır (ac_theme); <html data-theme="dark"> anında
 * uygulanır (reload gerekmez). Sunucu tarafı da aynı cookie'yi okur, böylece
 * yenilemede tercih korunur.
 */
export function ThemeToggle({ initialDark }: { initialDark: boolean }) {
  const [dark, setDark] = useState(initialDark);

  const apply = (next: boolean) => {
    setDark(next);
    const el = document.documentElement;
    if (next) el.setAttribute("data-theme", "dark");
    else el.removeAttribute("data-theme");
    document.cookie = `ac_theme=${next ? "dark" : "light"}; path=/; max-age=31536000; samesite=lax`;
  };

  return (
    <label
      className={styles.rocker}
      title={dark ? "Koyu tema — aydınlığa geç" : "Aydınlık tema — koyuya geç"}
    >
      <input
        type="checkbox"
        checked={dark}
        onChange={(e) => apply(e.target.checked)}
        aria-label="Koyu tema"
      />
      <span className={styles.shadow} aria-hidden />
      <span className={styles.frame} aria-hidden>
        <span className={styles.knob}>
          <span className={styles.ring} />
          <span className={styles.led} />
        </span>
      </span>
    </label>
  );
}
