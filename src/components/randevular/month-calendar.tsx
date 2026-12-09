import Link from "next/link";
import { ChevronLeft, ChevronRight, CalendarOff, Ban } from "lucide-react";
import { cn } from "@/lib/utils";
import { APPOINTMENT_TYPE_LABELS } from "@/lib/constants";
import type { CalendarAppt, CalendarCancel } from "@/lib/data/calendar";
import type { AppointmentType } from "@/lib/db/schema";

type CalendarBlockItem = {
  id: number;
  doctorId: number | null;
  doctorName: string | null;
  startDate: string;
  endDate: string;
  reason: string | null;
};

const WEEKDAYS = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];
const MONTHS = [
  "Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran",
  "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık",
];

const CHIP: Record<AppointmentType, string> = {
  randevu: "bg-teal-50 text-teal-700 border-teal-300",
  kontrol: "bg-amber-50 text-amber-700 border-amber-300",
  seans: "bg-indigo-50 text-indigo-700 border-indigo-300",
  operasyon: "bg-rose-50 text-rose-700 border-rose-300",
};

function pad(n: number) {
  return String(n).padStart(2, "0");
}

export function MonthCalendar({
  year,
  month, // 0-based
  today,
  appts,
  cancels,
  blocks = [],
}: {
  year: number;
  month: number;
  today: string;
  appts: CalendarAppt[];
  cancels: CalendarCancel[];
  blocks?: CalendarBlockItem[];
}) {
  // Grid: Pazartesi başlangıçlı
  const first = new Date(Date.UTC(year, month, 1));
  const startWeekday = (first.getUTCDay() + 6) % 7; // Mon=0
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();

  const cells: ({ day: number; date: string } | null)[] = [];
  for (let i = 0; i < startWeekday; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({ day: d, date: `${year}-${pad(month + 1)}-${pad(d)}` });
  }
  while (cells.length % 7 !== 0) cells.push(null);

  const apptsByDate = new Map<string, CalendarAppt[]>();
  for (const a of appts) {
    const arr = apptsByDate.get(a.date) ?? [];
    arr.push(a);
    apptsByDate.set(a.date, arr);
  }
  const cancelByDate = new Map<string, CalendarCancel[]>();
  for (const c of cancels) {
    const arr = cancelByDate.get(c.date) ?? [];
    arr.push(c);
    cancelByDate.set(c.date, arr);
  }

  const prev = month === 0 ? { y: year - 1, m: 11 } : { y: year, m: month - 1 };
  const next = month === 11 ? { y: year + 1, m: 0 } : { y: year, m: month + 1 };
  const ymStr = (y: number, m: number) => `${y}-${pad(m + 1)}`;

  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
      {/* Başlık + navigasyon */}
      <div className="mb-4 flex items-center justify-between">
        <div className="flex items-center gap-1">
          <Link
            href={`/randevular?view=takvim&ym=${ymStr(prev.y, prev.m)}`}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <ChevronLeft className="h-5 w-5" />
          </Link>
          <Link
            href={`/randevular?view=takvim&ym=${today.slice(0, 7)}`}
            className="rounded-lg px-3 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-100"
          >
            Bugün
          </Link>
          <Link
            href={`/randevular?view=takvim&ym=${ymStr(next.y, next.m)}`}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <ChevronRight className="h-5 w-5" />
          </Link>
        </div>
        <h2 className="text-lg font-bold text-slate-800">
          {MONTHS[month]} {year}
        </h2>
        <div className="w-[130px]" />
      </div>

      {/* Haftanın günleri */}
      <div className="grid grid-cols-7 border-b border-slate-100 pb-2 text-center text-[13px] font-bold uppercase tracking-wide text-slate-500">
        {WEEKDAYS.map((w) => (
          <div key={w}>{w}</div>
        ))}
      </div>

      {/* Günler */}
      <div className="grid grid-cols-7">
        {cells.map((cell, i) => {
          if (!cell) return <div key={i} className="min-h-[104px] border-b border-r border-slate-50" />;
          const dayAppts = apptsByDate.get(cell.date) ?? [];
          const dayCancels = cancelByDate.get(cell.date) ?? [];
          const dayBlocks = blocks.filter(
            (b) => b.startDate <= cell.date && cell.date <= b.endDate,
          );
          const isBlocked = dayBlocks.length > 0;
          const isToday = cell.date === today;
          const isSunday = i % 7 === 6;

          return (
            <div
              key={i}
              className={cn(
                "min-h-[104px] border-b border-r border-slate-50 p-1.5",
                isSunday && "bg-slate-50/40",
                isBlocked && "bg-rose-50",
              )}
            >
              <div className="mb-1 flex items-center justify-between">
                <Link
                  href={`/randevular?date=${cell.date}`}
                  className={cn(
                    "flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-xs font-semibold",
                    isToday
                      ? "bg-brand-500 text-white"
                      : "text-slate-500 hover:bg-slate-100",
                  )}
                >
                  {cell.day}
                </Link>
                {dayAppts.length > 0 && (
                  <span className="text-[10px] font-medium text-slate-400">
                    {dayAppts.length}
                  </span>
                )}
              </div>

              {dayBlocks.map((b) => (
                <div
                  key={b.id}
                  className="mb-1 flex items-center gap-1 truncate rounded-md bg-rose-500 px-1.5 py-0.5 text-[10px] font-semibold text-white"
                  title={`${b.doctorName ?? "Tüm doktorlar"} kapalı${b.reason ? ` – ${b.reason}` : ""}`}
                >
                  <Ban className="h-2.5 w-2.5 shrink-0" />
                  <span className="truncate">
                    {b.doctorName ?? "Kapalı"}
                  </span>
                </div>
              ))}

              {dayCancels.map((c) => (
                <div
                  key={c.id}
                  className="mb-1 flex items-center gap-1 truncate rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-700"
                  title={c.title}
                >
                  <CalendarOff className="h-2.5 w-2.5 shrink-0" />
                  <span className="truncate">{c.title}</span>
                </div>
              ))}

              <div className="space-y-1">
                {dayAppts.slice(0, 3).map((a) => (
                  <Link
                    key={a.id}
                    href={`/hastalar/${a.patientId}`}
                    className={cn(
                      "block truncate rounded-md border-l-2 px-1.5 py-0.5 text-[11px] leading-tight",
                      CHIP[a.type],
                    )}
                    title={`${a.time} ${a.patientName} · ${APPOINTMENT_TYPE_LABELS[a.type]}`}
                  >
                    <span className="font-semibold">{a.time}</span> {a.patientName}
                  </Link>
                ))}
                {dayAppts.length > 3 && (
                  <Link
                    href={`/randevular?date=${cell.date}`}
                    className="block px-1.5 text-[10px] font-medium text-brand-600 hover:underline"
                  >
                    +{dayAppts.length - 3} daha
                  </Link>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
