import { Construction } from "lucide-react";
import { PageHeader } from "@/components/page-header";

export function ComingSoon({
  title,
  note = "Bu ekran yakında eklenecek.",
}: {
  title: string;
  note?: string;
}) {
  return (
    <div>
      <PageHeader title={title} />
      <div className="flex flex-col items-center justify-center gap-3 rounded-2xl bg-white py-20 text-center shadow-sm ring-1 ring-slate-200/70">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
          <Construction className="h-7 w-7" />
        </div>
        <p className="text-sm text-slate-500">{note}</p>
      </div>
    </div>
  );
}
