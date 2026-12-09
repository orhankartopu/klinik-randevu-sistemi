"use client";

import { useEffect, useRef } from "react";

/** Fare imlecini takip eden yumusak mor spot isik - karanlik dashboard'a derinlik katar. */
export function CursorSpotlight() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const handle = (e: MouseEvent) => {
      const el = ref.current;
      if (!el) return;
      el.style.setProperty("--sx", `${e.clientX}px`);
      el.style.setProperty("--sy", `${e.clientY}px`);
    };
    window.addEventListener("mousemove", handle);
    return () => window.removeEventListener("mousemove", handle);
  }, []);

  return (
    <div
      ref={ref}
      aria-hidden
      className="pointer-events-none fixed inset-0 -z-20"
      style={{
        background:
          "radial-gradient(560px circle at var(--sx, 50%) var(--sy, 15%), rgba(109,92,231,0.18), transparent 55%)",
      }}
    />
  );
}
