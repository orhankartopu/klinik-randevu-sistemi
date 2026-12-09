import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { getOutOfShiftLogs } from "@/lib/data/shift-logs";
import { PageHeader } from "@/components/page-header";
import { formatDateTime } from "@/lib/utils";

const ACTION_LABEL: Record<string, string> = {
  randevu_ekle: "Randevu ekledi",
  randevu_sil: "Randevu sildi",
  durum_degistir: "Durum değiştirdi",
  hasta_ekle: "Hasta ekledi",
  hasta_duzenle: "Hasta düzenledi",
  gorusme_ekle: "Görüşme ekledi",
  gorusme_sil: "Görüşme sildi",
  tekrar_ara_ekle: "Tekrar ara ekledi",
  tekrar_ara_sil: "Tekrar ara sildi",
  hatirlatma_ekle: "Hatırlatma ekledi",
};

export default async function NobetLoglariPage() {
  const session = await requireAdmin();
  if (session.role !== "superadmin" && session.role !== "admin") notFound(); // yalnızca süper admin

  const rows = await getOutOfShiftLogs(30);

  return (
    <div>
      <PageHeader
        title="Vardiya Dışı İşlem Kayıtları"
        subtitle="Kendi nöbeti olmadığı halde işlem yapan temsilcilerin son 30 günlük denetim kaydı"
      />

      <div className="overflow-x-auto rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
        <table className="w-full min-w-[820px] text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-[12px] font-bold uppercase text-slate-500">
              <th className="px-3 py-2.5">Zaman</th>
              <th className="px-3 py-2.5">Temsilci</th>
              <th className="px-3 py-2.5">İşlem</th>
              <th className="px-3 py-2.5">Hasta</th>
              <th className="px-3 py-2.5">Vardiya Dışı Nedeni</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-10 text-center text-slate-400">
                  Son 30 günde vardiya dışı işlem kaydı yok.
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50/60">
                  <td className="whitespace-nowrap px-3 py-2 text-slate-500">{formatDateTime(r.createdAt)}</td>
                  <td className="px-3 py-2 font-semibold text-brand-600">{r.userName ?? "-"}</td>
                  <td className="px-3 py-2 text-slate-700">
                    <span className="font-medium">{ACTION_LABEL[r.action] ?? r.action}</span>
                    {r.detail && <span className="block text-[11px] text-slate-400">{r.detail}</span>}
                  </td>
                  <td className="px-3 py-2 text-slate-600">
                    {r.patientId ? (
                      <Link href={`/hastalar/${r.patientId}`} className="hover:text-brand-600 hover:underline">
                        {r.patientName ?? `#${r.patientId}`}
                      </Link>
                    ) : "-"}
                  </td>
                  <td className="max-w-[280px] px-3 py-2 text-slate-600">{r.reason ?? <span className="italic text-slate-300">—</span>}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
