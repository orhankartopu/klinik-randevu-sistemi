import Link from "next/link";
import { CalendarClock, Scissors, MessageSquare, CheckCircle2, UserPlus, Repeat2 } from "lucide-react";
import { requireSession } from "@/lib/auth";
import { getMyPerformance } from "@/lib/data/rep-performance";
import { PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { cn } from "@/lib/utils";

type SP = Record<string, string | string[] | undefined>;
const one = (v: SP[string]) => (Array.isArray(v) ? v[0] : v);

function pad(n: number) {
  return String(n).padStart(2, "0");
}
function shiftDays(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

const PERIODS = [
  { key: "gun", label: "Bugün" },
  { key: "hafta", label: "Son 7 Gün" },
  { key: "ay", label: "Bu Ay" },
] as const;

export default async function RaporumPage({ searchParams }: { searchParams: Promise<SP> }) {
  const session = await requireSession();
  const sp = await searchParams;

  const today = new Date().toLocaleDateString("en-CA");
  const p = (one(sp.p) as "gun" | "hafta" | "ay") ?? "ay";
  const from = p === "gun" ? today : p === "hafta" ? shiftDays(today, -6) : `${today.slice(0, 7)}-01`;
  const to = today;

  const r = await getMyPerformance(session, from, to);
  const gelisOrani = r.randevu > 0 ? Math.round((r.gelen / r.randevu) * 100) : 0;

  const periodLabel = PERIODS.find((x) => x.key === p)?.label ?? "Bu Ay";

  return (
    <div>
      <PageHeader title="Raporum" subtitle={`${session.name} · ${periodLabel} performansın`} />

      {/* Dönem seçici */}
      <div className="mb-5 flex flex-wrap gap-2">
        {PERIODS.map((x) => (
          <Link
            key={x.key}
            href={`/raporum?p=${x.key}`}
            className={cn(
              "rounded-xl px-4 py-2 text-sm font-medium transition-colors",
              p === x.key
                ? "bg-brand-500 text-white shadow-sm"
                : "bg-white text-slate-600 shadow-sm ring-1 ring-slate-200/70 hover:bg-slate-50",
            )}
          >
            {x.label}
          </Link>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <StatCard label="Randevu" value={r.randevu} icon={CalendarClock} accent="brand" />
        <StatCard label="Operasyon" value={r.operasyon} icon={Scissors} accent="rose" />
        <StatCard label="Görüşme" value={r.gorusme} icon={MessageSquare} accent="amber" />
        <StatCard label="Gelen Hasta" value={r.gelen} icon={CheckCircle2} accent="emerald" hint={`Geliş %${gelisOrani}`} />
        <StatCard label="Kontrol / Seans" value={r.kontrol + r.seans} icon={Repeat2} accent="indigo" />
        <StatCard label="Açtığın Hasta" value={r.hasta} icon={UserPlus} accent="sky" />
      </div>

      <p className="mt-4 rounded-xl bg-slate-50 px-4 py-3 text-xs text-slate-500 ring-1 ring-slate-100">
        Ortak randevu/operasyonlar sana da sayılır: bir hastayı sen açtıysan ya da randevuyu sen yaptıysan,
        o randevu/operasyon senin sayına eklenir.
      </p>
    </div>
  );
}
