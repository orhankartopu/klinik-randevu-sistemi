import Link from "next/link";
import { UserPlus, Pencil, Users as UsersIcon, AlertTriangle } from "lucide-react";
import { requireSession } from "@/lib/auth";
import { getPatients, getPatientCities } from "@/lib/data/patients";
import { getRepresentatives, getInsurances } from "@/lib/data/lookups";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PatientFilterBar } from "@/components/hastalar/filter-bar";
import { Pagination } from "@/components/pagination";
import { formatDateTime } from "@/lib/utils";
import { PATIENT_TYPE_LABELS, CALL_TYPE_LABELS } from "@/lib/constants";
import type { PatientType } from "@/lib/db/schema";

type SP = Record<string, string | string[] | undefined>;
const one = (v: SP[string]) => (Array.isArray(v) ? v[0] : v);
const num = (v: SP[string]) => {
  const s = one(v);
  return s ? Number(s) : undefined;
};

export default async function HastalarPage({
  searchParams,
}: {
  searchParams: Promise<SP>;
}) {
  const session = await requireSession();
  const sp = await searchParams;

  const filters = {
    q: one(sp.q),
    representativeId: num(sp.rep),
    city: one(sp.city),
    insuranceId: num(sp.insurance),
    patientType: one(sp.ptype) as PatientType | undefined,
    from: one(sp.from),
    to: one(sp.to),
    page: num(sp.page) ?? 1,
    pageSize: 50,
  };

  const [result, reps, cities, insurances] = await Promise.all([
    getPatients(session, filters),
    getRepresentatives(),
    getPatientCities(),
    getInsurances(),
  ]);

  const { rows, total, page, totalPages, pageSize } = result;

  return (
    <div>
      <PageHeader
        title="Hastalar"
        subtitle={`${total.toLocaleString("tr-TR")} kayıt`}
      >
        <Button asChild variant="teal">
          <Link href="/hastalar/ekle">
            <UserPlus className="h-4 w-4" />
            Hasta Ekle
          </Link>
        </Button>
      </PageHeader>

      <PatientFilterBar
        reps={reps.map((r) => ({ id: r.id, name: r.name }))}
        cities={cities}
        insurances={insurances.map((i) => ({ id: i.id, name: i.name }))}
      />

      <div className="rounded-2xl bg-white p-2 shadow-sm ring-1 ring-slate-200/70 sm:p-4">
        {rows.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-16 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
              <UsersIcon className="h-7 w-7" />
            </div>
            <p className="font-medium text-slate-600">Hasta bulunamadı</p>
            <p className="text-sm text-slate-400">Filtrelere uygun kayıt yok.</p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-[13px] font-bold uppercase tracking-wide text-slate-500">
                    <th className="px-3 py-3">Kayıt Tarihi</th>
                    <th className="px-3 py-3">Ad Soyad</th>
                    <th className="px-3 py-3">Telefon</th>
                    <th className="px-3 py-3">Şehir</th>
                    <th className="px-3 py-3">Kapatma Durum</th>
                    <th className="px-2 py-3 text-center" title="Randevu aldı mı?">Rnd</th>
                    <th className="px-3 py-3">Kaynak</th>
                    <th className="px-3 py-3">M. Temsilci</th>
                    <th className="px-3 py-3 text-right">İşlem</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                  {rows.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="whitespace-nowrap px-3 py-3 text-slate-500">
                        {formatDateTime(p.createdAt)}
                      </td>
                      <td className="px-3 py-3">
                        {p.attentionNote && (
                          <span
                            title={`DİKKAT: ${p.attentionNote}`}
                            className="dikkat-blink mr-1 inline-flex align-[-3px] cursor-help"
                            aria-label="Dikkat notu var"
                          >
                            <AlertTriangle className="h-4 w-4 text-rose-500" />
                          </span>
                        )}
                        <Link
                          href={`/hastalar/${p.id}`}
                          className="font-medium text-brand-600 hover:underline"
                        >
                          {p.fullName}
                        </Link>
                        {p.patientType === "yabanci" && (
                          <Badge variant="amber" className="ml-2">
                            {PATIENT_TYPE_LABELS.yabanci}
                          </Badge>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-slate-600">
                        {p.phone || "-"}
                      </td>
                      <td className="px-3 py-3 text-slate-500">{p.city ?? "-"}</td>
                      <td className="px-3 py-3 text-slate-500">
                        {p.closeStatus ?? "-"}
                      </td>
                      <td className="px-2 py-3 text-center">
                        <span
                          title={p.hasAppointment ? "Randevu aldı" : "Randevu almadı"}
                          className={`inline-block h-4 w-4 rounded ${p.hasAppointment ? "bg-emerald-500" : "bg-rose-500"}`}
                        />
                      </td>
                      <td className="px-3 py-3 text-slate-500">
                        {CALL_TYPE_LABELS[p.callType] ?? p.callType}
                      </td>
                      <td className="px-3 py-3 text-slate-600">
                        {p.repName ?? "-"}
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex justify-end">
                          <Link
                            href={`/hastalar/${p.id}`}
                            className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-400 text-white transition-transform hover:scale-105"
                            title="Detay"
                          >
                            <Pencil className="h-4 w-4" />
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              page={page}
              totalPages={totalPages}
              total={total}
              pageSize={pageSize}
            />
          </>
        )}
      </div>
    </div>
  );
}
