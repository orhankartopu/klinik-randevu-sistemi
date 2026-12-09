import Link from "next/link";
import { ArrowLeft, UserPlus } from "lucide-react";
import { requireWriter } from "@/lib/auth";
import { getInsurances } from "@/lib/data/lookups";
import { Button } from "@/components/ui/button";
import { PatientForm } from "@/components/hastalar/patient-form";

type SP = Record<string, string | string[] | undefined>;
const one = (v: SP[string]) => (Array.isArray(v) ? v[0] : v);

export default async function HastaEklePage({
  searchParams,
}: {
  searchParams: Promise<SP>;
}) {
  await requireWriter();
  const insurances = await getInsurances();
  const sp = await searchParams;
  // Talepten ("İnfo") gelen ön-dolu bilgiler
  const initial = {
    fullName: one(sp.ad) ?? "",
    phone: one(sp.tel) ?? "",
    callType: one(sp.kaynak) ?? "",
    patientType: one(sp.tip) ?? "",
    note: one(sp.not) ?? "",
    inquiryId: one(sp.inq) ?? "",
  };

  return (
    <div className="mx-auto max-w-4xl">
      <div className="mb-4">
        <Button asChild variant="ghost" size="sm">
          <Link href="/hastalar">
            <ArrowLeft className="h-4 w-4" />
            Hastalar
          </Link>
        </Button>
      </div>

      <div className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
        <div className="flex items-center gap-3 bg-gradient-to-r from-rose-500 to-rose-400 px-6 py-5 text-white">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15">
            <UserPlus className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-semibold">Hasta Ekle</h1>
            <p className="text-sm text-white/80">Yeni hasta kaydı oluşturun</p>
          </div>
        </div>
        <div className="p-6">
          <PatientForm insurances={insurances} initial={initial} />
        </div>
      </div>
    </div>
  );
}
