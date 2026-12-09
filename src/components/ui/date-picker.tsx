"use client";

import { useEffect, useRef, useState } from "react";
import { Calendar, ChevronLeft, ChevronRight, X } from "lucide-react";

const MONTHS = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const WEEK = ["Pt", "Sa", "Ça", "Pe", "Cu", "Ct", "Pz"]; // hafta Pazartesi başlar (TR)

const pad = (n: number) => String(n).padStart(2, "0");
const toISO = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
const fmtTR = (iso: string) => {
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  return `${d}.${m}.${y}`;
};

/** Tıkla-seç takvim (native <input type=date> yerine). Açık/gece temayla uyumlu. */
export function DatePicker({
  value,
  onChange,
  placeholder = "Tarih seç",
  align = "left",
}: {
  value: string; // "YYYY-MM-DD" veya ""
  onChange: (v: string) => void;
  placeholder?: string;
  align?: "left" | "right";
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const base = value ? new Date(`${value}T00:00:00`) : new Date();
  const [view, setView] = useState({ y: base.getFullYear(), m: base.getMonth() });

  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [open]);

  const toggle = () => {
    if (!open && value) {
      const d = new Date(`${value}T00:00:00`);
      setView({ y: d.getFullYear(), m: d.getMonth() });
    }
    setOpen((o) => !o);
  };

  const prev = () => setView((v) => (v.m === 0 ? { y: v.y - 1, m: 11 } : { y: v.y, m: v.m - 1 }));
  const next = () => setView((v) => (v.m === 11 ? { y: v.y + 1, m: 0 } : { y: v.y, m: v.m + 1 }));

  const startDow = (new Date(view.y, view.m, 1).getDay() + 6) % 7; // Pzt=0
  const daysInMonth = new Date(view.y, view.m + 1, 0).getDate();
  const now = new Date();
  const todayIso = toISO(now.getFullYear(), now.getMonth(), now.getDate());
  const cells: (number | null)[] = [];
  for (let i = 0; i < startDow; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);

  const pick = (d: number) => { onChange(toISO(view.y, view.m, d)); setOpen(false); };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={toggle}
        className="flex h-9 w-full items-center justify-between rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 transition-colors hover:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
      >
        <span className={value ? "" : "text-slate-400"}>{value ? fmtTR(value) : placeholder}</span>
        <span className="flex items-center gap-1">
          {value && (
            <X
              className="h-3.5 w-3.5 text-slate-300 hover:text-rose-500"
              onClick={(e) => { e.stopPropagation(); onChange(""); }}
            />
          )}
          <Calendar className="h-4 w-4 text-slate-400" />
        </span>
      </button>

      {open && (
        <div className={`absolute ${align === "right" ? "right-0" : "left-0"} z-50 mt-1 w-64 rounded-xl border border-slate-200 bg-white p-3 shadow-lg ring-1 ring-slate-200/70`}>
          <div className="mb-2 flex items-center justify-between">
            <button type="button" onClick={prev} className="rounded-md p-1 text-slate-500 hover:bg-slate-100"><ChevronLeft className="h-4 w-4" /></button>
            <span className="text-sm font-semibold text-slate-700">{MONTHS[view.m]} {view.y}</span>
            <button type="button" onClick={next} className="rounded-md p-1 text-slate-500 hover:bg-slate-100"><ChevronRight className="h-4 w-4" /></button>
          </div>
          <div className="grid grid-cols-7 gap-0.5 text-center text-[11px] font-semibold text-slate-400">
            {WEEK.map((w) => <div key={w} className="py-1">{w}</div>)}
          </div>
          <div className="grid grid-cols-7 gap-0.5">
            {cells.map((d, i) => {
              if (d === null) return <div key={i} />;
              const iso = toISO(view.y, view.m, d);
              const sel = iso === value;
              const isToday = iso === todayIso;
              return (
                <button
                  type="button"
                  key={i}
                  onClick={() => pick(d)}
                  className={`h-8 rounded-md text-sm transition-colors ${
                    sel
                      ? "bg-brand-500 font-bold text-white"
                      : isToday
                        ? "font-bold text-brand-600 ring-1 ring-inset ring-brand-300 hover:bg-slate-100"
                        : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  {d}
                </button>
              );
            })}
          </div>
          <div className="mt-2 flex justify-between text-xs">
            <button type="button" onClick={() => { onChange(todayIso); setOpen(false); }} className="font-medium text-brand-600 hover:underline">Bugün</button>
            {value && <button type="button" onClick={() => { onChange(""); setOpen(false); }} className="text-slate-400 hover:text-rose-500">Temizle</button>}
          </div>
        </div>
      )}
    </div>
  );
}
