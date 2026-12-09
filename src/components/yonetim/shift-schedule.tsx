"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Clock, UserCheck, ShieldCheck, ShieldOff } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { setShiftAssignment, setShiftRulesEnabled } from "@/lib/actions/settings";
import { SHIFT_SLOTS, type ShiftSlot } from "@/lib/shift";

type Rep = { id: number; name: string };
const NONE = "__none__";

export function ShiftSchedule({
  reps,
  assignments,
  dutySlot,
  dutyName,
  rulesEnabled,
}: {
  reps: Rep[];
  assignments: Record<string, number | null>;
  dutySlot: ShiftSlot;
  dutyName: string | null;
  rulesEnabled: boolean;
}) {
  const [pending, start] = useTransition();
  const [enabled, setEnabled] = useState(rulesEnabled);
  const [togglePending, startToggle] = useTransition();

  const toggleRules = (next: boolean) => {
    setEnabled(next);
    startToggle(async () => {
      try {
        await setShiftRulesEnabled(next);
        toast.success(next ? "Nöbetçi kuralları AKTİF edildi." : "Nöbetçi kuralları PASİF edildi.");
      } catch {
        setEnabled(!next);
        toast.error("Değişiklik kaydedilemedi.");
      }
    });
  };
  const [local, setLocal] = useState<Record<string, string>>(() => {
    const m: Record<string, string> = {};
    for (const s of SHIFT_SLOTS) m[s.key] = assignments[s.key] ? String(assignments[s.key]) : NONE;
    return m;
  });

  const change = (slot: string, value: string) => {
    setLocal((p) => ({ ...p, [slot]: value }));
    start(async () => {
      const res = await setShiftAssignment(slot, value === NONE ? null : Number(value));
      if (res && "error" in res && res.error) toast.error(res.error);
      else toast.success("Nöbet güncellendi.");
    });
  };

  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
      {/* Ana şalter: nöbetçi kuralları aktif/pasif */}
      <div
        className={cn(
          "mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3 ring-1",
          enabled ? "bg-slate-50 ring-slate-200" : "bg-amber-50 ring-amber-200",
        )}
      >
        <div className="flex items-center gap-2.5">
          {enabled ? (
            <ShieldCheck className="h-5 w-5 shrink-0 text-emerald-600" />
          ) : (
            <ShieldOff className="h-5 w-5 shrink-0 text-amber-600" />
          )}
          <div className="text-sm">
            <div className="font-semibold text-slate-800">
              Nöbetçi kuralları: {enabled ? "AKTİF" : "PASİF"}
            </div>
            <div className="text-[12px] text-slate-500">
              {enabled
                ? "Temsilciler yalnızca kendi vardiyalarında işlem yapabilir; vardiya dışı engellenir."
                : "Vardiya dışı engelleme ve uyarılar devre dışı — herkes her saat işlem yapabilir."}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => toggleRules(!enabled)}
          disabled={togglePending}
          role="switch"
          aria-checked={enabled}
          className={cn(
            "relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors disabled:opacity-50",
            enabled ? "bg-emerald-500" : "bg-slate-300",
          )}
        >
          <span
            className={cn(
              "inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform",
              enabled ? "translate-x-6" : "translate-x-1",
            )}
          />
        </button>
      </div>

      {enabled && (
        <div className="mb-4 flex items-center gap-2 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800 ring-1 ring-emerald-100">
          <UserCheck className="h-4 w-4 shrink-0" />
          <span>
            Şu an nöbetçi:{" "}
            <strong>{dutyName ?? "atanmamış"}</strong>. Çizelgede adı geçen temsilciler
            yalnızca kendi vardiyalarında işlem yapabilir.
          </span>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {SHIFT_SLOTS.map((s) => {
          const isDuty = s.key === dutySlot;
          return (
            <div
              key={s.key}
              className={cn(
                "flex items-center gap-3 rounded-xl border p-3",
                isDuty ? "border-emerald-300 bg-emerald-50/50" : "border-slate-200",
              )}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <p className="text-sm font-semibold text-slate-700">{s.label}</p>
                  {isDuty && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                      <Clock className="h-3 w-3" /> ŞİMDİ
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-400">{s.hint}</p>
              </div>
              <Select value={local[s.key]} onValueChange={(v) => change(s.key, v)} disabled={pending}>
                <SelectTrigger className="w-40 bg-white">
                  <SelectValue placeholder="Boş" />
                </SelectTrigger>
                <SelectContent className="max-h-72">
                  <SelectItem value={NONE}>Boş</SelectItem>
                  {reps.map((r) => (
                    <SelectItem key={r.id} value={String(r.id)}>
                      {r.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          );
        })}
      </div>
    </div>
  );
}
