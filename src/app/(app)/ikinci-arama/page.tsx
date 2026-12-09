import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSession } from "@/lib/auth";
import { isAdmin, canUseSecondCall } from "@/lib/constants";
import { getSecondCallQueue, getSecondCallLog, secondCallResultLabel } from "@/lib/data/second-call";
import { PageHeader } from "@/components/page-header";
import { SecondCallClient } from "@/components/ikinci-arama/second-call-client";
import { PhoneOutgoing } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function IkinciAramaPage() {
  const session = await requireSession();
  const canUse = canUseSecondCall(session.id); // Temsilci B/Temsilci A/Temsilci C/Temsilci D — arama yapar
  const admin = isAdmin(session.role); // yönetici + süperadmin — logu görür
  if (!canUse && !admin) notFound();

  const [queue, log] = await Promise.all([
    canUse ? getSecondCallQueue() : Promise.resolve(null),
    admin ? getSecondCallLog() : Promise.resolve(null),
  ]);

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="2. Arama"
        subtitle={
          canUse
            ? `Randevu almamış / ulaşılamamış Türk hastalar (son 7 gün) · ${queue?.total ?? 0} kişi`
            : "Türk çağrı merkezi 2. arama takibi"
        }
      />

      {/* Yönetici / süperadmin: kim kaç kişi aradı */}
      {admin && log && (
        <div className="mb-5 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
          <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-800">
            <PhoneOutgoing className="h-4 w-4 text-brand-600" /> 2. Arama Logu — kim kaç kişi aradı
          </div>
          {log.stats.length === 0 ? (
            <p className="text-sm text-slate-400">Henüz 2. arama yapılmadı.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-[12px] font-bold uppercase tracking-wide text-slate-500">
                    <th className="px-3 py-2">Temsilci</th>
                    <th className="px-3 py-2 text-right">Bugün</th>
                    <th className="px-3 py-2 text-right">Bu hafta</th>
                    <th className="px-3 py-2 text-right">Toplam</th>
                    <th className="px-3 py-2 text-right">Randevu</th>
                    <th className="px-3 py-2 text-right">Ulaşıldı</th>
                    <th className="px-3 py-2 text-right">Ulaşılamadı</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                  {log.stats.map((s) => (
                    <tr key={s.repName} className="hover:bg-slate-50/70">
                      <td className="px-3 py-2">{s.repName}</td>
                      <td className="px-3 py-2 text-right tabular-nums font-bold text-brand-600">{s.bugun}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{s.hafta}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{s.toplam}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-emerald-600">{s.randevu}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-sky-600">{s.ulasildi}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-slate-500">{s.ulasilamadi}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {log.recent.length > 0 && (
            <details className="mt-3">
              <summary className="cursor-pointer text-xs font-semibold text-slate-500 hover:text-slate-700">
                Son hareketler ({log.recent.length})
              </summary>
              <div className="mt-2 max-h-64 overflow-auto rounded-lg border border-slate-100">
                <table className="w-full text-[13px]">
                  <tbody className="divide-y divide-slate-100">
                    {log.recent.map((it) => (
                      <tr key={it.id}>
                        <td className="px-3 py-1.5 text-slate-500 whitespace-nowrap">{it.at}</td>
                        <td className="px-3 py-1.5 font-medium text-slate-700">{it.repName}</td>
                        <td className="px-3 py-1.5">
                          <Link href={`/hastalar/${it.patientId}`} className="font-medium text-brand-600 hover:underline">
                            {it.patientName ?? `#${it.patientId}`}
                          </Link>
                        </td>
                        <td className="px-3 py-1.5 text-right text-slate-500">{secondCallResultLabel(it.result)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}
        </div>
      )}

      {/* Arama kuyruğu — yalnız TR çağrı merkezi ekibi (4 kişi) */}
      {canUse && queue ? (
        <SecondCallClient rows={queue.rows} />
      ) : admin ? (
        <p className="text-sm text-slate-400">
          Arama kuyruğu yalnız Türk çağrı merkezi temsilcilerine (Temsilci B, Temsilci A, Temsilci C, Temsilci D) gösterilir. Bu ekran size yalnız logu gösterir.
        </p>
      ) : null}
    </div>
  );
}
