"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ShieldAlert, RefreshCw, ChevronRight, ArrowLeft, Bot } from "lucide-react";
import { cn } from "@/lib/utils";
import { runAbuseAuditNow } from "@/lib/actions/abuse-audit";

type Rep = { userId: number | null; name: string; risk: number; note: string; flags: number };
type Finding = {
  id: number; category: string; severity: number; userId: number | null;
  repName: string; subject: string; detail: string; eventAt: string | null;
};
type Snapshot = {
  runId: string | null; runAt: string | null; windowDays: number;
  flagsTotal: number; aiSummary: string; reps: Rep[]; findings: Finding[];
};

const CAT_LABEL: Record<string, string> = {
  sahte_isim: "Sahte/placeholder isim",
  placeholder_rename: "Placeholder açıp düzeltme",
  telefon_degisimi: "Telefon düzenleyip atlatma",
  kredi_capma: "Kredi/sahiplik çalma",
  durum_oynatma: "Durum ileri-geri (no-show)",
  hizli_sil: "Kayıt/randevu silme",
  impersonate: "Impersonate",
};
const catLabel = (c: string) => CAT_LABEL[c] ?? c;

function riskCls(r: number) {
  return r >= 70 ? "bg-rose-500 text-white" : r >= 40 ? "bg-amber-500 text-white" : "bg-slate-200 text-slate-700";
}
function sevCls(s: number) {
  return s >= 4 ? "bg-rose-50 text-rose-600 ring-rose-200" : s >= 3 ? "bg-amber-50 text-amber-700 ring-amber-200" : "bg-slate-50 text-slate-500 ring-slate-200";
}

export function AbuseAuditClient({ snapshot }: { snapshot: Snapshot }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [sel, setSel] = useState<string | null>(null);

  const runNow = () =>
    start(async () => {
      const res = await runAbuseAuditNow();
      if (res?.error) toast.error(res.error);
      else {
        toast.success(`Denetim tamam — ${res.flags ?? 0} bulgu.`);
        setSel(null);
        router.refresh();
      }
    });

  const rows = sel ? snapshot.findings.filter((f) => f.repName === sel) : [];
  const runAt = snapshot.runAt ? new Date(snapshot.runAt).toLocaleString("tr-TR", { dateStyle: "medium", timeStyle: "short" }) : "hiç";

  return (
    <div>
      {/* Üst şerit */}
      <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
          <ShieldAlert className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-slate-800">Son denetim: {runAt}</div>
          <div className="text-xs text-slate-500">Pencere: son {snapshot.windowDays} gün · {snapshot.flagsTotal} bulgu · {snapshot.reps.length} temsilci</div>
        </div>
        <button
          type="button" onClick={runNow} disabled={pending}
          className="inline-flex items-center gap-2 rounded-xl bg-brand-500 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-brand-600 disabled:opacity-60"
        >
          <RefreshCw className={cn("h-4 w-4", pending && "animate-spin")} /> {pending ? "Deneniyor..." : "Şimdi Denetle"}
        </button>
      </div>

      {/* AI özeti */}
      {snapshot.aiSummary && (
        <div className="mb-5 rounded-2xl bg-brand-50/60 p-4 text-sm text-slate-700 ring-1 ring-brand-200/60">
          <div className="mb-1 flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-brand-700">
            <Bot className="h-4 w-4" /> AI Değerlendirmesi
          </div>
          <p className="whitespace-pre-wrap leading-relaxed">{snapshot.aiSummary}</p>
        </div>
      )}

      {snapshot.reps.length === 0 ? (
        <div className="rounded-2xl bg-white p-10 text-center shadow-sm ring-1 ring-slate-200/70">
          <p className="text-sm text-slate-400">Henüz denetim çalışmadı ya da şüpheli aktivite bulunmadı. "Şimdi Denetle" ile başlatabilirsin.</p>
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-3">
          {/* Temsilci risk listesi */}
          <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70">
            <h3 className="mb-3 text-sm font-semibold text-slate-800">Riskli temsilciler <span className="font-normal text-slate-400">— isme tıkla</span></h3>
            <ul className="space-y-1.5">
              {snapshot.reps.map((r) => {
                const active = sel === r.name;
                return (
                  <li key={r.name}>
                    <button
                      type="button" onClick={() => setSel(active ? null : r.name)}
                      className={cn("flex w-full items-center gap-2 rounded-xl border px-3 py-2.5 text-left transition-colors",
                        active ? "border-brand-300 bg-brand-50" : "border-slate-100 hover:bg-slate-50")}
                    >
                      <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-sm font-bold tabular-nums", riskCls(r.risk))}>{r.risk}</span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium text-slate-700">{r.name}</div>
                        <div className="truncate text-[11px] text-slate-400">{r.flags} bulgu{r.note ? ` · ${r.note}` : ""}</div>
                      </div>
                      <ChevronRight className={cn("h-4 w-4 shrink-0", active ? "text-brand-500" : "text-slate-300")} />
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Seçili temsilcinin bulguları */}
          <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70 lg:col-span-2">
            {!sel ? (
              <div className="flex h-full min-h-[200px] flex-col items-center justify-center gap-2 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400"><ShieldAlert className="h-6 w-6" /></div>
                <p className="text-sm text-slate-400">Soldan bir temsilciye tıkla — sadece onun şüpheli hareketleri burada listelenir.</p>
              </div>
            ) : (
              <>
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-800">{sel} — <span className="text-rose-600">{rows.length}</span> bulgu</h3>
                  <button type="button" onClick={() => setSel(null)} className="flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-slate-600"><ArrowLeft className="h-3.5 w-3.5" /> Tümü</button>
                </div>
                <div className="max-h-[520px] space-y-2 overflow-auto">
                  {rows.map((f) => (
                    <div key={f.id} className="rounded-xl border border-slate-100 p-3">
                      <div className="mb-1 flex items-center gap-2">
                        <span className={cn("rounded-md px-2 py-0.5 text-[11px] font-semibold ring-1", sevCls(f.severity))}>{catLabel(f.category)}</span>
                        {f.subject && f.subject !== "-" && <span className="text-[11px] text-slate-400">{f.subject}</span>}
                        <span className="ml-auto whitespace-nowrap text-[11px] text-slate-400">{f.eventAt ?? ""}</span>
                      </div>
                      <p className="text-sm text-slate-700">{f.detail}</p>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
