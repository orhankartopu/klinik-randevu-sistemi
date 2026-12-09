"use client";

import { useState, useTransition } from "react";
import { useRouter, usePathname } from "next/navigation";
import { toast } from "sonner";
import { Eye, Loader2, ChevronLeft, ChevronRight, FileText, X } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { fetchSuggestionDetail, fetchRedactedTranscript } from "@/lib/actions/call-action-review";

type Row = Record<string, unknown> & { id: number };
type Facets = { models: string[]; prompts: string[]; statuses: string[]; objections: string[] };
type Cur = { status: string; objection: string; action: string; band: string; model: string; prompt: string; from: string; to: string };

const fmt = (d: unknown) => (d ? new Date(d as string).toLocaleString("tr-TR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" }) : "—");
const num = (v: unknown, dp = 2) => (typeof v === "number" ? v.toFixed(dp) : "—");
const statusTone = (s: string) =>
  s === "completed" ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
  : s === "invalid_output" ? "bg-amber-50 text-amber-700 ring-amber-200"
  : s === "failed" || s === "retry_exhausted" ? "bg-rose-50 text-rose-700 ring-rose-200"
  : "bg-slate-100 text-slate-600 ring-slate-200";

export function CallActionReviewClient({
  rows, facets, mode, total, page, totalPages, current,
}: {
  rows: Row[]; facets: Facets; mode: string; total: number; page: number; totalPages: number; current: Cur;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [detail, setDetail] = useState<Record<string, unknown> | null>(null);
  const [transcript, setTranscript] = useState<string | null>(null);
  const [loading, start] = useTransition();

  const apply = (patch: Partial<Cur & { page: number }>) => {
    const next = { ...current, page: 1, ...patch } as Record<string, string | number>;
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(next)) if (v && !(k === "page" && v === 1)) p.set(k === "actionType" ? "action" : k, String(v));
    router.push(`${pathname}${p.toString() ? `?${p}` : ""}`);
  };
  const openDetail = (id: number) => {
    setTranscript(null); setDetail(null);
    start(async () => {
      const r = await fetchSuggestionDetail(id);
      if (r?.error) { toast.error(r.error); return; }
      setDetail(r.detail as Record<string, unknown>);
    });
  };
  const loadTranscript = (id: number) => start(async () => {
    const r = await fetchRedactedTranscript(id);
    if (r?.error) { toast.error(r.error); return; }
    setTranscript(r.redacted ?? "");
  });

  const inputCls = "h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-sm text-slate-700 focus:border-brand-400 focus:outline-none";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200/70">
        <select value={current.status} onChange={(e) => apply({ status: e.target.value })} className={inputCls}>
          <option value="">Tüm durumlar</option>{facets.statuses.map((v) => <option key={v} value={v}>{v}</option>)}
        </select>
        <select value={current.objection} onChange={(e) => apply({ objection: e.target.value })} className={inputCls}>
          <option value="">Tüm itirazlar</option>{facets.objections.map((v) => <option key={v} value={v}>{v}</option>)}
        </select>
        <select value={current.action} onChange={(e) => apply({ action: e.target.value })} className={inputCls}>
          <option value="">Tüm aksiyonlar</option>{["callback","waitlist","appointment_draft","close_review","no_action"].map((v) => <option key={v} value={v}>{v}</option>)}
        </select>
        <select value={current.band} onChange={(e) => apply({ band: e.target.value })} className={inputCls}>
          <option value="">Tüm güven</option><option value="high">≥0.80</option><option value="mid">0.60–0.79</option><option value="low">&lt;0.60</option>
        </select>
        <select value={current.model} onChange={(e) => apply({ model: e.target.value })} className={inputCls}>
          <option value="">Tüm modeller</option>{facets.models.map((v) => <option key={v} value={v}>{v}</option>)}
        </select>
        <input type="date" value={current.from} onChange={(e) => apply({ from: e.target.value })} className={inputCls} />
        <input type="date" value={current.to} onChange={(e) => apply({ to: e.target.value })} className={inputCls} />
      </div>

      <div className="overflow-x-auto rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-slate-100 text-left text-xs uppercase tracking-wide text-slate-400">
            <th className="px-3 py-3 font-semibold">Tarih</th><th className="px-3 py-3 font-semibold">Durum</th>
            <th className="px-3 py-3 font-semibold">Kapı</th><th className="px-3 py-3 font-semibold">Tedavi</th>
            <th className="px-3 py-3 font-semibold">İtiraz</th><th className="px-3 py-3 font-semibold">Aksiyon</th>
            <th className="px-3 py-3 font-semibold">Güven</th><th className="px-3 py-3 font-semibold">Model</th>
            <th className="px-3 py-3 font-semibold">$/gecikme</th><th className="px-3 py-3 font-semibold"></th>
          </tr></thead>
          <tbody className="divide-y divide-slate-50">
            {rows.map((r) => {
              const act = (r.normalizedSuggestedAction as Record<string, unknown> | null)?.actionType as string | undefined;
              return (
                <tr key={r.id} className="hover:bg-slate-50/60">
                  <td className="whitespace-nowrap px-3 py-2.5 text-xs text-slate-500">{fmt(r.createdAt)}</td>
                  <td className="px-3 py-2.5"><span className={`rounded-md px-2 py-0.5 text-xs font-semibold ring-1 ${statusTone(String(r.generationStatus))}`}>{String(r.generationStatus)}</span></td>
                  <td className="px-3 py-2.5 text-xs text-slate-500">{(r.gate as string) ?? "—"}</td>
                  <td className="px-3 py-2.5 text-slate-600">{(r.treatmentRaw as string) ?? "—"}</td>
                  <td className="px-3 py-2.5 text-slate-600">{(r.primaryObjection as string) ?? "—"}</td>
                  <td className="px-3 py-2.5 font-medium text-brand-700">{act ?? "—"}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-xs num">{num(r.confidenceOverall)}</td>
                  <td className="px-3 py-2.5 text-xs text-slate-500">{(r.modelName as string) ?? "—"}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-xs text-slate-400">${num(r.estimatedCostUsd, 4)} · {(r.latencyMs as number) ?? "—"}ms</td>
                  <td className="px-3 py-2.5"><button onClick={() => openDetail(r.id)} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-brand-600 hover:bg-brand-50"><Eye className="h-3.5 w-3.5" />İncele</button></td>
                </tr>
              );
            })}
            {rows.length === 0 && <tr><td colSpan={10} className="px-3 py-10 text-center text-sm text-slate-400">Kayıt yok.</td></tr>}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-2">
          <button disabled={page <= 1} onClick={() => apply({ page: page - 1 })} className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-600 disabled:opacity-40"><ChevronLeft className="h-4 w-4" /> Önceki</button>
          <span className="text-sm text-slate-500">{page} / {totalPages}</span>
          <button disabled={page >= totalPages} onClick={() => apply({ page: page + 1 })} className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-600 disabled:opacity-40">Sonraki <ChevronRight className="h-4 w-4" /></button>
        </div>
      )}

      <Dialog open={!!detail || loading} onOpenChange={(o) => { if (!o) { setDetail(null); setTranscript(null); } }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader><DialogTitle>AI Öneri Detayı (salt-okunur)</DialogTitle></DialogHeader>
          {loading && !detail ? <div className="py-8 text-center"><Loader2 className="mx-auto h-5 w-5 animate-spin text-slate-400" /></div> : detail && (
            <div className="max-h-[70vh] space-y-3 overflow-y-auto text-sm">
              <Field k="Özet" v={detail.summary as string} />
              <div className="grid grid-cols-2 gap-2">
                <Field k="Durum" v={String(detail.generationStatus)} />
                <Field k="Kapı/gate" v={String(detail.gate ?? "—")} />
                <Field k="Dil" v={String(detail.detectedLanguage ?? "—")} />
                <Field k="Tedavi" v={String(detail.treatmentRaw ?? "—")} />
                <Field k="Görüşme durumu" v={String(detail.conversationStatus ?? "—")} />
                <Field k="Birincil itiraz" v={String(detail.primaryObjection ?? "—")} />
                <Field k="Güven (genel/aksiyon)" v={`${num(detail.confidenceOverall)} / ${num(detail.confidenceAction)}`} />
                <Field k="Model" v={String(detail.modelName ?? "—")} />
                <Field k="Prompt/şema" v={`${detail.promptVersion ?? "—"} / ${detail.schemaVersion ?? "—"}`} />
                <Field k="Token in/out" v={`${detail.inputTokens ?? "—"}/${detail.outputTokens ?? "—"}`} />
                <Field k="Maliyet/gecikme" v={`$${num(detail.estimatedCostUsd, 4)} / ${detail.latencyMs ?? "—"}ms`} />
                <Field k="Deneme" v={String(detail.attempts ?? "—")} />
              </div>
              <JsonBlock title="Normalize aksiyon (güvenli)" v={detail.normalizedSuggestedAction} />
              <JsonBlock title="AI aday aksiyonu (ham)" v={detail.aiCandidateAction} />
              <JsonBlock title="Olgular (facts)" v={detail.facts} />
              <JsonBlock title="Kanıt (evidence)" v={detail.evidence} />
              <JsonBlock title="Review flags / policy notes" v={{ reviewFlags: detail.reviewFlags, policyNotes: detail.policyNotes }} />
              {detail.invalidReason ? <Field k="Geçersizlik nedeni" v={String(detail.invalidReason)} /> : null}

              <div className="border-t border-slate-100 pt-3">
                {transcript === null ? (
                  <Button variant="outline" size="sm" onClick={() => loadTranscript(detail.id as number)} disabled={loading}>
                    {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />} Redakte transkripti göster
                  </Button>
                ) : (
                  <div>
                    <p className="mb-1 text-xs font-semibold text-slate-500">Redakte transkript (PII maskeli):</p>
                    <pre className="max-h-52 overflow-y-auto whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-xs text-slate-600 ring-1 ring-slate-200">{transcript || "(boş)"}</pre>
                  </div>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Field({ k, v }: { k: string; v: string }) {
  return <div className="rounded-lg bg-slate-50 px-3 py-2"><div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{k}</div><div className="text-slate-700">{v || "—"}</div></div>;
}
function JsonBlock({ title, v }: { title: string; v: unknown }) {
  return <div><p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">{title}</p><pre className="overflow-x-auto rounded-lg bg-slate-900 p-3 text-[11px] leading-relaxed text-slate-200">{JSON.stringify(v ?? null, null, 2)}</pre></div>;
}
