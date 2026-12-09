import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSession } from "@/lib/auth";
import { canViewDupReport } from "@/lib/constants";
import { getDuplicateReport } from "@/lib/data/duplicates-report";
import { getDuplicatePatients, getDuplicateGroupCount } from "@/lib/data/duplicates";
import { PageHeader } from "@/components/page-header";
import { DupExplorer } from "@/components/yonetim/dup-explorer";
import { DuplicatesClient } from "@/components/yonetim/duplicates-client";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;
const PER_PAGE = 40;

/** İki mükerrer ekranı tek sayfada, URL tabanlı sekmelerle (?tab=takip|birlestir).
 *  Takip/Rapor: superadmin + Temsilci J + Vezne B. Birleştir: yalnız superadmin. */
export default async function MukerrerPage({ searchParams }: { searchParams: Promise<SP> }) {
  const session = await requireSession();
  if (!canViewDupReport(session.role, session.id)) notFound();
  const isSuper = session.role === "superadmin" || session.role === "admin";

  const sp = await searchParams;
  const wantTab = typeof sp.tab === "string" ? sp.tab : "takip";
  const activeTab = wantTab === "birlestir" && isSuper ? "birlestir" : "takip";

  return (
    <div>
      <PageHeader
        title="Mükerrer"
        subtitle="Aynı telefonun ikinci kez kaydı — Takip: birikeni izle · Birleştir: mevcut çiftleri tek kayıtta topla."
      />

      {/* Sekmeler (URL tabanlı) */}
      <div className="mb-5 flex gap-1 border-b border-slate-200">
        <TabLink href="?tab=takip" active={activeTab === "takip"} label="Takip / Rapor" />
        {isSuper && (
          <TabLink href="?tab=birlestir" active={activeTab === "birlestir"} label="Birleştir" />
        )}
      </div>

      {activeTab === "birlestir" && isSuper ? (
        <MergePanel page={Math.max(1, Number(typeof sp.page === "string" ? sp.page : 1) || 1)} />
      ) : (
        <ReportPanel />
      )}
    </div>
  );
}

function TabLink({ href, active, label }: { href: string; active: boolean; label: string }) {
  return (
    <Link
      href={href}
      className={cn(
        "-mb-px rounded-t-lg border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors",
        active
          ? "border-brand-500 text-brand-600"
          : "border-transparent text-slate-500 hover:text-slate-700",
      )}
    >
      {label}
    </Link>
  );
}

/* --- Takip / Rapor paneli (eski mukerrer-takip içeriği) --- */
async function ReportPanel() {
  const { summary, daily, perRep, detail } = await getDuplicateReport();
  const maxBar = Math.max(1, ...daily.map((d) => d.dup));
  return (
    <div>
      <div className="mb-4 text-xs text-slate-500">
        Artık yeni mükerrer AÇILAMAZ (sert blok). Bu liste 27 Tem 2026&apos;dan bugüne birikeni gösterir; her yeni deneme anında bildirilir.
      </div>

      {/* Özet kartları */}
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {[
          { n: summary.newTotal, l: "Yeni açılan hasta", r: false },
          { n: summary.dupTotal, l: "Mükerrer açılmış", r: true },
          { n: `%${summary.pct}`, l: "Mükerrer oranı", r: true },
          { n: `${summary.daysWith}/${summary.nDays}`, l: "Mükerrer olan gün", r: false },
          { n: summary.maxDayN, l: `En çok · ${summary.maxDay}`, r: false },
        ].map((c, i) => (
          <div key={i} className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
            <div className={cn("text-2xl font-extrabold tracking-tight", c.r ? "text-rose-600" : "text-slate-800")}>{c.n}</div>
            <div className="mt-1 text-xs text-slate-500">{c.l}</div>
          </div>
        ))}
      </div>

      {/* Günlük dağılım grafiği */}
      <div className="mb-5 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70">
        <h3 className="mb-3 text-sm font-semibold text-slate-800">Günlük dağılım <span className="font-normal text-slate-400">(kırmızı = 3+)</span></h3>
        <div className="flex h-32 items-end gap-[3px] overflow-x-auto">
          {daily.map((d) => (
            <div key={d.gun} title={`${d.gun} · ${d.dup} mükerrer / ${d.tot} kayıt`} className="flex min-w-[9px] flex-1 flex-col items-center justify-end">
              <div
                className={cn("w-[70%] rounded-t", d.dup === 0 ? "bg-slate-200" : d.dup >= 3 ? "bg-rose-500" : "bg-amber-500")}
                style={{ height: `${Math.max(2, (d.dup / maxBar) * 100)}%` }}
              />
              <span className="mt-0.5 h-3 text-[9px] text-slate-400">{d.dup || ""}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Temsilciye tıkla → sadece onun kayıtları */}
      <div className="mb-5">
        <DupExplorer perRep={perRep} detail={detail} />
      </div>

      {/* Gün gün — katlanmış, isteyen açar */}
      <details className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70">
        <summary className="cursor-pointer text-sm font-semibold text-slate-800">Gün gün döküm ({summary.daysWith} gün mükerrer)</summary>
        <div className="mt-3 max-h-72 overflow-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-white">
              <tr className="border-b-2 border-slate-100 text-left text-[11px] uppercase tracking-wide text-slate-400">
                <th className="px-2 py-2">Tarih</th>
                <th className="px-2 py-2 text-right">Açılan</th>
                <th className="px-2 py-2 text-right">Mük.</th>
              </tr>
            </thead>
            <tbody>
              {daily.map((d) => (
                <tr key={d.gun} className={cn("border-b border-slate-100", d.dup > 0 && "bg-amber-50/60")}>
                  <td className="px-2 py-2 text-slate-600">{d.gun}</td>
                  <td className="px-2 py-2 text-right tabular-nums text-slate-500">{d.tot}</td>
                  <td className="px-2 py-2 text-right font-semibold tabular-nums text-slate-800">{d.dup || "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

/* --- Birleştir paneli (eski mukerrer-hastalar içeriği) --- */
async function MergePanel({ page }: { page: number }) {
  const offset = (page - 1) * PER_PAGE;
  const [groups, total] = await Promise.all([
    getDuplicatePatients(PER_PAGE, offset),
    getDuplicateGroupCount(),
  ]);
  const totalPages = Math.max(1, Math.ceil(total / PER_PAGE));
  return (
    <div>
      <div className="mb-4 text-xs text-slate-500">
        Aynı telefona sahip birden çok kayıt — birini ana kayıt seç, geçmişi birleştir.
      </div>
      <DuplicatesClient groups={groups} total={total} page={page} totalPages={totalPages} />
    </div>
  );
}
