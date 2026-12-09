"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Sparkles, Loader2, PhoneForwarded, Hourglass, CalendarPlus, ClipboardCheck,
  RefreshCw, Braces, FileText, X, Check, Pencil, AlertTriangle, Flame, Gauge,
  ThumbsDown, Quote, ChevronRight, CircleSlash,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { DatePicker } from "@/components/ui/date-picker";
import { applyAction, dismissAction, reanalyzeAction } from "@/lib/actions/call-action-apply";
import { fetchSuggestionDetail, fetchRedactedTranscript } from "@/lib/actions/call-action-review";

export type PatientSuggestion = {
  id: number; callLogId: number; startedAt: Date | string | null; generationStatus: string; reviewStatus: string;
  gate: string | null; summary: string | null; treatmentRaw: string | null; treatmentId: number | null;
  primaryObjection: string | null; normalizedSuggestedAction: unknown; confidenceOverall: number | null;
  reviewFlags: unknown; appliedAction: unknown; appliedEntityType: string | null; appliedEntityId: number | null;
  dismissReason: string | null; invalidReason: string | null; editedBeforeApply: boolean;
};
type Treatment = { id: number; name: string };
type NormalizedAction = { actionType: string; date: string | null; priority: number; treatmentId: number | null; safeNote: string };

const OBJECTION_LABEL: Record<string, string> = {
  fiyat: "Fiyat itirazı", mesafe: "Mesafe itirazı", korku: "Korku/tereddüt", dusunuyor: "Düşünüyor",
  guven: "Güven itirazı", zaman: "Zaman/uygunluk", doktor: "Doktor tercihi", aile: "Aile etkisi",
  ulasilamadi: "Ulaşılamadı", yok: "İtiraz yok", diger: "Diğer",
};
const FLAG_LABEL: Record<string, string> = {
  callback_date_relative: "Tarih göreceli belirtilmiş — teyit edin", past_date_rejected: "Model geçmiş tarih önerdi (reddedildi)",
  too_far_rejected: "Model çok uzak tarih önerdi (reddedildi)", date_inferred_default: "Tarih önerilmedi, varsayılan atandı",
  treatment_unresolved: "Tedavi adı sistemde eşleşmedi", treatment_unknown: "Tedavi belirtilmemiş",
  low_confidence_action: "Aksiyon güveni düşük",
};
const DISMISS_REASONS = [
  { v: "yanlis_itiraz", l: "Yanlış itiraz" }, { v: "yanlis_tedavi", l: "Yanlış tedavi" },
  { v: "yanlis_aksiyon", l: "Yanlış aksiyon" }, { v: "yanlis_tarih", l: "Yanlış tarih" },
  { v: "zaten_islendi", l: "Hasta zaten işlendi" }, { v: "aksiyon_gerekmiyor", l: "Aksiyon gerekmiyor" },
  { v: "dusuk_kalite", l: "Düşük kalite" }, { v: "diger", l: "Diğer" },
];
const ACTION_META: Record<string, { label: string; applyLabel: string; icon: typeof PhoneForwarded }> = {
  callback: { label: "Tekrar Ara", applyLabel: "Tekrar Ara Oluştur", icon: PhoneForwarded },
  waitlist: { label: "Bekleme Listesi", applyLabel: "Bekleme Listesine Ekle", icon: Hourglass },
  appointment_draft: { label: "Randevu Taslağı", applyLabel: "Randevuyu Hazırla", icon: CalendarPlus },
  close_review: { label: "Kapanış İncelemesi", applyLabel: "Kapanışı İncele", icon: ClipboardCheck },
  no_action: { label: "Aksiyon Gerekmiyor", applyLabel: "", icon: CircleSlash },
};

