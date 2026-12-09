"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, Pencil, X, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { setAttentionNote } from "@/lib/actions/patients";

/**
 * Hasta "Dikkat" notu. Not varsa:
 *  - hasta profili her açıldığında POPUP (modal) olarak öne çıkar (mount'ta açılır),
 *  - kapatılınca da üstte kırmızı bir uyarı bandı olarak kalır.
 * Yetkili kullanıcılar notu ekleyebilir/düzenleyebilir/temizleyebilir.
 */
export function AttentionNote({
  patientId,
  note,
  canWrite,
}: {
  patientId: number;
  note: string | null;
  canWrite: boolean;
}) {
  const hasNote = !!(note && note.trim());
  const [popup, setPopup] = useState(hasNote); // mount'ta not varsa açık
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(note ?? "");
  const [pending, start] = useTransition();
  const router = useRouter();

  const save = (text: string) => {
    start(async () => {
      try {
        await setAttentionNote(patientId, text);
        toast.success(text.trim() ? "Dikkat notu kaydedildi." : "Dikkat notu temizlendi.");
        setEditing(false);
        setPopup(false);
        router.refresh();
      } catch {
        toast.error("Kaydedilemedi, tekrar deneyin.");
      }
    });
  };

  return (
    <>
      {/* Üstte kalıcı uyarı bandı (not varsa) */}
      {hasNote && (
        <div className="mb-4 flex items-start gap-3 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 ring-1 ring-rose-200">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-500" />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold uppercase tracking-wide text-rose-600">Dikkat</p>
            <p className="whitespace-pre-wrap break-words text-sm font-medium text-rose-900">{note}</p>
          </div>
          {canWrite && (
            <Button type="button" size="sm" variant="outline" onClick={() => { setValue(note ?? ""); setEditing(true); }}>
              <Pencil className="h-3.5 w-3.5" /> Düzenle
            </Button>
          )}
        </div>
      )}

      {/* Not yoksa: ekleme butonu (yetkili) */}
      {!hasNote && canWrite && (
        <div className="mb-4">
          <Button type="button" size="sm" variant="outline" onClick={() => { setValue(""); setEditing(true); }}>
            <Plus className="h-3.5 w-3.5" /> Dikkat notu ekle
          </Button>
        </div>
      )}

      {/* POPUP — profil açılışında öne çıkan uyarı */}
      {popup && hasNote && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
          role="alertdialog"
          aria-modal="true"
          onClick={() => setPopup(false)}
        >
          <div
            className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-rose-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 bg-gradient-to-r from-rose-600 to-rose-500 px-5 py-4 text-white">
              <AlertTriangle className="h-6 w-6 shrink-0" />
              <div className="flex-1">
                <h3 className="text-base font-bold">Dikkat — Bu Hasta İçin Uyarı</h3>
                <p className="text-xs text-white/80">Kayıtlı bir dikkat notu var</p>
              </div>
              <button type="button" onClick={() => setPopup(false)} className="rounded-lg p-1 text-white/80 hover:bg-white/15 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="px-5 py-5">
              <p className="whitespace-pre-wrap break-words text-[15px] font-medium leading-relaxed text-slate-800">{note}</p>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3">
              {canWrite && (
                <Button type="button" variant="outline" size="sm" onClick={() => { setValue(note ?? ""); setPopup(false); setEditing(true); }}>
                  <Pencil className="h-3.5 w-3.5" /> Düzenle
                </Button>
              )}
              <Button type="button" size="sm" onClick={() => setPopup(false)}>Anladım</Button>
            </div>
          </div>
        </div>
      )}

      {/* DÜZENLEME dialog'u */}
      {editing && (
        <div
          className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-900/60 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => !pending && setEditing(false)}
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl ring-1 ring-slate-200" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-rose-500" />
              <h3 className="font-semibold text-slate-900">Dikkat Notu</h3>
            </div>
            <p className="mb-2 text-xs text-slate-500">
              Sıkıntılı/özel dikkat gerektiren hasta için not yazın. Bu not, hasta profili her açıldığında
              popup olarak öne çıkar.
            </p>
            <textarea
              className="h-32 w-full resize-none rounded-xl border border-slate-300 p-3 text-sm text-slate-800 outline-none focus:border-rose-400 focus:ring-2 focus:ring-rose-100"
              placeholder="Örn: Agresif üsluplu, fiyat pazarlığı yapıyor, randevuya sık gelmiyor…"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              maxLength={1000}
              autoFocus
              disabled={pending}
            />
            <div className="mt-4 flex items-center justify-between gap-2">
              <div>
                {hasNote && (
                  <Button type="button" variant="outline" size="sm" onClick={() => save("")} disabled={pending}
                    className="border-rose-200 text-rose-600 hover:bg-rose-50">
                    <Trash2 className="h-3.5 w-3.5" /> Temizle
                  </Button>
                )}
              </div>
              <div className="flex gap-2">
                <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(false)} disabled={pending}>Vazgeç</Button>
                <Button type="button" size="sm" onClick={() => save(value)} disabled={pending || !value.trim()}>Kaydet</Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
