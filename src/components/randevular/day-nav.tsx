"use client";

import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { useRef, useTransition } from "react";
import { ChevronLeft, ChevronRight, CalendarDays, CalendarRange, X } from "lucide-react";
import { cn } from "@/lib/utils";

const WEEKDAYS = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"];
const MONTHS = [
  "Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran",
  "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık",
];

function pad(n: number) {
  return String(n).padStart(2, "0");
}
function shift(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}
function label(iso: string): { weekday: string; text: string } {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return {
    weekday: WEEKDAYS[dt.getUTCDay()],
    text: `${d} ${MONTHS[m - 1]} ${y}`,
  };
}
function shortLabel(iso: string): string {
  const [, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]}`;
}

export function DayNav({ date, dateTo, today }: { date: string; dateTo?: string; today: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  const startRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLInputElement>(null);

  const push = (mut: (p: URLSearchParams) => void) => {
    const next = new URLSearchParams(params.toString());
    mut(next);
    start(() => router.push(`${pathname}?${next.toString()}`));
  };

  // Tek gün gezinme (prev/next/bugün): aralığı sıfırlar
  const gotoDay = (iso: string) => push((p) => { p.set("date", iso); p.delete("dateTo"); });
  // Başlangıç değiştir: bitiş başlangıçtan önceyse aralığı temizle
  const setStart = (iso: string) => push((p) => {
    p.set("date", iso);
    if (dateTo && dateTo < iso) p.delete("dateTo");
  });
  // Bitiş (aralık) belirle: başlangıçtan küçükse yok say
  const setEnd = (iso: string) => { if (iso >= date) push((p) => p.set("dateTo", iso)); };
  const clearRange = () => push((p) => p.delete("dateTo"));

  const isRange = !!dateTo && dateTo !== date;
  const { weekday, text } = label(date);
  const isToday = date === today && !isRange;

  return (
    <div className="mb-4 flex flex-wrap items-center gap-2">
      <div className="flex items-center rounded-xl bg-white shadow-sm ring-1 ring-slate-200/70">
        <button
          onClick={() => gotoDay(shift(date, -1))}
          className="flex h-11 w-11 items-center justify-center rounded-l-xl text-slate-500 transition-colors hover:bg-slate-50"
          title="Önceki gün"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
        <div className="min-w-[180px] px-4 text-center">
          <div className="text-sm font-semibold text-slate-800">
            {isRange ? `${shortLabel(date)} – ${shortLabel(dateTo!)}` : text}
          </div>
          <div className="text-[11px] text-slate-400">{isRange ? "Tarih aralığı" : weekday}</div>
        </div>
        <button
          onClick={() => gotoDay(shift(date, 1))}
          className="flex h-11 w-11 items-center justify-center rounded-r-xl text-slate-500 transition-colors hover:bg-slate-50"
          title="Sonraki gün"
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>

      <button
        onClick={() => gotoDay(today)}
        disabled={isToday}
        className={cn(
          "h-11 rounded-xl px-4 text-sm font-medium transition-colors",
          isToday
            ? "cursor-default bg-brand-500 text-white"
            : "bg-white text-slate-600 shadow-sm ring-1 ring-slate-200/70 hover:bg-slate-50",
        )}
      >
        Bugün
      </button>

      {/* Başlangıç tarihi */}
      <button
        type="button"
        onClick={() => startRef.current?.showPicker?.()}
        className="relative flex h-11 cursor-pointer items-center gap-2 rounded-xl bg-white px-3.5 text-sm text-slate-600 shadow-sm ring-1 ring-slate-200/70 hover:bg-slate-50"
      >
        <CalendarDays className="h-4 w-4 text-slate-400" />
        {isRange ? "Başlangıç" : "Tarih seç"}
        <input
          ref={startRef}
          type="date"
          value={date}
          onChange={(e) => e.target.value && setStart(e.target.value)}
          onClick={(e) => { e.stopPropagation(); (e.currentTarget as HTMLInputElement).showPicker?.(); }}
          className="absolute inset-0 cursor-pointer opacity-0"
        />
      </button>

      {/* Bitiş tarihi (aralık) */}
      <button
        type="button"
        onClick={() => endRef.current?.showPicker?.()}
        className={cn(
          "relative flex h-11 cursor-pointer items-center gap-2 rounded-xl px-3.5 text-sm shadow-sm ring-1 transition-colors",
          isRange ? "bg-brand-50 text-brand-600 ring-brand-200" : "bg-white text-slate-600 ring-slate-200/70 hover:bg-slate-50",
        )}
      >
        <CalendarRange className="h-4 w-4 opacity-70" />
        {isRange ? `Bitiş: ${shortLabel(dateTo!)}` : "Aralık (bitiş)"}
        <input
          ref={endRef}
          type="date"
          min={date}
          value={dateTo ?? ""}
          onChange={(e) => e.target.value && setEnd(e.target.value)}
          onClick={(e) => { e.stopPropagation(); (e.currentTarget as HTMLInputElement).showPicker?.(); }}
          className="absolute inset-0 cursor-pointer opacity-0"
        />
      </button>

      {isRange && (
        <button
          onClick={clearRange}
          className="flex h-11 items-center gap-1 rounded-xl bg-white px-3 text-sm text-slate-500 shadow-sm ring-1 ring-slate-200/70 hover:bg-slate-50"
          title="Aralığı kaldır (tek güne dön)"
        >
          <X className="h-4 w-4" /> Aralığı kaldır
        </button>
      )}

      {pending && <span className="text-xs text-slate-400">Yükleniyor...</span>}
    </div>
  );
}
