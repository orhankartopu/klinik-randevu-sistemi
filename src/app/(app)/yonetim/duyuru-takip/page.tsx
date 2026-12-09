import { requireAdmin } from "@/lib/auth";
import { getAnnouncementAckStatus } from "@/lib/data/announcements";
import { PageHeader } from "@/components/page-header";
import { CheckCircle2, XCircle, Users } from "lucide-react";

export const dynamic = "force-dynamic";

const ROLE_LABELS: Record<string, string> = {
  superadmin: "Süper Admin",
  admin: "Yönetici",
  temsilci: "Temsilci",
  vezne: "Vezne",
  hemsire: "Hemşire",
};

function fmt(d: Date | null): string {
  if (!d) return "";
  return new Date(d).toLocaleString("tr-TR", {
    timeZone: "Europe/Istanbul",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default async function DuyuruTakipPage() {
  await requireAdmin();
  const s = await getAnnouncementAckStatus();
  // TR temsilciler önce, sonra okuyanlar, sonra isim
  const rows = [...s.rows].sort((a, b) => {
    if (a.isTrRep !== b.isTrRep) return a.isTrRep ? -1 : 1;
    if (!!a.ackedAt !== !!b.ackedAt) return a.ackedAt ? -1 : 1;
    return a.name.localeCompare(b.name, "tr");
  });

  return (
    <div>
      <PageHeader
        title="Duyuru Takibi"
        subtitle="Op. Dr. Yasir Gözü — kontrol/seans :30 kuralı duyurusu. Kim okudu / kim okumadı."
      />

      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
          <div className="text-2xl font-extrabold text-brand-600">{s.trAcked}/{s.trTotal}</div>
          <div className="text-xs text-slate-500">TR temsilci onayı</div>
        </div>
        <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
          <div className="text-2xl font-extrabold text-emerald-600">{s.acked}/{s.total}</div>
          <div className="text-xs text-slate-500">Toplam onay</div>
        </div>
        <div className="col-span-2 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70 sm:col-span-1">
          <div className="text-2xl font-extrabold text-slate-700">{s.total - s.acked}</div>
          <div className="text-xs text-slate-500">Henüz okumayan</div>
        </div>
      </div>

      <div className="overflow-x-auto rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
        <table className="w-full min-w-[460px] text-sm">
          <thead>
            <tr className="border-b border-slate-100 text-left text-[11px] uppercase tracking-wide text-slate-400">
              <th className="px-4 py-3 font-semibold">Kullanıcı</th>
              <th className="px-3 py-3 font-semibold">Rol</th>
              <th className="px-3 py-3 text-right font-semibold">Durum</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-slate-50 last:border-0">
                <td className="px-4 py-3 font-medium text-slate-700">
                  {r.name}
                  {r.isTrRep && (
                    <span className="ml-1.5 rounded bg-brand-50 px-1.5 py-0.5 text-[10px] font-bold text-brand-600">TR</span>
                  )}
                </td>
                <td className="px-3 py-3 text-slate-500">{ROLE_LABELS[r.role] ?? r.role}</td>
                <td className="px-3 py-3 text-right">
                  {r.ackedAt ? (
                    <span className="inline-flex items-center gap-1.5 text-emerald-600">
                      <CheckCircle2 className="h-4 w-4" />
                      <span className="text-[12px] font-medium">{fmt(r.ackedAt)}</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-rose-500">
                      <XCircle className="h-4 w-4" />
                      <span className="text-[12px] font-medium">Okumadı</span>
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="mt-3 flex items-center gap-1.5 text-xs text-slate-400">
        <Users className="h-3.5 w-3.5" /> Yalnızca aktif kullanıcılar listelenir. Pencere{" "}
        {new Date(s.endsAt).toLocaleDateString("tr-TR", { day: "numeric", month: "long" })} tarihine kadar.
      </p>
    </div>
  );
}
