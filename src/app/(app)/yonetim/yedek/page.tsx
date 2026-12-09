import { notFound } from "next/navigation";
import { ShieldCheck, Clock, HardDriveDownload, Download, CalendarClock, CheckCircle2 } from "lucide-react";
import { requireAdmin } from "@/lib/auth";
import { listBackups } from "@/lib/data/backups";
import { PageHeader } from "@/components/page-header";
import { BackupButton } from "@/components/yonetim/backup-button";

const fmtSize = (b: number) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const fmtDate = (iso: string) =>
  new Date(iso).toLocaleString("tr-TR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

export default async function YedekPage() {
  const session = await requireAdmin();
  if (session.role !== "superadmin") notFound(); // yedek = süperadmin

  const backups = await listBackups();
  const latest = backups[0];

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageHeader
        title="Veritabanı Yedeği"
        subtitle="Anlık yedek indir veya her gece otomatik alınan yedekleri gör"
      />

      {/* Anlık yedek */}
      <div className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200/70">
        <div className="flex items-start gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
            <HardDriveDownload className="h-6 w-6" />
          </div>
          <div className="min-w-0">
            <p className="font-semibold text-slate-800">Anlık tam yedek</p>
            <p className="mt-1 text-sm text-slate-500">
              O anki veritabanının tam kopyasını (pg_dump) oluşturur, sıkıştırır ve
              <code className="mx-1 rounded bg-slate-100 px-1 text-xs">.sql.gz</code> olarak indirir.
            </p>
          </div>
        </div>
        <div className="mt-5"><BackupButton /></div>
      </div>

      {/* Otomatik yedekler */}
      <div className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200/70">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CalendarClock className="h-5 w-5 text-slate-400" />
            <p className="font-semibold text-slate-800">Otomatik Yedekler</p>
          </div>
          <span className="text-xs text-slate-400">Her gece 03:00 · son 14 gün saklanır</span>
        </div>

        {backups.length === 0 ? (
          <div className="rounded-xl bg-slate-50 p-6 text-center text-sm text-slate-500 ring-1 ring-slate-200/60">
            Henüz otomatik yedek yok. İlk yedek bu gece 03:00'te alınacak
            <span className="text-slate-400"> (veya sunucudan elle tetiklenebilir).</span>
          </div>
        ) : (
          <>
            <div className="mb-3 flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-700 ring-1 ring-emerald-100">
              <CheckCircle2 className="h-4 w-4" />
              En güncel yedek: <b>{fmtDate(latest.mtime)}</b> · {fmtSize(latest.size)}
            </div>
            <div className="divide-y divide-slate-100">
              {backups.map((b) => (
                <div key={b.name} className="flex items-center justify-between py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-700">{fmtDate(b.mtime)}</p>
                    <p className="truncate font-mono text-[11px] text-slate-400">{b.name} · {fmtSize(b.size)}</p>
                  </div>
                  <a
                    href={`/api/yedek/dosya/${encodeURIComponent(b.name)}`}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-50 hover:text-brand-600"
                  >
                    <Download className="h-3.5 w-3.5" /> İndir
                  </a>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      <div className="rounded-2xl bg-white p-4 text-sm text-slate-500 shadow-sm ring-1 ring-slate-200/70">
        <p className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-emerald-500" /> Yalnızca süper admin görebilir/indirebilir; her indirme denetim günlüğüne kaydedilir.</p>
        <p className="mt-2 flex items-center gap-2"><Clock className="h-4 w-4 text-slate-400" /> Geri yükleme: <code className="rounded bg-slate-100 px-1 text-xs">gunzip -c dosya.sql.gz | docker exec -i db-randevu psql -U acrandevu -d acrandevu</code></p>
      </div>
    </div>
  );
}
