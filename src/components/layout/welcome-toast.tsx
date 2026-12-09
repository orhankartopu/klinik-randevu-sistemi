"use client";

import { useEffect, useState } from "react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { Sunrise, Sun, Sunset, Moon } from "lucide-react";

function greetingInfo(): { text: string; Icon: typeof Sun } {
  const h = new Date().getHours();
  if (h >= 5 && h < 12) return { text: "Günaydın", Icon: Sunrise };
  if (h >= 12 && h < 18) return { text: "İyi günler", Icon: Sun };
  if (h >= 18 && h < 22) return { text: "İyi akşamlar", Icon: Sunset };
  return { text: "İyi geceler", Icon: Moon };
}

/**
 * Girişten hemen sonra tam ekran karşılama sahnesi (?hosgeldin=1 ile tetiklenir).
 * Birkaç saniye sonra kendiliğinden kapanır, tıklanarak da geçilebilir.
 * Her rol için aynı — kullanıcının normal tema tercihinden bağımsız, tek seferlik "sahne".
 */
export function WelcomeToast({ name }: { name: string }) {
  const [visible, setVisible] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  useEffect(() => {
    if (searchParams.get("hosgeldin") !== "1") return;
    setVisible(true);
    const t1 = setTimeout(() => setLeaving(true), 2700);
    const t2 = setTimeout(() => {
      setVisible(false);
      const params = new URLSearchParams(searchParams);
      params.delete("hosgeldin");
      const qs = params.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname);
    }, 3250);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!visible) return null;

  const dismiss = () => setLeaving(true);
  const { text: greetText, Icon } = greetingInfo();

  return (
    <div
      className={`fixed inset-0 z-[100] flex cursor-pointer items-center justify-center overflow-hidden bg-[#0c0a1e] transition-opacity duration-500 ${
        leaving ? "opacity-0" : "opacity-100"
      }`}
      onClick={dismiss}
      role="status"
      aria-live="polite"
    >
      {/* Yavaşça süzülen ışık lekeleri */}
      <div className="pointer-events-none absolute -left-24 -top-32 h-[34rem] w-[34rem] rounded-full bg-brand-500/40 blur-[110px] animate-blob-drift" />
      <div className="pointer-events-none absolute -bottom-40 -right-20 h-[30rem] w-[30rem] rounded-full bg-teal-brand/35 blur-[110px] animate-blob-drift-rev" />
      <div className="pointer-events-none absolute right-1/4 top-1/3 h-72 w-72 rounded-full bg-fuchsia-500/15 blur-[90px]" />

      <div className="relative px-6 text-center">
        <div className={`mb-5 flex items-center justify-center gap-2.5 ${leaving ? "animate-splash-out" : "animate-splash-fade-1"}`}>
          <Icon className="h-6 w-6 text-white/70" strokeWidth={1.75} />
          <p className="text-sm font-semibold uppercase tracking-[0.35em] text-white/70">{greetText}</p>
        </div>
        <h1 className={`text-6xl font-black leading-none text-white sm:text-7xl md:text-8xl ${leaving ? "animate-splash-out" : "animate-splash-fade-2"}`}>
          Hoşgeldin
        </h1>
        <p
          className={`mt-5 bg-gradient-to-r from-brand-300 via-white to-teal-brand bg-clip-text text-4xl font-bold text-transparent sm:text-5xl md:text-6xl ${
            leaving ? "animate-splash-out" : "animate-splash-fade-3"
          }`}
        >
          {name}
        </p>
        <p className={`mt-8 text-xs uppercase tracking-[0.3em] text-white/30 ${leaving ? "opacity-0" : "animate-splash-fade-4"}`}>
          Avrupa Cerrahi · Randevu Sistemi
        </p>
      </div>
    </div>
  );
}
