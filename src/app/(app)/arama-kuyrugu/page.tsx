import Link from "next/link";
import { requireWriter } from "@/lib/auth";
import { getConfirmationQueue, getWinbackQueue } from "@/lib/data/call-queue";
import { PageHeader } from "@/components/page-header";
import { QueueClient } from "@/components/arama-kuyrugu/queue-client";
import { WinbackClient } from "@/components/arama-kuyrugu/winback-client";

export const dynamic = "force-dynamic";

function Tab({ href, active, label }: { href: string; active: boolean; label: string }) {
  return (
    <Link href={href} className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors ${active ? "bg-brand-600 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}>
      {label}
    </Link>
  );
}

export default async function AramaKuyruguPage({ searchParams }: { searchParams: Promise<{ t?: string }> }) {
  await requireWriter();
  const { t } = await searchParams;
  const tab = t === "geri" ? "geri" : "teyit";
  const [teyit, geri] = await Promise.all([getConfirmationQueue(), getWinbackQueue()]);

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Arama Kuyruğu" subtitle="Temsilci arama önceliklendirme" />
      <div className="mt-2 flex gap-2">
        <Tab href="/arama-kuyrugu?t=teyit" active={tab === "teyit"} label={`Teyit (${teyit.total})`} />
        <Tab href="/arama-kuyrugu?t=geri" active={tab === "geri"} label={`Geri Kazanım (${geri.total})`} />
      </div>
      {tab === "teyit" ? <QueueClient rows={teyit.rows} /> : <WinbackClient rows={geri.rows} />}
    </div>
  );
}
