"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Save, Clock } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { updateTreatmentRule, setTreatmentActive } from "@/lib/actions/settings";

type Rule = {
  id: number;
  name: string;
  bufferMinutes: number;
  ruleNote: string | null;
  isActive: boolean;
};

function RuleRow({ rule }: { rule: Rule }) {
  const [buffer, setBuffer] = useState(String(rule.bufferMinutes));
  const [note, setNote] = useState(rule.ruleNote ?? "");
  const [pending, start] = useTransition();
  const [dirty, setDirty] = useState(false);

  const save = () => {
    start(async () => {
      await updateTreatmentRule(rule.id, Number(buffer) || 0, note);
      toast.success(`${rule.name} kuralı kaydedildi.`);
      setDirty(false);
    });
  };

  const [active, setActive] = useState(rule.isActive);
  const toggleActive = () => {
    const next = !active;
    setActive(next);
    start(async () => {
      await setTreatmentActive(rule.id, next);
      toast.success(next ? "Listede gösterilecek." : "Listeden gizlendi.");
    });
  };

  return (
    <tr className={cn("border-b border-slate-100 hover:bg-slate-50/50", !active && "opacity-50")}>
      <td className="px-4 py-3">
        <button onClick={toggleActive} className="inline-flex items-center gap-2" title="Randevu listesinde göster/gizle">
          <span className={cn("relative h-5 w-9 shrink-0 rounded-full transition-colors", active ? "bg-emerald-500" : "bg-slate-300")}>
            <span className={cn("absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all", active ? "left-4" : "left-0.5")} />
          </span>
        </button>
      </td>
      <td className="px-4 py-3 font-medium text-slate-700">{rule.name}</td>
      <td className="px-4 py-3">
        <div className="flex items-center gap-1.5">
          <Clock className="h-4 w-4 text-slate-400" />
          <Input
            type="number"
            min={0}
            value={buffer}
            onChange={(e) => { setBuffer(e.target.value); setDirty(true); }}
            className="h-9 w-20"
          />
          <span className="text-xs text-slate-400">dk</span>
        </div>
      </td>
      <td className="px-4 py-3">
        <Input
          value={note}
          onChange={(e) => { setNote(e.target.value); setDirty(true); }}
          placeholder="Örn. onam formu al, özel ilgilenilecek..."
          className="h-9"
        />
      </td>
      <td className="px-4 py-3 text-right">
        <Button
          size="sm"
          variant={dirty ? "default" : "outline"}
          onClick={save}
          disabled={pending || !dirty}
        >
          <Save className="h-4 w-4" />
          Kaydet
        </Button>
      </td>
    </tr>
  );
}

export function TreatmentRules({ treatments }: { treatments: Rule[] }) {
  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-[13px] font-bold uppercase tracking-wide text-slate-500">
              <th className="px-4 py-3">Göster</th>
              <th className="px-4 py-3">Tedavi / Hastalık</th>
              <th className="px-4 py-3">Randevu Boşluğu</th>
              <th className="px-4 py-3">Not / Uyarı</th>
              <th className="px-4 py-3 text-right">İşlem</th>
            </tr>
          </thead>
          <tbody>
            {treatments.map((t) => (
              <RuleRow key={t.id} rule={t} />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
