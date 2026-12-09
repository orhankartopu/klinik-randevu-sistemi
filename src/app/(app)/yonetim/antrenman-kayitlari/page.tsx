import { notFound } from "next/navigation";
import { requireWriter } from "@/lib/auth";
import { SCENARIOS } from "@/lib/ai/training";
import { getTrainingRecords, isTrTemsilci } from "@/lib/data/training";
import { TrainingRecordsClient } from "@/components/yonetim/training-records-client";

// TR temsilcilerin herkeste ortak gorebilecegi ornek kayit sahibi (2026-08-06, kullanici karari).
const SHARED_EXAMPLE_USER = "Orhan Kartopu";

type SP = Record<string, string | string[] | undefined>;
const one = (v: SP[string]) => (Array.isArray(v) ? v[0] : v);

export default async function AntrenmanKayitlariPage({ searchParams }: { searchParams: Promise<SP> }) {
  const session = await requireWriter();
  const admin = session.role === "admin" || session.role === "superadmin";
  const trRep = !admin && (await isTrTemsilci(session));
  if (!admin && !trRep) notFound();

  const sp = await searchParams;
  const initialId = Number(one(sp.id)) || null;

  // TR temsilcileri KENDI kayitlarini + Orhan'in ortak ornegini gorur/acar -
  // diger temsilcilerin skoru/gecmisi sizmiyor (mahremiyet), 2026-08-06.
  const records = await getTrainingRecords(150, trRep ? [session.name, SHARED_EXAMPLE_USER] : undefined);
  const scenarios = SCENARIOS.map((s) => ({ key: s.key, label: s.label, emoji: s.emoji, desc: s.desc }));
  const subtitle = trRep
    ? `Kendi antrenmanların ve ${SHARED_EXAMPLE_USER}'nun örneği — konuşma geçmişi ve AI değerlendirmesi`
    : "Temsilcilerin Sanal Zorlu Hasta antrenmanları — konuşma geçmişi ve AI değerlendirmesi";

  return <TrainingRecordsClient records={records} scenarios={scenarios} initialId={initialId} subtitle={subtitle} />;
}
