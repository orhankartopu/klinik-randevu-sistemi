import { Users, MessagesSquare, CalendarClock, Filter, Radio } from "lucide-react";
import { requireAdmin } from "@/lib/auth";
import { getReportData, getFunnelData, getSourceData } from "@/lib/data/reports";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Donut } from "@/components/raporlar/donut";
import { Funnel } from "@/components/raporlar/funnel";
import { SourceBreakdown } from "@/components/raporlar/source-breakdown";
import { DateRange } from "@/components/raporlar/date-range";
import { ROLE_LABELS, APPOINTMENT_TYPE_LABELS } from "@/lib/constants";
import { formatDate } from "@/lib/utils";

type SP = Record<string, string | string[] | undefined>;

export default async function RaporlarPage({
  searchParams,
}: {
  searchParams: Promise<SP>;
}) {
  const session = await requireAdmin();
  const sp = await searchParams;

  const today = new Date();
  const past = new Date(today);
  past.setDate(past.getDate() - 29);
  const from =
    typeof sp.from === "string" ? sp.from : past.toLocaleDateString("en-CA");
  const to =
    typeof sp.to === "string" ? sp.to : today.toLocaleDateString("en-CA");

  const [data, funnel, sources] = await Promise.all([
    getReportData(session, { from, to }),
    getFunnelData(session, { from, to }),
    getSourceData(session, { from, to }),
  ]);

  const segments = [
    { label: APPOINTMENT_TYPE_LABELS.randevu, value: data.byType.randevu, color: "#38bdf8" },
    { label: APPOINTMENT_TYPE_LABELS.operasyon, value: data.byType.operasyon, color: "#f43f5e" },
    { label: APPOINTMENT_TYPE_LABELS.kontrol, value: data.byType.kontrol, color: "#f59e0b" },
    { label: APPOINTMENT_TYPE_LABELS.seans, value: data.byType.seans, color: "#6366f1" },
  ];

  const counts = [
    { label: "Hasta Sayısı", hint: "Kayıt olan hasta", value: data.patientCount, icon: Users, color: "text-brand-600" },
    { label: "Görüşme Sayısı", hint: "Yapılan görüşme", value: data.interviewCount, icon: MessagesSquare, color: "text-rose-500" },
    { label: "Randevu Sayısı", hint: "Toplam randevu (tüm durumlar)", value: data.appointmentCount, icon: CalendarClock, color: "text-emerald-600" },
  ];

  return (
    <div>
      <PageHeader
        title="Raporlar"
        subtitle={`${formatDate(from)} – ${formatDate(to)} · ${ROLE_LABELS[session.role]}`}
      >
        <DateRange from={from} to={to} />
      </PageHeader>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardContent className="divide-y divide-slate-100 p-0">
            {counts.map((c) => (
              <div
                key={c.label}
                className="flex items-center justify-between px-6 py-6"
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100">
                    <c.icon className="h-5 w-5 text-slate-500" />
                  </div>
                  <div>
                    <p className="text-sm font-medium text-slate-700">
                      {c.label}
                    </p>
                    <p className="text-xs text-slate-400">{c.hint}</p>
                  </div>
                </div>
                <span className={`text-3xl font-bold ${c.color}`}>
                  {c.value}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              Randevu Gelen Hasta
              <span className="text-xs font-normal text-slate-400">
                (gelen · tipe göre)
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent className="py-8">
            <Donut segments={segments} />
          </CardContent>
        </Card>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        {/* Dönüşüm hunisi */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Filter className="h-5 w-5 text-brand-500" />
              Dönüşüm Hunisi
              <span className="text-xs font-normal text-slate-400">
                (talep → operasyon)
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent className="py-6">
            <Funnel data={funnel} />
          </CardContent>
        </Card>

        {/* Kaynak analizi */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Radio className="h-5 w-5 text-brand-500" />
              Kaynak Analizi
              <span className="text-xs font-normal text-slate-400">
                (hasta ve operasyon dağılımı)
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent className="py-6">
            <SourceBreakdown rows={sources} />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
