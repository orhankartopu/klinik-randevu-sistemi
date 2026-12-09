"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { Check, Circle, BellRing, PhoneCall, ChevronDown } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn, formatDate } from "@/lib/utils";
import { markReminderDone, setRecallStatus } from "@/lib/actions/followups";

type Reminder = {
  id: number;
  remindAt: string;
  note: string;
  isDone: boolean;
  patientId: number | null;
  patientName: string | null;
  repName: string | null;
};
type Recall = {
  id: number;
  recallAt: string;
  note: string | null;
  status: "bekliyor" | "arandi" | "ulasilamadi" | "kapandi";
  patientId: number | null;
  patientName: string | null;
  repName: string | null;
};

const RECALL_STATUS: Record<Recall["status"], { label: string; variant: "default" | "emerald" | "amber" | "slate" }> = {
  bekliyor: { label: "Bekliyor", variant: "default" },
  arandi: { label: "Arandı", variant: "emerald" },
  ulasilamadi: { label: "Ulaşılamadı", variant: "amber" },
  kapandi: { label: "Kapandı", variant: "slate" },
};

export function RemindersList({ items }: { items: Reminder[] }) {
  const router = useRouter();
  const [, start] = useTransition();

  const toggle = (id: number, done: boolean) => {
    start(async () => {
      await markReminderDone(id, done);
      toast.success(done ? "Tamamlandı." : "Geri alındı.");
      router.refresh();
    });
  };

  if (items.length === 0) return <EmptyState icon={BellRing} text="Hatırlatma yok." />;

  return (
    <ul className="space-y-2">
      {items.map((r) => (
        <li
          key={r.id}
          className={cn(
            "flex items-start gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70 transition-opacity",
            r.isDone && "opacity-55",
          )}
        >
          <button
            onClick={() => toggle(r.id, !r.isDone)}
            className={cn(
              "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition-colors",
              r.isDone
                ? "border-emerald-500 bg-emerald-500 text-white"
                : "border-slate-300 text-transparent hover:border-teal-brand",
            )}
          >
            {r.isDone ? <Check className="h-3.5 w-3.5" /> : <Circle className="h-2 w-2" />}
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              {r.patientId ? (
                <Link
                  href={`/hastalar/${r.patientId}`}
                  className={cn("font-medium text-slate-700 hover:text-brand-600", r.isDone && "line-through")}
                >
                  {r.patientName ?? "Genel"}
                </Link>
              ) : (
                <span className="font-medium text-slate-700">Genel</span>
              )}
              <span className="shrink-0 text-xs text-slate-400">
                {formatDate(r.remindAt)}
              </span>
            </div>
            <p className="mt-0.5 text-sm text-slate-500">{r.note}</p>
            <p className="mt-1 text-[11px] text-slate-400">{r.repName ?? "-"}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function RecallsList({ items }: { items: Recall[] }) {
  const router = useRouter();
  const [, start] = useTransition();

  const change = (id: number, status: Recall["status"]) => {
    start(async () => {
      await setRecallStatus(id, status);
      toast.success("Durum güncellendi.");
      router.refresh();
    });
  };

  if (items.length === 0) return <EmptyState icon={PhoneCall} text="Tekrar arama yok." />;

  return (
    <ul className="space-y-2">
      {items.map((r) => (
        <li
          key={r.id}
          className="flex items-start gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70"
        >
          <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-500">
            <PhoneCall className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              {r.patientId ? (
                <Link
                  href={`/hastalar/${r.patientId}`}
                  className="font-medium text-slate-700 hover:text-brand-600"
                >
                  {r.patientName ?? "-"}
                </Link>
              ) : (
                <span className="font-medium text-slate-700">-</span>
              )}
              <span className="shrink-0 text-xs text-slate-400">
                {formatDate(r.recallAt)}
              </span>
            </div>
            {r.note && <p className="mt-0.5 text-sm text-slate-500">{r.note}</p>}
            <div className="mt-2 flex items-center justify-between">
              <span className="text-[11px] text-slate-400">{r.repName ?? "-"}</span>
              <DropdownMenu>
                <DropdownMenuTrigger className="inline-flex items-center gap-1 focus:outline-none">
                  <Badge variant={RECALL_STATUS[r.status].variant}>
                    {RECALL_STATUS[r.status].label}
                  </Badge>
                  <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {(Object.keys(RECALL_STATUS) as Recall["status"][]).map((s) => (
                    <DropdownMenuItem key={s} onClick={() => change(r.id, s)}>
                      {RECALL_STATUS[s].label}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

function EmptyState({
  icon: Icon,
  text,
}: {
  icon: React.ComponentType<{ className?: string }>;
  text: string;
}) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl bg-white py-16 text-center shadow-sm ring-1 ring-slate-200/70">
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
        <Icon className="h-7 w-7" />
      </div>
      <p className="text-sm text-slate-400">{text}</p>
    </div>
  );
}
