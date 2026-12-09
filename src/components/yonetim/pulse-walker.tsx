"use client";

import { useEffect, useState } from "react";
import styles from "./pulse-walker.module.css";

/**
 * Sistem Nabzı'nda yürüyen çantalı adam.
 * status "ok"      → nabız boyunca sürekli yürür.
 * status "warn/bad" → içeri yürür, sonra yorgun oturur (baş düşer, nefes alır, ter damlar).
 * Renk hero'nun --accent değişkeninden gelir (iyi=mint, sorun=kırmızı).
 */
export function PulseWalker({ status }: { status: "ok" | "warn" | "bad" }) {
  const healthy = status === "ok";
  const [sitting, setSitting] = useState(false);

  useEffect(() => {
    if (healthy) {
      setSitting(false);
      return;
    }
    // Sorunlu: önce içeri yürüsün, sonra otursun
    setSitting(false);
    const t = setTimeout(() => setSitting(true), 3000);
    return () => clearTimeout(t);
  }, [healthy, status]);

  const cls = [
    styles.walker,
    healthy ? styles.stroll : styles.walkIn,
    sitting ? styles.sit : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={styles.stage} aria-hidden>
      <div className={cls}>
        <svg viewBox="0 0 64 72" className={styles.guy}>
          <g className={styles.person}>
            {/* arka bacak + arka kol (derinlik için soluk) */}
            <g className={styles.legB}>
              <rect x="28" y="39" width="6" height="25" rx="3" />
              <ellipse cx="33" cy="64" rx="6" ry="2.8" />
            </g>
            <g className={styles.armB}>
              <rect x="29.6" y="21.5" width="4.8" height="18" rx="2.4" />
            </g>

            {/* gövde + baş */}
            <rect className={styles.torso} x="26.5" y="20" width="10.5" height="21" rx="5" />
            <g className={styles.head}>
              <circle cx="32" cy="12.5" r="7.6" />
              {/* saç tutamı */}
              <path d="M24.6 9.5 Q30 1.5 39.4 6.8 Q35 9 24.6 9.5 Z" />
            </g>

            {/* ön bacak */}
            <g className={styles.legF}>
              <rect x="28" y="39" width="6" height="25" rx="3" />
              <ellipse cx="34" cy="64" rx="6.2" ry="2.9" />
            </g>

            {/* çanta (ön elde) */}
            <g className={styles.bag}>
              <rect x="33.5" y="35.5" width="14" height="10.5" rx="2" />
              <rect x="38.4" y="32.4" width="4.2" height="4.2" rx="1.3" />
            </g>

            {/* ön kol */}
            <g className={styles.armF}>
              <rect x="30.2" y="21.5" width="4.8" height="18" rx="2.4" />
            </g>

            {/* yorgunken ter damlası */}
            <path className={styles.sweat} d="M41.5 10.5 q2.4 3.4 0 5.2 q-2.4 -1.8 0 -5.2 Z" />
          </g>
        </svg>
      </div>
    </div>
  );
}
