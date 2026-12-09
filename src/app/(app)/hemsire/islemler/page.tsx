import { ClipboardList, HeartPulse, Layers, Repeat2, Scissors } from "lucide-react";
import { requireHemsireOrAdmin } from "@/lib/auth";
import { getNurseQueueToday, getTodayGeldiPatients, getTodayLocalExams } from "@/lib/data/nurse-queue";
import { PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { NurseQueueClient } from "@/components/hemsire/nurse-queue-client";
import { HemsireTabs } from "@/components/hemsire/hemsire-tabs";
import { LocalExamDialog } from "@/components/hemsire/local-exam-dialog";

export default async function HemsireIslemlerPage() {
  await requireHemsireOrAdmin();
  const [rows, todayPatients, localExams] = await Promise.all([
    getNurseQueueToday(),
    getTodayGeldiPatients(),
    getTodayLocalExams(),
  ]);

  const operasyon = rows.filter((r) => r.type === "operasyon").length;
  const kontrol = rows.filter((r) => r.type === "kontrol").length;
  const seans = rows.filter((r) => r.type === "seans").length;

  return (
    <div>
      <PageHeader
        title="Hemşire İşlemleri"
        subtitle="Bugün gelen operasyon/kontrol/seans hastaları — her biri için bir sonraki işlem tarihini not düşün, çağrı merkezi bunu görüp randevuyu planlayacak."
      >
        <HemsireTabs active="bugun" />
      </PageHeader>

      <div className="my-5 space-y-3">
        <div className="flex sm:justify-end">
          <LocalExamDialog patients={todayPatients} />
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatCard label="Toplam" value={rows.length} icon={ClipboardList} accent="brand" />
          <StatCard label="Operasyon" value={operasyon} icon={Scissors} accent="rose" />
          <StatCard label="Kontrol" value={kontrol} icon={Repeat2} accent="indigo" />
          <StatCard label="Seans" value={seans} icon={Layers} accent="sky" />
        </div>
      </div>

      <NurseQueueClient rows={rows} />

      <div className="mt-8 space-y-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-500">
          <HeartPulse className="h-4 w-4 text-teal-600" />
          Bugün yapılan lokal muayeneler
          <span className="text-slate-400">({localExams.length})</span>
        </h3>
        {localExams.length === 0 ? (
          <p className="rounded-2xl bg-white p-6 text-center text-sm text-slate-400 shadow-sm ring-1 ring-slate-200/70">
            Bugün henüz lokal muayene eklenmedi.
          </p>
        ) : (
          <div className="space-y-2">
            {localExams.map((e) => (
              <div
                key={e.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-teal-100"
              >
                <div className="min-w-0">
                  <p className="truncate font-semibold text-slate-800">{e.patientName ?? "Hasta"}</p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                    <span className="rounded-full bg-teal-50 px-2 py-0.5 font-semibold text-teal-700 ring-1 ring-inset ring-teal-600/20">
                      Lokal muayene
                    </span>
                    <span>{e.time}</span>
                    {e.nurseName && <span>· {e.nurseName}</span>}
                    {e.note && <span className="text-slate-600">· {e.note}</span>}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
