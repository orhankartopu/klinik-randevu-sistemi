"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { saveKbEntry } from "@/lib/actions/kb-review";

type Row = {
  id: string;
  cond: string | null;
  aspect: string;
  question: string;
  answer: string;
  origAnswer: string;
  link: string | null;
  status: string;
  note: string | null;
  updatedBy: string | null;
};

const COND_LABEL: Record<string, string> = {
  _global: "Klinik geneli (konum, saat, doktor, fiyat, seyahat…)",
  hemorrhoid: "Hemoroid",
  fissure: "Anal fissür",
  fistula: "Anal fistül",
  pilonidal: "Pilonidal sinüs (kıl dönmesi)",
  wart: "Genital siğil",
  bleeding: "Rektal kanama",
  abscess: "Anal apse",
  hidradenitis: "Hidradenit süpürativa",
  prolapse: "Rektal prolapsus",
};
const COND_ORDER = Object.keys(COND_LABEL);

const STATUS: Record<string, { label: string; cls: string }> = {
  pending: { label: "Bekliyor", cls: "bg-slate-100 text-slate-600" },
  approved: { label: "Onaylı", cls: "bg-emerald-100 text-emerald-700" },
  needs_revision: { label: "Revizyon", cls: "bg-amber-100 text-amber-700" },
};

function Item({ row }: { row: Row }) {
  const [answer, setAnswer] = useState(row.answer);
  const [note, setNote] = useState(row.note ?? "");
  const [status, setStatus] = useState(row.status);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();
  const dirty = answer !== row.answer || note !== (row.note ?? "");

  function save(newStatus: "pending" | "approved" | "needs_revision") {
    start(async () => {
      const res = await saveKbEntry({ id: row.id, answer, status: newStatus, note });
      if (res?.error) {
        toast.error(res.error);
        return;
      }
      setStatus(newStatus);
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    });
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[11px] uppercase tracking-wide text-slate-400">
            {row.id} · {row.aspect}
          </div>
          <div className="font-semibold text-slate-800">{row.question}</div>
        </div>
        <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${STATUS[status]?.cls ?? ""}`}>
          {STATUS[status]?.label ?? status}
        </span>
      </div>

      <Textarea
        className="mt-3 min-h-[120px] text-sm leading-relaxed"
        value={answer}
        onChange={(e) => setAnswer(e.target.value)}
      />
      <input
        className="mt-2 w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
        placeholder="Not (opsiyonel) — neyi değiştirdiniz, ne eksik?"
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={() => save("approved")} disabled={pending}>
          {dirty ? "Düzelt + Onayla" : "Onayla"}
        </Button>
        <Button size="sm" variant="outline" onClick={() => save("needs_revision")} disabled={pending}>
          Revizyon gerek
        </Button>
        <Button size="sm" variant="ghost" onClick={() => save("pending")} disabled={pending}>
          Sadece kaydet
        </Button>
        {row.link && (
          <a
            className="ml-1 text-xs text-sky-600 underline"
            href={`https://avrupacerrahi.net${row.link}`}
            target="_blank"
            rel="noreferrer"
          >
            kaynak sayfa
          </a>
        )}
        {dirty && <span className="text-xs text-amber-600">kaydedilmemiş değişiklik</span>}
        {saved && <span className="text-xs text-emerald-600">✓ kaydedildi</span>}
        {row.updatedBy && !dirty && !saved && (
          <span className="text-xs text-slate-400">son: {row.updatedBy}</span>
        )}
      </div>
    </div>
  );
}

export function KbReviewList({ rows }: { rows: Row[] }) {
  const [q, setQ] = useState("");
  const [onlyPending, setOnlyPending] = useState(false);

  const groups: Record<string, Row[]> = {};
  for (const r of rows) {
    const k = r.cond ?? "_global";
    (groups[k] ??= []).push(r);
  }
  const keys = Object.keys(groups).sort(
    (a, b) => (COND_ORDER.indexOf(a) + 1 || 99) - (COND_ORDER.indexOf(b) + 1 || 99),
  );
  const ql = q.trim().toLowerCase();

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <input
          className="w-full max-w-sm rounded-md border border-slate-200 px-3 py-2 text-sm"
          placeholder="Ara: soru ya da cevap içinde…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={onlyPending} onChange={(e) => setOnlyPending(e.target.checked)} />
          Sadece bekleyenler
        </label>
      </div>

      {keys.map((k) => {
        const items = groups[k].filter((r) => {
          if (onlyPending && r.status !== "pending") return false;
          if (ql && !(r.question + " " + r.answer).toLowerCase().includes(ql)) return false;
          return true;
        });
        if (!items.length) return null;
        return (
          <section key={k} className="mb-8">
            <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-slate-500">
              {COND_LABEL[k] ?? k} <span className="text-slate-300">({items.length})</span>
            </h2>
            <div className="grid gap-3">
              {items.map((r) => (
                <Item key={r.id} row={r} />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
