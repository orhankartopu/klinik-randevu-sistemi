"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Target, Loader2, TrendingUp, TrendingDown, Minus, GraduationCap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { setCoachingGoal, measureCoachingProgress } from "@/lib/actions/coaching";
import type { Coaching } from "@/lib/data/coaching";

type State = {
  goal: string;
  focusArea: string | null;
  baseNote: string | null;
  status: string;
  lastScore: number | null;
  lastNote: string | null;
} | null;

const VERDICT = {
  gelisti: { label: "Gelişti", icon: TrendingUp, cls: "bg-emerald-500" },
  geriledi: { label: "Geriledi", icon: TrendingDown, cls: "bg-rose-500" },
  ayni: { label: "Aynı", icon: Minus, cls: "bg-amber-500" },
};

export function CoachingCard({ repId, initial }: { repId: number; initial: Coaching | null }) {
  const [pending, start] = useTransition();
  const [c, setC] = useState<State>(initial);
  const [verdict, setVerdict] = useState<string | null>(null);

  const newGoal = () => {
    start(async () => {
      const res = await setCoachingGoal(repId);
      if (res && "error" in res && res.error) { toast.error(res.error); return; }
      if (res && "success" in res) {
        setC({ goal: res.goal, focusArea: res.focusArea, baseNote: res.baseNote, status: "active", lastScore: null, lastNote: null });
        setVerdict(null);
        toast.success("Haftalık koçluk hedefi belirlendi.");
      }
    });
  };
  const measure = () => {
    start(async () => {
      const res = await measureCoachingProgress(repId);
      if (res && "error" in res && res.error) { toast.error(res.error); return; }
      if (res && "success" in res) {
        setC((p) => (p ? { ...p, status: "measured", lastScore: res.score, lastNote: res.note } : p));
        setVerdict(res.verdict);
        toast.success("Gelişim ölçüldü.");
      }
    });
  };

  return (
    <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70">
      <p className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-700">
        <GraduationCap className="h-4 w-4 text-brand-500" /> Koçluk Döngüsü
      </p>

      {!c ? (
        <div className="flex flex-col items-start gap-2">
          <p className="text-sm text-slate-500">
            Bu temsilciye karnesindeki en önemli gelişim alanından **haftalık bir mikro-hedef** belirleyin;
            AI bir hafta sonra "gelişti mi?" diye ölçer.
          </p>
          <Button variant="teal" size="sm" onClick={newGoal} disabled={pending}>
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Target className="h-4 w-4" />}
            Haftalık Koçluk Hedefi Belirle
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="rounded-xl bg-brand-50/60 p-3 ring-1 ring-brand-100">
            <p className="text-[11px] font-bold uppercase tracking-wide text-brand-600">Bu haftanın hedefi{c.focusArea ? ` · ${c.focusArea}` : ""}</p>
            <p className="mt-0.5 text-sm font-medium text-slate-800">🎯 {c.goal}</p>
            {c.baseNote && <p className="mt-1 text-[12px] text-slate-500">Başlangıç: {c.baseNote}</p>}
          </div>

          {c.lastScore != null && (
            <div className="flex items-start gap-3 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-100">
              <div className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-lg bg-slate-800 text-white">
                <span className="text-base font-black leading-none">{c.lastScore}</span>
                <span className="text-[9px] opacity-70">/10</span>
              </div>
              <div className="min-w-0 flex-1">
                {verdict && VERDICT[verdict as keyof typeof VERDICT] && (
                  <span className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold text-white ${VERDICT[verdict as keyof typeof VERDICT].cls}`}>
                    {(() => { const V = VERDICT[verdict as keyof typeof VERDICT]; const I = V.icon; return <><I className="h-3 w-3" />{V.label}</>; })()}
                  </span>
                )}
                <p className="mt-1 text-sm text-slate-600">{c.lastNote}</p>
              </div>
            </div>
          )}

          <div className="flex gap-2">
            <Button variant="teal" size="sm" onClick={measure} disabled={pending}>
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <TrendingUp className="h-4 w-4" />}
              Gelişimi Ölç
            </Button>
            <Button variant="outline" size="sm" onClick={newGoal} disabled={pending}>
              Yeni Hedef
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
