import { Wallet, Info } from "lucide-react";
import { getCurrentExamFees, getPriceScript, examFeeTextFor, renderScript } from "@/lib/data/pricing";

/** Temsilcinin hastayla konuşurken göreceği GÜNCEL muayene ücreti + standart script. */
export async function PriceInfoCard({ patientType }: { patientType: string | null }) {
  const [fees, script] = await Promise.all([getCurrentExamFees(), getPriceScript()]);
  const feeText = examFeeTextFor(patientType, fees);
  const isForeign = patientType === "yabanci";

  return (
    <div className="mb-4 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-emerald-200/70">
      <div className="flex items-center gap-3 bg-gradient-to-r from-emerald-600 to-emerald-500 px-4 py-2.5 text-white">
        <Wallet className="h-5 w-5" />
        <span className="text-sm font-semibold">Muayene Ücreti {isForeign ? "· Yurtdışı Hasta" : ""}</span>
        <span className="ml-auto text-lg font-bold tabular-nums">{feeText}</span>
      </div>
      <div className="flex items-start gap-2 px-4 py-3 text-sm text-slate-600">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
        <div>
          <p>{renderScript(script, feeText)}</p>
          {isForeign && (
            <p className="mt-1 text-xs text-slate-400">Rus, Arap ve İngiliz hastalar <b>USD</b>; diğer yabancı hastalar <b>EUR</b> öder.</p>
          )}
        </div>
      </div>
    </div>
  );
}
