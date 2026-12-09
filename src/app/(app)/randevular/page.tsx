import Link from "next/link";
import {
  CalendarDays,
  CheckCircle2,
  PhoneOff,
  Repeat2,
  Layers,
  Scissors,
  List,
  CalendarRange,
  Printer,
} from "lucide-react";
import { requireSession } from "@/lib/auth";
import { getAppointments } from "@/lib/data/appointments";
import { getCalendarData } from "@/lib/data/calendar";
import { getBlocksInRange } from "@/lib/data/settings";
import { getDayCapsInRange } from "@/lib/data/day-caps";
import { PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { FilterBar } from "@/components/randevular/filter-bar";
import { DayNav } from "@/components/randevular/day-nav";
import { AppointmentsTable } from "@/components/randevular/appointments-table";
import { ComparisonPanel } from "@/components/randevular/comparison-panel";
import { MonthCalendar } from "@/components/randevular/month-calendar";
import { DayCapAlert } from "@/components/randevular/day-cap-alert";
import { cn, formatDate } from "@/lib/utils";
import { allowedStatusesFor, canUseSecondCall, isAdmin } from "@/lib/constants";
import type { AppointmentType, AppointmentStatus } from "@/lib/db/schema";

type SP = Record<string, string | string[] | undefined>;

function one(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}
function num(v: string | string[] | undefined): number | undefined {
  const s = one(v);
  return s ? Number(s) : undefined;
}
function pad(n: number) {
  return String(n).padStart(2, "0");
}

function ViewToggle({ view }: { view: "liste" | "takvim" }) {
  const base =
    "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors";
  return (
    <div className="inline-flex items-center gap-1 rounded-xl bg-slate-100 p-1">
      <Link
        href="/randevular?view=liste"
        className={cn(base, view === "liste" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500")}
      >
        <List className="h-4 w-4" /> Liste
      </Link>
      <Link
        href="/randevular?view=takvim"
        className={cn(base, view === "takvim" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500")}
      >
        <CalendarRange className="h-4 w-4" /> Takvim
      </Link>
    </div>
  );
}

export default async function RandevularPage({
  searchParams,
}: {
  searchParams: Promise<SP>;
}) {
  const session = await requireSession();
  const sp = await searchParams;

  const today = new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD
  const view = one(sp.view) === "takvim" ? "takvim" : "liste";

  /* ---------------- Takvim görünümü ---------------- */
  if (view === "takvim") {
    const ym = one(sp.ym) ?? today.slice(0, 7);
    const [yStr, mStr] = ym.split("-");
    const year = Number(yStr);
    const month = Number(mStr) - 1; // 0-based
    const from = `${year}-${pad(month + 1)}-01`;
    const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    const to = `${year}-${pad(month + 1)}-${pad(lastDay)}`;

    const [{ appts, cancels }, blocks] = await Promise.all([
      getCalendarData(session, from, to),
      getBlocksInRange(from, to),
    ]);

    return (
      <div>
        <PageHeader title="Randevular" subtitle="Aylık takvim görünümü">
          <ViewToggle view={view} />
        </PageHeader>
        <MonthCalendar
          year={year}
          month={month}
          today={today}
          appts={appts}
          cancels={cancels}
          blocks={blocks}
        />
      </div>
    );
  }

  /* ---------------- Liste görünümü ---------------- */
  const date = one(sp.date) ?? today;
  const rawTo = one(sp.dateTo);
  const dateTo = rawTo && rawTo >= date ? rawTo : undefined; // geçersiz/ters aralık yok sayılır
  const isRange = !!dateTo && dateTo !== date;
  const filters = {
    date,
    dateTo,
    centerId: num(sp.center),
    branchId: num(sp.branch),
    doctorId: num(sp.doctor),
    type: one(sp.type) as AppointmentType | undefined,
    status: one(sp.status) as AppointmentStatus | undefined,
    q: one(sp.q),
    sort: one(sp.sort) ?? "saat",
    dir: (one(sp.dir) === "desc" ? "desc" : "asc") as "asc" | "desc",
    showCancelled: one(sp.cancelled) === "1",
  };

  const [{ rows, stats }, dayCaps] = await Promise.all([
    getAppointments(session, filters),
    getDayCapsInRange(date, dateTo ?? date),
  ]);

  return (
    <div>
      <PageHeader
        title="Randevular"
        subtitle={`${isRange ? `${formatDate(date)} – ${formatDate(dateTo!)}` : formatDate(date)} · ${stats.toplam} randevu`}
      >
        <div className="flex items-center gap-2">
          <a
            href={`/yazdir/gunluk?date=${date}&sort=${filters.sort}&auto=1`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-50"
          >
            <Printer className="h-4 w-4" />
            A4 Yazdır
          </a>
          <ViewToggle view={view} />
        </div>
      </PageHeader>

      <DayNav date={date} dateTo={dateTo} today={today} />

      <DayCapAlert caps={dayCaps} />

      <FilterBar />

      {/* İstatistik kartları */}
      <div className="my-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <StatCard label="Randevu (kalan)" value={stats.randevuKalan} icon={CalendarDays} accent="brand" hint={`Toplam ${stats.randevu} randevu`} />
        <StatCard label="Gelen Hasta" value={stats.geldi} icon={CheckCircle2} accent="emerald" />
        <StatCard label="Ulaşılamadı" value={stats.ulasilamadi} icon={PhoneOff} accent="amber" />
        <StatCard label="Kontrol (kalan)" value={stats.kontrolKalan} icon={Repeat2} accent="indigo" hint={`Toplam ${stats.kontrol} kontrol`} />
        <StatCard label="Seans (kalan)" value={stats.seansKalan} icon={Layers} accent="sky" hint={`Toplam ${stats.seans} seans`} />
        <StatCard label="Operasyon (kalan)" value={stats.operasyonKalan} icon={Scissors} accent="rose" hint={`Toplam ${stats.operasyon} operasyon`} badge={`${stats.operasyonBugunGelen} bugün gelip operasyon`} />
      </div>

      {/* Tarih aralığı analizi / karşılaştırma */}
      <ComparisonPanel />

      {/* Tablo */}
      <div className="rounded-2xl bg-white p-2 shadow-sm ring-1 ring-slate-200/70 sm:p-4">
        <AppointmentsTable
          rows={rows}
          allowedStatuses={allowedStatusesFor(session.role)}
          canMarkMessage={canUseSecondCall(session.id) || isAdmin(session.role)}
        />
      </div>
    </div>
  );
}
