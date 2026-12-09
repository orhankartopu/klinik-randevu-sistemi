import { Activity, Scissors, Stethoscope, Layers, CheckCircle2, HeartPulse } from "lucide-react";
import { requireAdmin } from "@/lib/auth";
import { getNursePerformance } from "@/lib/data/nurse-queue";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DateRange } from "@/components/raporlar/date-range";
import { formatDate } from "@/lib/utils";

export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;

export default async function HemsirePerformansPage({
  searchParams,
}: {
  searchParams: Promise<SP>;
}) {
  await requireAdmin();
  const sp = await searchParams;

  const today = new Date();
  const past = new Date(today);
  past.setDate(past.getDate() - 29);
  const from = typeof sp.from === "string" ? sp.from : past.toLocaleDateString("en-CA");
  const to = typeof sp.to === "string" ? sp.to : today.toLocaleDateString("en-CA");

  const rows = await getNursePerformance({ from, to });
  const max = Math.max(1, ...rows.map((r) => r.total));

  return (
    <div>
      <PageHeader
        title="Hemşire Performansı"
        subtitle="Seçili tarih aralığında hangi hemşire kaç işleme not girdi — Hemşire İşlemleri ekranındaki kayıtlara göre."
      />

      <div className="mb-4">
        <DateRange from={from} to={to} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-brand-500" /> Hemşire Başına İşlem Sayısı
            <span className="ml-1 text-xs font-normal text-slate-400">
              ({formatDate(from)} – {formatDate(to)})
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-3">
          {rows.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-400">Bu tarih aralığında kayıt yok.</p>
          ) : (
            <ul className="space-y-4">
              {rows.map((r) => (
                <li key={r.nurseId}>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-700">{r.nurseName}</span>
                    <span className="text-xs text-slate-400">
                      <span className="inline-flex items-center gap-1"><Scissors className="h-3 w-3" />{r.operasyon}</span>{" "}
                      <span className="inline-flex items-center gap-1"><Stethoscope className="h-3 w-3" />{r.kontrol}</span>{" "}
                      <span className="inline-flex items-center gap-1"><Layers className="h-3 w-3" />{r.seans}</span>{" "}
                      <span className="inline-flex items-center gap-1 text-teal-500"><HeartPulse className="h-3 w-3" />{r.lokalMuayene} lokal</span>{" "}
                      <span className="inline-flex items-center gap-1 text-emerald-500"><CheckCircle2 className="h-3 w-3" />{r.kontrolBitti} bitti</span>
                    </span>
                  </div>
                  <div className="h-6 overflow-hidden rounded-lg bg-slate-100">
                    <div
                      className="flex h-full items-center justify-end rounded-lg bg-gradient-to-r from-brand-400 to-brand-500 px-2 text-[11px] font-semibold text-white"
                      style={{ width: `${Math.max(10, (r.total / max) * 100)}%` }}
                    >
                      {r.total}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
