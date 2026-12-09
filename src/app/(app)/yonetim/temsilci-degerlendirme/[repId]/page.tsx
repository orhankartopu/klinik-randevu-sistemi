import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireAdmin } from "@/lib/auth";
import { getRepEval } from "@/lib/data/rep-eval";
import { getActiveCoaching } from "@/lib/data/coaching";
import { Button } from "@/components/ui/button";
import { RepEvalDetail } from "@/components/yonetim/rep-eval-detail";
import { CoachingCard } from "@/components/yonetim/coaching-card";

export default async function RepKarnePage({
  params,
}: {
  params: Promise<{ repId: string }>;
}) {
  await requireAdmin(); // yönetici + süper admin

  const { repId } = await params;
  const row = await getRepEval(Number(repId));
  if (!row) notFound();
  const coaching = await getActiveCoaching(Number(repId));

  return (
    <div>
      <div className="mb-4">
        <Button asChild variant="ghost" size="sm">
          <Link href="/yonetim/temsilci-degerlendirme">
            <ArrowLeft className="h-4 w-4" /> Tüm temsilciler
          </Link>
        </Button>
      </div>
      <h1 className="mb-1 text-2xl font-bold text-slate-800">{row.repName} — Karne</h1>
      <p className="mb-5 text-sm text-slate-400">Son 2 ayın AI çağrı analizi · Deneysel</p>
      <div className="mb-5">
        <CoachingCard repId={Number(repId)} initial={coaching} />
      </div>
      <RepEvalDetail row={row} />
    </div>
  );
}