function fmtDate(d: Date | string | null) {
  if (!d) return "—";
  return new Date(d).toLocaleString("tr-TR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" });
}
function fmtShortDate(d: string | null) {
  if (!d) return "—";
  const [y, m, day] = d.split("-");
  return `${day}.${m}.${y}`;
}
function confidenceTone(c: number | null) {
  if (c == null) return { ring: "stroke-slate-300", text: "text-slate-400" };
  if (c >= 0.8) return { ring: "stroke-emerald-500", text: "text-emerald-600" };
  if (c >= 0.6) return { ring: "stroke-amber-500", text: "text-amber-600" };
  return { ring: "stroke-rose-500", text: "text-rose-600" };
}

function ConfidenceGauge({ value }: { value: number | null }) {
  const pct = Math.max(0, Math.min(1, value ?? 0));
  const tone = confidenceTone(value);
  const r = 15, c = 2 * Math.PI * r;
  return (
    <div className="relative flex h-9 w-9 shrink-0 items-center justify-center" title="AI güven skoru">
      <svg viewBox="0 0 36 36" className="h-9 w-9 -rotate-90">
        <circle cx="18" cy="18" r={r} fill="none" strokeWidth="3.5" className="stroke-white/25" />
        <circle
          cx="18" cy="18" r={r} fill="none" strokeWidth="3.5" strokeLinecap="round"
          className={tone.ring} strokeDasharray={c} strokeDashoffset={c * (1 - pct)}
        />
      </svg>
      <span className="absolute text-[10px] font-bold text-white">{value == null ? "—" : Math.round(pct * 100)}</span>
    </div>
  );
}

const STATE_META: Record<string, { label: string; tone: string }> = {
  analyzing: { label: "İşleniyor", tone: "bg-white/20 text-white" },
  failed: { label: "İşleme Hatası", tone: "bg-rose-500/90 text-white" },
  retry_exhausted: { label: "Analiz Başarısız", tone: "bg-rose-500/90 text-white" },
  invalid_output: { label: "Geçersiz Çıktı", tone: "bg-amber-400/90 text-amber-950" },
  draft: { label: "Taslak Hazır", tone: "bg-white/20 text-white" },
  review: { label: "Kontrol Gerekli", tone: "bg-amber-400/90 text-amber-950" },
  summary_only: { label: "Yalnızca Özet", tone: "bg-white/15 text-white/90" },
  applied: { label: "Uygulandı", tone: "bg-emerald-400/90 text-emerald-950" },
  edited_applied: { label: "Düzenlenerek Uygulandı", tone: "bg-emerald-400/90 text-emerald-950" },
  dismissed: { label: "Yok Sayıldı", tone: "bg-white/15 text-white/70" },
};

function resolveState(s: PatientSuggestion): { key: string; meta: { label: string; tone: string } } {
  if (s.generationStatus === "analyzing") return { key: "analyzing", meta: STATE_META.analyzing };
  if (s.generationStatus === "failed") return { key: "failed", meta: STATE_META.failed };
  if (s.generationStatus === "retry_exhausted") return { key: "retry_exhausted", meta: STATE_META.retry_exhausted };
  if (s.generationStatus === "invalid_output") return { key: "invalid_output", meta: STATE_META.invalid_output };
  if (s.reviewStatus === "dismissed") return { key: "dismissed", meta: STATE_META.dismissed };
  if (s.reviewStatus === "applied") return { key: "applied", meta: STATE_META.applied };
  if (s.reviewStatus === "edited_applied") return { key: "edited_applied", meta: STATE_META.edited_applied };
  if (s.gate === "review") return { key: "review", meta: STATE_META.review };
  if (s.gate === "summary_only") return { key: "summary_only", meta: STATE_META.summary_only };
  return { key: "draft", meta: STATE_META.draft };
}

