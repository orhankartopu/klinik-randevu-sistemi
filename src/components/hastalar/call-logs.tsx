import { PhoneIncoming, PhoneOutgoing, Play, Headphones } from "lucide-react";
import { cn, formatDateTime } from "@/lib/utils";

export type CallLogRow = {
  id: number;
  direction: string;
  agentName: string | null;
  queueName: string | null;
  durationSec: number | null;
  callResult: string | null;
  recordingUrl: string | null;
  status: string;
  startedAt: Date | null;
  createdAt: Date;
  summary?: string | null;
  transcript?: string | null;
};

function fmtDur(sec: number | null): string {
  if (!sec || sec <= 0) return "-";
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

const RESULT_STYLE: Record<string, string> = {
  görüşüldü: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  ulaşılamadı: "bg-rose-50 text-rose-600 ring-rose-200",
};

export function CallLogs({ logs }: { logs: CallLogRow[] }) {
  return (
    <div className="relative rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
      <div className="absolute -top-3.5 left-5">
        <span className="inline-flex items-center gap-1.5 rounded-lg bg-violet-50 px-5 py-2.5 text-sm font-semibold text-violet-700 ring-1 ring-inset ring-violet-200">
          <Headphones className="h-4 w-4" />
          Çağrı Kayıtları
          <span className="ml-1 rounded-md bg-violet-100 px-1.5 py-0.5 text-[10px] font-medium text-violet-600">Astera</span>
        </span>
      </div>
      <div className="p-5 pt-9">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] border-separate border-spacing-0 text-sm">
            <thead>
              <tr className="bg-violet-500">
                <th className="rounded-l-lg px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-white">Tarih / Saat</th>
                <th className="px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-white">Yön</th>
                <th className="px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-white">Temsilci</th>
                <th className="px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-white">Kuyruk</th>
                <th className="px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-white">Süre</th>
                <th className="px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-white">Sonuç</th>
                <th className="rounded-r-lg px-4 py-2.5 text-right text-xs font-semibold uppercase tracking-wide text-white">Kayıt</th>
              </tr>
            </thead>
            <tbody>
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="rounded-b-lg bg-slate-50 px-4 py-5 text-center text-sm text-slate-400">
                    Henüz çağrı kaydı yok.
                  </td>
                </tr>
              ) : (
                logs.flatMap((c) => {
                  const inbound = c.direction !== "outbound";
                  const rows = [
                    <tr key={c.id} className="border-b border-slate-100 odd:bg-slate-50/60">
                      <td className="px-4 py-3 font-semibold text-slate-700">
                        {formatDateTime(c.startedAt ?? c.createdAt)}
                      </td>
                      <td className="px-4 py-3">
                        <span className={cn("inline-flex items-center gap-1.5 text-xs font-medium", inbound ? "text-sky-600" : "text-indigo-600")}>
                          {inbound ? <PhoneIncoming className="h-3.5 w-3.5" /> : <PhoneOutgoing className="h-3.5 w-3.5" />}
                          {inbound ? "Gelen" : "Giden"}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-600">{c.agentName ?? "-"}</td>
                      <td className="px-4 py-3 text-slate-500">{c.queueName ?? "-"}</td>
                      <td className="px-4 py-3 tabular-nums text-slate-600">{fmtDur(c.durationSec)}</td>
                      <td className="px-4 py-3">
                        {c.callResult ? (
                          <span className={cn("inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset", RESULT_STYLE[c.callResult] ?? "bg-slate-100 text-slate-600 ring-slate-200")}>
                            {c.callResult}
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400">{c.status === "started" ? "Devam ediyor" : "-"}</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {c.recordingUrl && c.recordingUrl.startsWith("/api/recording/") ? (
                          <a
                            href={c.recordingUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-full bg-violet-500 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-violet-600"
                          >
                            <Play className="h-3.5 w-3.5" />
                            Dinle
                          </a>
                        ) : (
                          <span className="text-xs text-slate-300">-</span>
                        )}
                      </td>
                    </tr>,
                  ];
                  if (c.summary) {
                    rows.push(
                      <tr key={`${c.id}-ai`} className="border-b border-slate-100">
                        <td colSpan={7} className="bg-violet-50/70 px-4 py-3">
                          <div className="flex items-start gap-2 text-sm text-violet-900">
                            <span className="mt-0.5 shrink-0 rounded-md bg-violet-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                              AI
                            </span>
                            <div className="min-w-0">
                              <p className="leading-relaxed">{c.summary}</p>
                              {c.transcript ? (
                                <details className="mt-1.5">
                                  <summary className="cursor-pointer text-xs font-medium text-violet-600 hover:underline">
                                    Görüşme dökümünü göster
                                  </summary>
                                  <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-slate-500">
                                    {c.transcript}
                                  </p>
                                </details>
                              ) : null}
                            </div>
                          </div>
                        </td>
                      </tr>,
                    );
                  }
                  return rows;
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
