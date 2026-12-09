"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import {
  Sparkles, Loader2, ThumbsUp, AlertTriangle, GraduationCap,
  Brain, Briefcase, Handshake, MessageCircle, BookOpen, Target,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { runRepEvaluation } from "@/lib/actions/rep-eval";
import type { RepEvalRow } from "@/lib/data/rep-eval";

type Result = {
  score: number | null;
  scoreIletisim?: number;
  scoreBilgi?: number;
  scoreIkna?: number;
  overview: string;
  personality?: string;
  workingStyle?: string;
  persuasion?: string;
  strengths: string[];
  weaknesses: string[];
  coaching: string[];
};

function BigScore({ score }: { score: number | null }) {
  if (score == null) return null;
  const color = score >= 8 ? "bg-emerald-500" : score >= 5 ? "bg-amber-500" : "bg-rose-500";
  return (
    <div className={`flex h-16 w-16 flex-col items-center justify-center rounded-2xl text-white ${color}`}>
      <span className="text-2xl font-black leading-none">{score}</span>
      <span className="text-[10px] opacity-80">/ 10</span>
    </div>
  );
}

function SubScore({ icon: Icon, label, val }: { icon: typeof MessageCircle; label: string; val?: number }) {
  if (val == null) return null;
  return (
    <div className="flex-1 rounded-xl bg-slate-50 p-3 text-center ring-1 ring-slate-100">
      <Icon className="mx-auto mb-1 h-4 w-4 text-slate-400" />
      <p className="text-lg font-bold text-slate-800">{val}<span className="text-xs font-normal text-slate-400">/10</span></p>
      <p className="text-[11px] text-slate-500">{label}</p>
    </div>
  );
}

function Prose({ icon: Icon, title, text }: { icon: typeof Brain; title: string; text?: string }) {
  if (!text) return null;
  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
      <p className="mb-1.5 flex items-center gap-2 text-sm font-bold text-slate-700">
        <Icon className="h-4 w-4 text-brand-500" /> {title}
      </p>
      <p className="text-sm leading-relaxed text-slate-600">{text}</p>
    </div>
  );
}

function ListCard({ icon: Icon, title, items, tone }: {
  icon: typeof ThumbsUp; title: string; items: string[]; tone: string;
}) {
  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
      <p className={`mb-2 flex items-center gap-1.5 text-sm font-bold ${tone}`}>
        <Icon className="h-4 w-4" /> {title}
      </p>
      {items.length ? (
        <ul className="space-y-1.5 text-sm text-slate-600">
          {items.map((t, i) => (
            <li key={i} className="flex gap-2"><span className="text-slate-300">•</span><span>{t}</span></li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-slate-300">—</p>
      )}
    </div>
  );
}

export function RepEvalDetail({ row }: { row: RepEvalRow }) {
  const [pending, start] = useTransition();
  const [r, setR] = useState<Result | null>(
    row.content ? { score: row.score, ...row.content } : null,
  );

  const evaluate = () => {
    start(async () => {
      const res = await runRepEvaluation(row.repId);
      if (res && "error" in res && res.error) { toast.error(res.error); return; }
      if (res && "success" in res) {
        setR({
          score: res.score ?? null,
          scoreIletisim: res.scoreIletisim, scoreBilgi: res.scoreBilgi, scoreIkna: res.scoreIkna,
          overview: res.overview, personality: res.personality,
          workingStyle: res.workingStyle, persuasion: res.persuasion,
          strengths: res.strengths, weaknesses: res.weaknesses, coaching: res.coaching,
        });
        toast.success("Karne oluşturuldu.");
      }
    });
  };

  return (
    <div className="space-y-4">
      {/* Üst kart */}
      <div className="flex flex-wrap items-center gap-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70">
        <BigScore score={r?.score ?? null} />
        <div className="min-w-0 flex-1">
          <p className="text-lg font-bold text-slate-800">{row.repName}</p>
          <p className="text-xs text-slate-400">Son 2 ay · {row.callCount} AI görüşme özeti analiz edildi</p>
        </div>
        <Button variant="teal" onClick={evaluate} disabled={pending}>
          {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          {pending ? "AI analiz ediyor (~30 sn)..." : r ? "Yeniden Değerlendir" : "AI ile Karne Çıkar"}
        </Button>
      </div>

      {!r ? (
        <p className="rounded-2xl bg-white p-8 text-center text-sm text-slate-400 ring-1 ring-slate-200/70">
          Henüz karne çıkarılmadı. "AI ile Karne Çıkar" ile son 2 ayın görüşmelerinden derin analiz oluşturun.
        </p>
      ) : (
        <>
          {/* Alt puanlar */}
          {(r.scoreIletisim || r.scoreBilgi || r.scoreIkna) && (
            <div className="flex gap-3">
              <SubScore icon={MessageCircle} label="İletişim" val={r.scoreIletisim} />
              <SubScore icon={BookOpen} label="Bilgi Doğruluğu" val={r.scoreBilgi} />
              <SubScore icon={Target} label="İkna / Kapanış" val={r.scoreIkna} />
            </div>
          )}

          {r.overview && (
            <div className="rounded-2xl bg-brand-50/60 p-4 ring-1 ring-brand-100">
              <p className="text-sm leading-relaxed text-slate-700">{r.overview}</p>
            </div>
          )}

          {/* Derin analiz */}
          <div className="grid gap-3 md:grid-cols-3">
            <Prose icon={Brain} title="Kişilik & İletişim Tarzı" text={r.personality} />
            <Prose icon={Briefcase} title="Çalışma Şekli" text={r.workingStyle} />
            <Prose icon={Handshake} title="Hasta İkna Kabiliyeti" text={r.persuasion} />
          </div>

          {/* Listeler */}
          <div className="grid gap-3 md:grid-cols-3">
            <ListCard icon={ThumbsUp} title="Güçlü Yönler" items={r.strengths} tone="text-emerald-600" />
            <ListCard icon={AlertTriangle} title="Gelişim Alanları" items={r.weaknesses} tone="text-amber-600" />
            <ListCard icon={GraduationCap} title="Koçluk Önerileri" items={r.coaching} tone="text-brand-600" />
          </div>
        </>
      )}
    </div>
  );
}
