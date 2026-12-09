import { requireAdmin } from "@/lib/auth";
import {
  getTreatments,
  getDoctors,
  getTreatmentCombos,
} from "@/lib/data/lookups";
import { PageHeader } from "@/components/page-header";
import { TreatmentRules } from "@/components/yonetim/treatment-rules";
import { TreatmentCombos } from "@/components/yonetim/treatment-combos";

export default async function TedaviKurallariPage() {
  await requireAdmin();
  const [treatments, doctors, combos] = await Promise.all([
    getTreatments(),
    getDoctors(),
    getTreatmentCombos(),
  ]);

  return (
    <div>
      <PageHeader
        title="Tedavi Kuralları"
        subtitle="Her tedavi için randevu boşluğu (dk) ve özel not/uyarı tanımlayın"
      />
      <div className="mb-4 rounded-xl bg-brand-50 px-4 py-3 text-sm text-brand-700 ring-1 ring-brand-100">
        <strong>Randevu Boşluğu:</strong> bu tedavi için randevu alındığında, sonrasında
        bu kadar dakika başka randevu için boşluk bırakılması gerektiğini belirtir
        (ör. Hidradenitis → 20 dk). <strong>Not/Uyarı:</strong> randevu eklerken
        gösterilecek serbest metin.
      </div>
      <TreatmentRules
        treatments={treatments.map((t) => ({
          id: t.id,
          name: t.name,
          bufferMinutes: t.bufferMinutes,
          ruleNote: t.ruleNote,
          isActive: t.isActive,
        }))}
      />

      <div className="mt-10">
        <PageHeader
          title="Kombinasyon Süre Kuralları"
          subtitle="Doktor + tedavi + işlem tipine göre işlem süresi (dk). Boş bırakılan alan 'hepsi' anlamına gelir."
        />
        <div className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800 ring-1 ring-amber-100">
          Örnekler: <strong>Yasir hoca · Hidradenit · Randevu → 20 dk</strong>;{" "}
          <strong>Doktor B · (tüm tedaviler) · Randevu → 25 dk</strong>;{" "}
          <strong>Doktor B · Genital Siğil · Operasyon → 25 dk</strong>. Muayene için işlem tipini
          &quot;Randevu&quot; seçebilirsiniz. En çok alanı eşleşen kural uygulanır; randevu eklerken süre/uyarı gösterilir.
        </div>
        <TreatmentCombos
          doctors={doctors.map((d) => ({ id: d.id, name: d.name }))}
          treatments={treatments.map((t) => ({ id: t.id, name: t.name }))}
          combos={combos}
        />
      </div>
    </div>
  );
}
