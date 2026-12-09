import Link from "next/link";
import {
  Users,
  UserPlus,
  CalendarClock,
  Inbox,
  BellRing,
  PhoneCall,
  ArrowRight,
  TrendingUp,
  Trophy,
  CalendarDays,
} from "lucide-react";
import { redirect } from "next/navigation";
import { requireSession } from "@/lib/auth";
import { getDashboardData } from "@/lib/data/dashboard";
import { getSystemHealth } from "@/lib/data/system-health";
import { getForecastMetrics, getFunnelStats } from "@/lib/data/forecast";
import { getActivityLog } from "@/lib/data/audit";
import { getCommandTasks } from "@/lib/data/command-center";
import { SystemDashboard } from "@/components/yonetim/system-dashboard";
import { CommandCenter } from "@/components/yonetim/command-center";
import { PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Donut } from "@/components/raporlar/donut";
import { cn, formatDate, formatDateTime } from "@/lib/utils";
import {
  APPOINTMENT_TYPE_LABELS,
  APPOINTMENT_TYPE_BADGE,
  APPOINTMENT_STATUS_DOT,
  CALL_TYPE_LABELS,
} from "@/lib/constants";

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requireSession();
  // Dashboard yalnızca yöneticiye açık; diğerleri Randevular'a yönlenir.
  if (session.role !== "admin" && session.role !== "superadmin") redirect("/randevular");
  // Süper admin: "Komuta Merkezi" komuta panosu (gerçek veri). ?klasik=1 → eski sistem panosu.
  if (session.role === "superadmin" || session.role === "admin") {
    const sp = await searchParams;
    const klasik = (Array.isArray(sp.klasik) ? sp.klasik[0] : sp.klasik) === "1";
    const [health, metrics, funnel, feed, tasks] = await Promise.all([
      getSystemHealth(),
      getForecastMetrics(),
      getFunnelStats(),
      getActivityLog({ limit: 8 }),
      getCommandTasks(),
    ]);
    if (klasik) return <SystemDashboard h={health} metrics={metrics} funnel={funnel} feed={feed} />;
    const dateLabel = new Date().toLocaleDateString("tr-TR", { day: "numeric", month: "long", weekday: "long" });
    return (
      <CommandCenter
        metrics={metrics} funnel={funnel} health={health} tasks={tasks}
        dateLabel={dateLabel}
      />
    );
  }
  const today = new Date().toLocaleDateString("en-CA");
  const d = await getDashboardData(session, today);

  const donutSegments = [
    { label: APPOINTMENT_TYPE_LABELS.randevu, value: d.byType.randevu, color: "#38bdf8" },
    { label: APPOINTMENT_TYPE_LABELS.kontrol, value: d.byType.kontrol, color: "#f59e0b" },
    { label: APPOINTMENT_TYPE_LABELS.seans, value: d.byType.seans, color: "#6366f1" },
    { label: APPOINTMENT_TYPE_LABELS.operasyon, value: d.byType.operasyon, color: "#f43f5e" },
  ];
  const repMax = Math.max(1, ...d.topReps.map((r) => r.c));

  return (
    <div>
      <PageHeader
        title={`Merhaba, ${session.name.split(" ")[0]} 👋`}
        subtitle={`Bugün ${formatDate(today)} · genel bakış`}
      />

      {/* KPI kartları */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Toplam Hasta" value={d.kpi.totalPatients.toLocaleString("tr-TR")} icon={Users} accent="brand" />
        <StatCard label="Bu Ay Yeni Hasta" value={d.kpi.monthNewPatients.toLocaleString("tr-TR")} icon={UserPlus} accent="emerald" />
        <StatCard label="Bu Ay Randevu" value={d.kpi.monthAppts.toLocaleString("tr-TR")} icon={CalendarClock} accent="sky" />
        <StatCard label="Yeni Talep" value={d.kpi.newInquiries.toLocaleString("tr-TR")} icon={Inbox} accent="amber" />
      </div>

      {/* Trend + Donut */}
      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-brand-500" />
              Aylık Randevu Trendi
              <span className="ml-1 text-xs font-normal text-slate-400">(son 6 ay)</span>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex h-52 items-end justify-between gap-3">
              {d.trend.map((t, i) => (
                <div key={i} className="flex flex-1 flex-col items-center gap-2">
                  <span className="text-xs font-semibold text-slate-600">
                    {t.count.toLocaleString("tr-TR")}
                  </span>
                  <div className="flex w-full items-end justify-center" style={{ height: "150px" }}>
                    <div
                      className="w-full max-w-[46px] rounded-t-lg bg-gradient-to-t from-brand-500 to-brand-400 transition-all"
                      style={{ height: `${Math.max(4, (t.count / d.trendMax) * 100)}%` }}
                    />
                  </div>
                  <span className="text-xs text-slate-400">{t.label}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              Randevu Tipi Dağılımı
              <span className="text-xs font-normal text-slate-400">(son 6 ay)</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="py-4">
            {d.typeTotal === 0 ? (
              <p className="py-10 text-center text-sm text-slate-400">Son 6 ayda randevu yok.</p>
            ) : (
              <Donut segments={donutSegments} size={170} thickness={22} />
            )}
          </CardContent>
        </Card>
      </div>

      {/* Temsilci performansı + Yaklaşan randevular */}
      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2">
              <Trophy className="h-4 w-4 text-amber-500" />
              Temsilci Performansı
              <span className="ml-1 text-xs font-normal text-slate-400">(bu ay yeni hasta)</span>
            </CardTitle>
            <Link href="/raporlar/temsilci" className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline">
              Detay <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </CardHeader>
          <CardContent className="pt-3">
            {d.topReps.length === 0 ? (
              <EmptyRow icon={Trophy} text="Bu ay kayıt yok." />
            ) : (
              <ul className="space-y-3">
                {d.topReps.map((r, i) => (
                  <li key={i} className="flex items-center gap-3">
                    <span className="w-28 shrink-0 truncate text-sm font-medium text-slate-700">
                      {r.name}
                    </span>
                    <div className="h-6 flex-1 overflow-hidden rounded-lg bg-slate-100">
                      <div
                        className="flex h-full items-center justify-end rounded-lg bg-gradient-to-r from-brand-400 to-brand-500 px-2 text-[11px] font-semibold text-white"
                        style={{ width: `${Math.max(12, (r.c / repMax) * 100)}%` }}
                      >
                        {r.c}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2">
              <CalendarDays className="h-4 w-4 text-sky-500" />
              Yaklaşan Randevular
            </CardTitle>
            <Link href="/randevular" className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline">
              Tümü <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </CardHeader>
          <CardContent className="pt-3">
            {d.upcomingAppts.length === 0 ? (
              <EmptyRow icon={CalendarDays} text="Yaklaşan randevu yok." />
            ) : (
              <ul className="divide-y divide-slate-100">
                {d.upcomingAppts.map((a) => (
                  <li key={a.id}>
                    <Link href={`/hastalar/${a.patientId}`} className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-2.5 hover:bg-slate-50/70">
                      <div className="w-14 shrink-0 text-center">
                        <p className="text-xs font-bold text-slate-700">{formatDate(a.date).slice(0, 5)}</p>
                        <p className="text-[11px] text-slate-400">{a.time}</p>
                      </div>
                      <span className={cn("h-8 w-1 shrink-0 rounded-full", APPOINTMENT_STATUS_DOT[a.status])} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-slate-700">{a.patientName}</p>
                        <p className="truncate text-xs text-slate-400">{a.doctorName ?? "-"} · {a.treatmentName ?? "-"}</p>
                      </div>
                      <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset", APPOINTMENT_TYPE_BADGE[a.type])}>
                        {APPOINTMENT_TYPE_LABELS[a.type]}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Hatırlatmalar + Tekrar Ara + Son Talepler */}
      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <BellRing className="h-4 w-4 text-teal-brand" /> Yaklaşan Hatırlatmalar
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-3">
            {d.reminderList.length === 0 ? (
              <EmptyRow icon={BellRing} text="Hatırlatma yok." />
            ) : (
              <ul className="space-y-2">
                {d.reminderList.map((r) => (
                  <li key={r.id} className="rounded-xl border border-slate-100 px-3 py-2.5">
                    <div className="flex items-center justify-between">
                      <p className="truncate text-sm font-medium text-slate-700">{r.patientName ?? "Genel"}</p>
                      <span className="shrink-0 text-xs text-slate-400">{formatDate(r.remindAt)}</span>
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-xs text-slate-500">{r.note}</p>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <PhoneCall className="h-4 w-4 text-brand-500" /> Tekrar Ara
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-3">
            {d.recallList.length === 0 ? (
              <EmptyRow icon={PhoneCall} text="Tekrar arama yok." />
            ) : (
              <ul className="space-y-2">
                {d.recallList.map((r) => (
                  <li key={r.id} className="rounded-xl border border-slate-100 px-3 py-2.5">
                    <div className="flex items-center justify-between">
                      <p className="truncate text-sm font-medium text-slate-700">{r.patientName ?? "-"}</p>
                      <span className="shrink-0 text-xs text-slate-400">{formatDate(r.recallAt)}</span>
                    </div>
                    {r.note && <p className="mt-0.5 line-clamp-2 text-xs text-slate-500">{r.note}</p>}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2">
              <Inbox className="h-4 w-4 text-amber-500" /> Son Talepler
            </CardTitle>
            <Link href="/mesajlar" className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline">
              Tümü <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </CardHeader>
          <CardContent className="pt-3">
            {d.inquiryList.length === 0 ? (
              <EmptyRow icon={Inbox} text="Talep yok." />
            ) : (
              <ul className="space-y-2">
                {d.inquiryList.map((m) => (
                  <li key={m.id} className="rounded-xl border border-slate-100 px-3 py-2.5">
                    <div className="flex items-center justify-between">
                      <p className="truncate text-sm font-medium text-slate-700">{m.fullName}</p>
                      <span className="shrink-0 text-xs text-slate-400">{formatDate(m.createdAt)}</span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-400">
                      {CALL_TYPE_LABELS[m.source] ?? m.source} · {m.phone ?? "-"}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function EmptyRow({ icon: Icon, text }: { icon: React.ComponentType<{ className?: string }>; text: string }) {
  return (
    <div className="flex flex-col items-center gap-2 py-8 text-center">
      <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
        <Icon className="h-5 w-5" />
      </div>
      <p className="text-sm text-slate-400">{text}</p>
    </div>
  );
}
