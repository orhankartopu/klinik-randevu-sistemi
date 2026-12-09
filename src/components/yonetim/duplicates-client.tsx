"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Merge, Loader2, CheckCircle2, ArrowRight, Phone, CalendarClock, MessageSquare, StickyNote, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogFooter, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { mergePatients } from "@/lib/actions/duplicates";

type DupPatient = {
  id: number; fullName: string; phone: string; createdAt: string;
  repName: string | null; apptCount: number; ivCount: number; hasNote: boolean;
};
type DupGroup = { key: string; patients: DupPatient[] };

const fmt = (d: string) => new Date(d).toLocaleDateString("tr-TR", { day: "2-digit", month: "2-digit", year: "2-digit" });
// Önerilen ana kayıt: en çok geçmiş (randevu+görüşme), eşitse en eski.
const suggestPrimary = (ps: DupPatient[]) =>
  [...ps].sort((a, b) => (b.apptCount + b.ivCount) - (a.apptCount + a.ivCount) || +new Date(a.createdAt) - +new Date(b.createdAt))[0]?.id;

export function DuplicatesClient({
  groups,
  total,
  page,
  totalPages,
}: {
  groups: DupGroup[];
  total: number;
  page: number;
  totalPages: number;
}) {
  const router = useRouter();
  if (total === 0) {
    return (
      <div className="rounded-2xl bg-white p-10 text-center shadow-sm ring-1 ring-slate-200/70">
        <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-400" />
        <p className="mt-2 text-sm font-medium text-slate-600">Mükerrer kayıt yok 🎉</p>
        <p className="text-xs text-slate-400">Aynı telefona sahip birden çok hasta kaydı bulunamadı.</p>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-600"><b>{total}</b> mükerrer grup · sayfa {page}/{totalPages}</p>
        <span className="text-xs text-slate-400">Sahte/placeholder numaralar (ör. 5555555555) hariç tutuldu.</span>
      </div>
      {groups.map((g) => <GroupCard key={g.key} group={g} />)}

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-2 pt-2">
          <button
            disabled={page <= 1}
            onClick={() => router.push(`?tab=birlestir&page=${page - 1}`)}
            className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-600 disabled:opacity-40 hover:bg-slate-50"
          >
            <ChevronLeft className="h-4 w-4" /> Önceki
          </button>
          <span className="text-sm text-slate-500">{page} / {totalPages}</span>
          <button
            disabled={page >= totalPages}
            onClick={() => router.push(`?tab=birlestir&page=${page + 1}`)}
            className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-600 disabled:opacity-40 hover:bg-slate-50"
          >
            Sonraki <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
}

function GroupCard({ group }: { group: DupGroup }) {
  const router = useRouter();
  const [primaryId, setPrimaryId] = useState<number>(suggestPrimary(group.patients) ?? group.patients[0].id);
  const [confirm, setConfirm] = useState<DupPatient | null>(null);
  const [busy, start] = useTransition();

  const primary = group.patients.find((p) => p.id === primaryId)!;
  const others = group.patients.filter((p) => p.id !== primaryId);

  const doMerge = (dup: DupPatient) => {
    start(async () => {
      const res = await mergePatients(primaryId, dup.id);
      setConfirm(null);
      if (res?.error) { toast.error(res.error); return; }
      toast.success(`${dup.fullName} → ${primary.fullName} birleştirildi.`);
      router.refresh();
    });
  };

  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
      <div className="mb-3 flex items-center gap-2 text-sm text-slate-500">
        <Phone className="h-4 w-4 text-slate-400" />
        <span className="font-mono font-semibold text-slate-700">…{group.key}</span>
        <span className="text-slate-300">·</span>
        <span>{group.patients.length} kayıt</span>
      </div>

      <div className="space-y-2">
        {group.patients.map((p) => {
          const isPrimary = p.id === primaryId;
          return (
            <div
              key={p.id}
              className={`flex flex-wrap items-center gap-3 rounded-xl border p-3 ${isPrimary ? "border-emerald-300 bg-emerald-50/40" : "border-slate-200"}`}
            >
              <label className="flex cursor-pointer items-center gap-2">
                <input type="radio" name={`primary-${group.key}`} checked={isPrimary} onChange={() => setPrimaryId(p.id)} className="h-4 w-4 accent-emerald-600" />
                <span className="text-xs font-semibold text-slate-500">{isPrimary ? "ANA KAYIT" : "birleşecek"}</span>
              </label>

              <Link href={`/hastalar/${p.id}`} className="min-w-0 font-semibold text-brand-600 hover:underline">
                {p.fullName} <span className="text-xs font-normal text-slate-400">#{p.id}</span>
              </Link>

              <span className="text-xs text-slate-400">{p.phone}</span>

              <div className="ml-auto flex items-center gap-3 text-xs text-slate-500">
                <span className="inline-flex items-center gap-1"><CalendarClock className="h-3.5 w-3.5" />{p.apptCount}</span>
                <span className="inline-flex items-center gap-1"><MessageSquare className="h-3.5 w-3.5" />{p.ivCount}</span>
                {p.hasNote && <StickyNote className="h-3.5 w-3.5 text-amber-500" />}
                <span>{fmt(p.createdAt)}</span>
                {p.repName && <span className="hidden sm:inline">· {p.repName}</span>}
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-3 flex items-center justify-between">
        <p className="text-xs text-slate-400">Radyo ile <b>kalacak</b> kaydı seç; diğerlerini ana kayda birleştir.</p>
        <div className="flex flex-wrap gap-2">
          {others.map((o) => (
            <Button key={o.id} variant="outline" size="sm" onClick={() => setConfirm(o)} disabled={busy}>
              <Merge className="h-4 w-4" /> {o.fullName} birleştir
            </Button>
          ))}
        </div>
      </div>

      {/* Onay */}
      <Dialog open={!!confirm} onOpenChange={(o) => !o && setConfirm(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Kayıtları birleştir?</DialogTitle>
            <DialogDescription>Bu işlem geri alınamaz.</DialogDescription>
          </DialogHeader>
          {confirm && (
            <div className="space-y-3 text-sm">
              <div className="flex items-center justify-center gap-3 rounded-xl bg-slate-50 p-3">
                <div className="text-center">
                  <p className="text-xs text-rose-500">SİLİNECEK</p>
                  <p className="font-semibold text-slate-700">{confirm.fullName}</p>
                  <p className="text-xs text-slate-400">#{confirm.id}</p>
                </div>
                <ArrowRight className="h-5 w-5 text-slate-400" />
                <div className="text-center">
                  <p className="text-xs text-emerald-600">KALACAK</p>
                  <p className="font-semibold text-slate-700">{primary.fullName}</p>
                  <p className="text-xs text-slate-400">#{primary.id}</p>
                </div>
              </div>
              <p className="text-slate-600">
                <b>{confirm.fullName}</b> kaydındaki tüm randevu, görüşme, hatırlatma, tekrar-ara, çağrı ve log
                kayıtları <b>{primary.fullName}</b> kaydına taşınacak; ana kayıttaki boş alanlar (TC, 2. telefon,
                e-posta, il, sigorta, not) doldurulacak. Sonra mükerrer kayıt silinecek.
              </p>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirm(null)} disabled={busy}>Vazgeç</Button>
            <Button variant="teal" onClick={() => confirm && doMerge(confirm)} disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Merge className="h-4 w-4" />} Birleştir
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
