"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Send, Loader2, Flag, RotateCcw, Trophy, ThumbsUp, AlertTriangle, Quote, Dumbbell } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getPatientReply, finishTraining } from "@/lib/actions/training";

type Scn = { key: string; label: string; emoji: string; desc: string };
type Turn = { role: "rep" | "patient"; text: string };
type Verdict = { score: number; overview: string; goodMoves: string[]; mistakes: string[]; betterLine: string };
type RecentRow = { id: number; userName: string | null; scenario: string; score: number; turns: number; createdAt: Date | string };

const scoreColor = (s: number) => (s >= 8 ? "text-emerald-600" : s >= 5 ? "text-amber-600" : "text-rose-600");

export function TrainingClient({ scenarios, recent }: { scenarios: Scn[]; recent: RecentRow[] }) {
  const [scn, setScn] = useState<Scn | null>(null);
  const [history, setHistory] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [busy, startBusy] = useTransition();
  const [finishing, startFinish] = useTransition();
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const label = (k: string) => scenarios.find((s) => s.key === k)?.label ?? k;

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [history, busy]);

  // Tıklamadan yazabilsin: senaryo başlayınca ve AI cevap verip input tekrar
  // aktif olunca (busy false olunca) imleç otomatik yazı alanına gelsin.
  useEffect(() => {
    if (scn && !busy) inputRef.current?.focus();
  }, [scn, busy]);

  const start = (s: Scn) => {
    setScn(s);
    setVerdict(null);
    setInput("");
    // SEN arıyorsun; hasta telefonu açar. Sen kendini tanıtıp konuşmayı başlatırsın.
    setHistory([{ role: "patient", text: "Alo, buyrun?" }]);
  };

  const send = () => {
    const t = input.trim();
    if (!t || !scn || busy) return;
    const next: Turn[] = [...history, { role: "rep", text: t }];
    setHistory(next);
    setInput("");
    startBusy(async () => {
      const res = await getPatientReply(scn.key, next);
      if (res && "reply" in res) setHistory([...next, { role: "patient", text: res.reply ?? "" }]);
      else if (res?.error) toast.error(res.error);
    });
  };

  const finish = () => {
    if (!scn) return;
    startFinish(async () => {
      const res = await finishTraining(scn.key, history);
      if (res && "error" in res && res.error) { toast.error(res.error); return; }
      if (res && "success" in res) {
        setVerdict({ score: res.score, overview: res.overview, goodMoves: res.goodMoves, mistakes: res.mistakes, betterLine: res.betterLine });
      }
    });
  };

  const reset = () => { setScn(null); setHistory([]); setVerdict(null); setInput(""); };

  // ── Senaryo seçim ekranı ──
  if (!scn) {
    return (
      <div className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {scenarios.map((s) => (
            <button
              key={s.key}
              onClick={() => start(s)}
              className="rounded-2xl bg-white p-5 text-left shadow-sm ring-1 ring-slate-200/70 transition-all hover:-translate-y-0.5 hover:ring-brand-300"
            >
              <div className="text-3xl">{s.emoji}</div>
              <p className="mt-2 font-bold text-slate-800">{s.label}</p>
              <p className="text-sm text-slate-500">{s.desc}</p>
              <span className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-brand-600">
                <Dumbbell className="h-4 w-4" /> Antrenmana başla
              </span>
            </button>
          ))}
        </div>

        {recent.length > 0 && (
          <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
            <p className="mb-2 text-sm font-bold text-slate-700">Son Antrenmanlar</p>
            <div className="divide-y divide-slate-100">
              {recent.map((r) => (
                <Link
                  key={r.id}
                  href={`/yonetim/antrenman-kayitlari?id=${r.id}`}
                  className="flex items-center justify-between rounded-lg py-2 text-sm transition-colors hover:bg-slate-50 hover:px-2"
                >
                  <span className="font-medium text-slate-700">{r.userName ?? "-"}</span>
                  <span className="text-slate-400">{label(r.scenario)}</span>
                  <span className={`font-black ${scoreColor(r.score)}`}>{r.score}/10</span>
                </Link>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  // ── Sonuç kartı ──
  if (verdict) {
    return (
      <div className="space-y-4">
        <div className="flex flex-col items-center rounded-2xl bg-white p-6 text-center shadow-sm ring-1 ring-slate-200/70">
          <Trophy className={`h-8 w-8 ${scoreColor(verdict.score)}`} />
          <p className={`mt-1 text-4xl font-black ${scoreColor(verdict.score)}`}>{verdict.score}<span className="text-lg text-slate-400">/10</span></p>
          <p className="mt-1 text-xs text-slate-400">{scn.emoji} {scn.label}</p>
          <p className="mt-3 max-w-xl text-sm text-slate-600">{verdict.overview}</p>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <ListCard icon={ThumbsUp} title="İyi Hamleler" items={verdict.goodMoves} tone="text-emerald-600" />
          <ListCard icon={AlertTriangle} title="Hatalar / Eksikler" items={verdict.mistakes} tone="text-rose-600" />
        </div>
        {verdict.betterLine && (
          <div className="rounded-2xl bg-brand-50/60 p-4 ring-1 ring-brand-100">
            <p className="mb-1 flex items-center gap-1.5 text-sm font-bold text-brand-700"><Quote className="h-4 w-4" /> Şunu deseydin</p>
            <p className="text-sm italic text-slate-700">{verdict.betterLine}</p>
          </div>
        )}
        <div className="flex gap-2">
          <Button variant="teal" onClick={() => start(scn)}><RotateCcw className="h-4 w-4" /> Tekrar Dene ({scn.label})</Button>
          <Button variant="outline" onClick={reset}>Başka Senaryo</Button>
        </div>
      </div>
    );
  }

  // ── Sohbet ekranı ──
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm font-bold text-slate-700">{scn.emoji} {scn.label} <span className="font-normal text-slate-400">— sanal hasta</span></p>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={reset}>Vazgeç</Button>
          <Button variant="teal" size="sm" onClick={finish} disabled={finishing || history.filter((t) => t.role === "rep").length < 2}>
            {finishing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Flag className="h-4 w-4" />}
            Bitir & Değerlendir
          </Button>
        </div>
      </div>

      <div className="h-[52vh] overflow-y-auto rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200/70">
        {history.map((t, i) => (
          <div key={i} className={`mb-2 flex ${t.role === "rep" ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[78%] rounded-2xl px-3.5 py-2 text-sm ${t.role === "rep" ? "bg-brand-500 text-white" : "bg-white text-slate-700 ring-1 ring-slate-200"}`}>
              {t.text}
            </div>
          </div>
        ))}
        {busy && (
          <div className="flex justify-start">
            <div className="rounded-2xl bg-white px-3.5 py-2 text-sm text-slate-400 ring-1 ring-slate-200">yazıyor…</div>
          </div>
        )}
        <div ref={endRef} />
      </div>

      <div className="flex gap-2">
        <input
          ref={inputRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
          placeholder={history.length <= 1 ? "Sen arıyorsun — kendini tanıt ve konuya gir..." : "Hastaya cevabını yaz..."}
          disabled={busy}
          className="h-11 flex-1 rounded-xl border border-slate-200 bg-white px-4 text-sm text-slate-700 placeholder:text-slate-400 focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100 disabled:opacity-60"
        />
        <Button variant="teal" onClick={send} disabled={busy || !input.trim()} className="h-11">
          <Send className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}

function ListCard({ icon: Icon, title, items, tone }: { icon: typeof ThumbsUp; title: string; items: string[]; tone: string }) {
  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
      <p className={`mb-2 flex items-center gap-1.5 text-sm font-bold ${tone}`}><Icon className="h-4 w-4" /> {title}</p>
      {items?.length ? (
        <ul className="space-y-1.5 text-sm text-slate-600">
          {items.map((t, i) => <li key={i} className="flex gap-2"><span className="text-slate-300">•</span><span>{t}</span></li>)}
        </ul>
      ) : <p className="text-sm text-slate-300">—</p>}
    </div>
  );
}
