import { notFound } from "next/navigation";
import { requireWriter } from "@/lib/auth";
import { SCENARIOS } from "@/lib/ai/training";
import { getRecentTraining, canAccessTrainingGym } from "@/lib/data/training";
import { PageHeader } from "@/components/page-header";
import { TrainingClient } from "@/components/yonetim/training-client";

export default async function AntrenmanPage() {
  const session = await requireWriter();
  // Erken erişim: süperadmin + isimle eklenenler + TR segmentine atanmış temsilciler
  if (!(await canAccessTrainingGym(session))) notFound();

  const recent = await getRecentTraining(25);
  const scenarios = SCENARIOS.map((s) => ({ key: s.key, label: s.label, emoji: s.emoji, desc: s.desc }));

  return (
    <div>
      <PageHeader
        title="Antrenman Salonu — Sanal Zorlu Hasta"
        subtitle="Gerçek itiraz desenleriyle AI hastaya karşı prova yap, AI hakem seni puanlasın · Deneysel (Lab)"
      />
      <TrainingClient scenarios={scenarios} recent={recent} />
    </div>
  );
}