export function PatientAiSuggestions({
  suggestions, treatments, canMutate,
}: { suggestions: PatientSuggestion[]; treatments: Treatment[]; canMutate: boolean }) {
  if (suggestions.length === 0) return null;
  return (
    <div className="mt-5 space-y-3">
      <div className="flex items-center gap-2 px-1">
        <Sparkles className="h-4 w-4 text-brand-500" />
        <h3 className="text-sm font-bold text-slate-700">AI Taslak <span className="font-normal text-slate-400">— çağrı önerileri</span></h3>
        <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-brand-600">Süperadmin</span>
      </div>
      {suggestions.map((s) => (
        <AiSuggestionCard key={s.id} s={s} treatments={treatments} canMutate={canMutate} />
      ))}
    </div>
  );
}

function AiSuggestionCard({ s, treatments, canMutate }: { s: PatientSuggestion; treatments: Treatment[]; canMutate: boolean }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [editOpen, setEditOpen] = useState(false);
  const [dismissOpen, setDismissOpen] = useState(false);
  const [rawOpen, setRawOpen] = useState(false);
  const [rawDetail, setRawDetail] = useState<Record<string, unknown> | null>(null);
  const [transcript, setTranscript] = useState<string | null>(null);
  const [dismissReason, setDismissReason] = useState("");
  const [dismissNote, setDismissNote] = useState("");

  const norm = (s.normalizedSuggestedAction ?? null) as NormalizedAction | null;
  const state = resolveState(s);
  const flags = Array.isArray(s.reviewFlags) ? (s.reviewFlags as string[]) : [];
  const meta = norm ? ACTION_META[norm.actionType] ?? ACTION_META.no_action : null;
  const isPending = s.reviewStatus === "pending" && s.generationStatus === "completed";
  const showActions = canMutate && isPending && norm && norm.actionType !== "no_action";

  const [edit, setEdit] = useState({
    actionType: norm?.actionType ?? "no_action", date: norm?.date ?? "", priority: String(norm?.priority ?? 0),
    treatmentId: norm?.treatmentId ? String(norm.treatmentId) : "", note: norm?.safeNote ?? "",
  });

  const doApply = (edited?: typeof edit) => {
    start(async () => {
      const payload = edited
        ? { actionType: edited.actionType, date: edited.date || null, priority: Number(edited.priority), treatmentId: edited.treatmentId ? Number(edited.treatmentId) : null, note: edited.note }
        : undefined;
      const r = await applyAction(s.id, payload);
      if (r?.error) { toast.error(r.error); return; }
      const label = ACTION_META[payload?.actionType ?? norm?.actionType ?? ""]?.label ?? "Öneri";
      toast.success(`${label} uygulandı.`);
      setEditOpen(false);
      router.refresh();
    });
  };
  const doDismiss = () => {
    if (!dismissReason) { toast.error("Ret nedeni seçin."); return; }
    start(async () => {
      const r = await dismissAction(s.id, dismissReason, dismissNote || undefined);
      if (r?.error) { toast.error(r.error); return; }
      toast.success("Öneri yok sayıldı.");
      setDismissOpen(false);
      router.refresh();
    });
  };
  const doReanalyze = () => {
    start(async () => {
      const r = await reanalyzeAction(s.id);
      if (r?.error) { toast.error(r.error); return; }
      toast.success("Yeniden analiz sıraya alındı.");
      router.refresh();
    });
  };
  const openRaw = () => {
    setRawOpen(true);
    if (rawDetail) return;
    start(async () => {
      const r = await fetchSuggestionDetail(s.id);
      if (r?.error) { toast.error(r.error); return; }
      setRawDetail(r.detail as Record<string, unknown>);
    });
  };
  const loadTranscript = () => start(async () => {
    const r = await fetchRedactedTranscript(s.id);
    if (r?.error) { toast.error(r.error); return; }
    setTranscript(r.redacted ?? "");
  });

  const inputCls = "h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 focus:border-brand-400 focus:outline-none";

  return (
    <div className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
      {/* Başlık */}
      <div className="flex items-center gap-3 bg-gradient-to-r from-brand-600 to-brand-400 px-4 py-3 text-white">
        <ConfidenceGauge value={s.confidenceOverall} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-white/80" />
            <p className="truncate text-sm font-semibold">AI Taslak</p>
          </div>
          <p className="truncate text-[11px] text-white/75">{fmtDate(s.startedAt)} çağrısından</p>
        </div>
        <span className={cn("shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold", state.meta.tone)}>{state.meta.label}</span>
        {canMutate && (
          <div className="ml-1 flex shrink-0 items-center gap-0.5">
            <button onClick={loadTranscript} title="Redakte transkript" className="rounded-lg p-1.5 text-white/70 hover:bg-white/15 hover:text-white"><FileText className="h-4 w-4" /></button>
            <button onClick={openRaw} title="Ham çıkarım" className="rounded-lg p-1.5 text-white/70 hover:bg-white/15 hover:text-white"><Braces className="h-4 w-4" /></button>
            {s.reviewStatus !== "superseded" && (
              <button onClick={doReanalyze} disabled={busy} title="Yeniden analiz et" className="rounded-lg p-1.5 text-white/70 hover:bg-white/15 hover:text-white disabled:opacity-40"><RefreshCw className={cn("h-4 w-4", busy && "animate-spin")} /></button>
            )}
          </div>
        )}
      </div>

      <div className="space-y-3 p-4">
        {/* Hata / geçersiz durumlar */}
        {(state.key === "failed" || state.key === "retry_exhausted") && (
          <div className="flex items-center gap-2 rounded-xl bg-rose-50 px-3 py-2.5 text-sm text-rose-700 ring-1 ring-rose-200">
            <AlertTriangle className="h-4 w-4 shrink-0" /> Analiz tamamlanamadı{s.invalidReason ? ` (${s.invalidReason})` : ""}.
          </div>
        )}
        {state.key === "invalid_output" && (
          <div className="flex items-center gap-2 rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-700 ring-1 ring-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0" /> Model çıktısı doğrulanamadı{s.invalidReason ? ` — ${s.invalidReason}` : ""}.
          </div>
        )}

        {/* Özet */}
        {s.summary && (
          <div className="flex gap-2 rounded-xl bg-slate-50 p-3 text-sm text-slate-600 ring-1 ring-slate-100">
            <Quote className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-300" />
            <p className="leading-relaxed">{s.summary}</p>
          </div>
        )}

        {/* Etiketler */}
        {(s.treatmentRaw || s.primaryObjection) && (
          <div className="flex flex-wrap gap-1.5">
            {s.treatmentRaw && <span className="rounded-md bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-700">{s.treatmentRaw}</span>}
            {s.primaryObjection && s.primaryObjection !== "yok" && (
              <span className="rounded-md bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">{OBJECTION_LABEL[s.primaryObjection] ?? s.primaryObjection}</span>
            )}
          </div>
        )}

        {/* Önerilen aksiyon */}
        {norm && norm.actionType !== "no_action" && meta && (
          <div className="flex items-start gap-3 rounded-xl border border-brand-100 bg-brand-50/50 p-3">
            <meta.icon className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
            <div className="min-w-0 flex-1 text-sm">
              <p className="font-semibold text-brand-800">
                {meta.label}
                {norm.date && <span className="ml-1.5 font-normal text-brand-600">· {fmtShortDate(norm.date)}</span>}
                {norm.priority > 0 && (
                  <span className={cn("ml-1.5 inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-bold", norm.priority === 2 ? "bg-rose-100 text-rose-700" : "bg-amber-100 text-amber-700")}>
                    <Flame className="h-3 w-3" />{norm.priority === 2 ? "Acil" : "Yüksek"}
                  </span>
                )}
              </p>
              {norm.safeNote && <p className="mt-0.5 text-xs text-brand-700/80">{norm.safeNote}</p>}
            </div>
          </div>
        )}
        {norm && norm.actionType === "no_action" && s.generationStatus === "completed" && s.reviewStatus === "pending" && (
          <p className="flex items-center gap-1.5 text-xs text-slate-400"><CircleSlash className="h-3.5 w-3.5" /> Bu görüşme için önerilen bir aksiyon yok.</p>
        )}

        {/* Kontrol gerekli uyarısı */}
        {state.key === "review" && (
          <div className="flex items-center gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs font-medium text-amber-700 ring-1 ring-amber-200">
            <Gauge className="h-3.5 w-3.5 shrink-0" /> Orta güven — uygulamadan önce özeti kontrol edin.
          </div>
        )}

        {/* Review flags */}
        {flags.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {flags.slice(0, 4).map((f) => (
              <span key={f} className="rounded-md bg-slate-50 px-2 py-0.5 text-[10px] text-slate-400 ring-1 ring-slate-100">{FLAG_LABEL[f] ?? f}</span>
            ))}
          </div>
        )}

        {/* Uygulanmış / reddedilmiş sonuç */}
        {(s.reviewStatus === "applied" || s.reviewStatus === "edited_applied") && (
          <div className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-700 ring-1 ring-emerald-200">
            <Check className="h-4 w-4 shrink-0" />
            {s.editedBeforeApply ? "Düzenlenerek uygulandı" : "Aynen uygulandı"}
            {s.appliedEntityType === "recall" && (<>· <Link href="/tekrar-ara" className="inline-flex items-center gap-0.5 font-semibold hover:underline">Tekrar Ara kaydı <ChevronRight className="h-3 w-3" /></Link></>)}
            {s.appliedEntityType === "waitlist" && (<>· <Link href="/bekleme" className="inline-flex items-center gap-0.5 font-semibold hover:underline">Bekleme Listesi kaydı <ChevronRight className="h-3 w-3" /></Link></>)}
          </div>
        )}
        {s.reviewStatus === "dismissed" && (
          <div className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-500 ring-1 ring-slate-200">
            <ThumbsDown className="h-4 w-4 shrink-0 text-slate-400" /> Yok sayıldı{s.dismissReason ? ` — ${DISMISS_REASONS.find((d) => d.v === s.dismissReason)?.l ?? s.dismissReason}` : ""}
          </div>
        )}

        {/* Aksiyon butonları */}
        {showActions && meta && (
          <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
            <Button variant="teal" size="sm" onClick={() => doApply()} disabled={busy}>
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} {meta.applyLabel}
            </Button>
            <Button variant="outline" size="sm" onClick={() => setEditOpen(true)} disabled={busy}><Pencil className="h-3.5 w-3.5" /> Düzenle</Button>
            <Button variant="ghost" size="sm" onClick={() => setDismissOpen(true)} disabled={busy} className="text-slate-400 hover:text-rose-600"><X className="h-3.5 w-3.5" /> Yok Say</Button>
          </div>
        )}
      </div>

      {/* Düzenle modalı */}
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Öneriyi Düzenle</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs font-medium text-slate-500">Aksiyon
                <select value={edit.actionType} onChange={(e) => setEdit({ ...edit, actionType: e.target.value })} className={`mt-1 ${inputCls}`}>
                  {Object.entries(ACTION_META).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                </select>
              </label>
              <label className="text-xs font-medium text-slate-500">Öncelik
                <select value={edit.priority} onChange={(e) => setEdit({ ...edit, priority: e.target.value })} className={`mt-1 ${inputCls}`}>
                  <option value="0">Normal</option><option value="1">Yüksek</option><option value="2">Acil</option>
                </select>
              </label>
              <div className="text-xs font-medium text-slate-500">Tarih
                <div className="mt-1"><DatePicker value={edit.date} onChange={(v) => setEdit({ ...edit, date: v })} /></div>
              </div>
              <label className="text-xs font-medium text-slate-500">Tedavi
                <select value={edit.treatmentId} onChange={(e) => setEdit({ ...edit, treatmentId: e.target.value })} className={`mt-1 ${inputCls}`}>
                  <option value="">Farketmez</option>
                  {treatments.map((t) => <option key={t.id} value={String(t.id)}>{t.name}</option>)}
                </select>
              </label>
            </div>
            <label className="block text-xs font-medium text-slate-500">İç not
              <textarea value={edit.note} onChange={(e) => setEdit({ ...edit, note: e.target.value })} rows={2} className="mt-1 w-full resize-none rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-brand-400 focus:outline-none" />
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditOpen(false)} disabled={busy}>Vazgeç</Button>
            <Button variant="teal" onClick={() => doApply(edit)} disabled={busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Düzenleyerek Uygula</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Yok Say modalı */}
      <Dialog open={dismissOpen} onOpenChange={setDismissOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Öneriyi Yok Say</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-1.5">
              {DISMISS_REASONS.map((r) => (
                <button key={r.v} onClick={() => setDismissReason(r.v)} className={cn("rounded-lg px-3 py-2 text-left text-xs font-medium ring-1 transition-colors", dismissReason === r.v ? "bg-rose-50 text-rose-700 ring-rose-300" : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50")}>{r.l}</button>
              ))}
            </div>
            {dismissReason === "diger" && (
              <input value={dismissNote} onChange={(e) => setDismissNote(e.target.value)} placeholder="Kısa not (opsiyonel)" className={inputCls} />
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDismissOpen(false)} disabled={busy}>Vazgeç</Button>
            <Button variant="danger" onClick={doDismiss} disabled={busy || !dismissReason}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <X className="h-4 w-4" />} Yok Say</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Ham çıktı + transkript modalı */}
      <Dialog open={rawOpen} onOpenChange={(o) => { setRawOpen(o); if (!o) setTranscript(null); }}>
        <DialogContent className="max-w-xl">
          <DialogHeader><DialogTitle>AI Çıkarımı (ham)</DialogTitle></DialogHeader>
          {!rawDetail ? (
            <div className="py-8 text-center"><Loader2 className="mx-auto h-5 w-5 animate-spin text-slate-400" /></div>
          ) : (
            <div className="max-h-[65vh] space-y-3 overflow-y-auto text-sm">
              <div className="grid grid-cols-2 gap-2 text-xs">
                <Field k="Model" v={String(rawDetail.modelName ?? "—")} />
                <Field k="Prompt/şema" v={`${rawDetail.promptVersion ?? "—"} / ${rawDetail.schemaVersion ?? "—"}`} />
                <Field k="Güven" v={`${rawDetail.confidenceOverall ?? "—"} / ${rawDetail.confidenceAction ?? "—"}`} />
                <Field k="Deneme" v={String(rawDetail.attempts ?? "—")} />
              </div>
              <JsonBlock title="AI aday aksiyonu" v={rawDetail.aiCandidateAction} />
              <JsonBlock title="Olgular" v={rawDetail.facts} />
              <JsonBlock title="Kanıt" v={rawDetail.evidence} />
              <div className="border-t border-slate-100 pt-3">
                {transcript === null ? (
                  <Button variant="outline" size="sm" onClick={loadTranscript} disabled={busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />} Redakte transkripti göster</Button>
                ) : (
                  <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-xs text-slate-600 ring-1 ring-slate-200">{transcript || "(boş)"}</pre>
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
  return <div className="rounded-lg bg-slate-50 px-2.5 py-1.5"><div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{k}</div><div className="text-slate-700">{v}</div></div>;
}
function JsonBlock({ title, v }: { title: string; v: unknown }) {
  return <div><p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">{title}</p><pre className="overflow-x-auto rounded-lg bg-slate-900 p-2.5 text-[11px] leading-relaxed text-slate-200">{JSON.stringify(v ?? null, null, 2)}</pre></div>;
}
