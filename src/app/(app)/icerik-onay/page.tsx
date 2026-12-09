import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { kbEntries } from "@/lib/db/schema";
import { requireBotPanel } from "@/lib/data/bot-access";
import { BOT_LANGS, BOT_LANG_LABEL } from "@/lib/bot-langs";
import { PageHeader } from "@/components/page-header";
import { KbReviewList } from "@/components/kb-onay/kb-review-list";

export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;
const s = (v: string | string[] | undefined) => (typeof v === "string" && v ? v : undefined);

export default async function IcerikOnayPage({
  searchParams,
}: {
  searchParams: Promise<SP>;
}) {
  const { allowed } = await requireBotPanel();
  const sp = await searchParams;

  // İçeriği olan diller (şu an yalnız 'en'). Admin bunları görür; dil sorumlusu
  // kendi atanmış dil(ler)ini görür — içerik yoksa boş liste + bilgi notu.
  const contentLangRows = await db.selectDistinct({ lang: kbEntries.lang }).from(kbEntries);
  const contentLangs = contentLangRows.map((r) => r.lang);

  const visibleKeys =
    allowed === null
      ? BOT_LANGS.map((l) => l.key).filter((k) => contentLangs.includes(k))
      : allowed;
  const tabs = (visibleKeys.length ? visibleKeys : ["en"]).map((k) => ({
    key: k,
    label: BOT_LANG_LABEL[k] ?? k.toUpperCase(),
  }));

  const defaultLang = tabs[0]?.key ?? "en";
  let dil = s(sp.dil) ?? defaultLang;
  // İzin dışı / içeriği olmayan bir dil seçilirse varsayılana düş.
  if (!tabs.some((t) => t.key === dil)) dil = defaultLang;

  const rows = await db
    .select()
    .from(kbEntries)
    .where(eq(kbEntries.lang, dil))
    .orderBy(asc(kbEntries.cond), asc(kbEntries.aspect), asc(kbEntries.id));

  const total = rows.length;
  const approved = rows.filter((r) => r.status === "approved").length;
  const revision = rows.filter((r) => r.status === "needs_revision").length;

  const mkHref = (d: string) =>
    d === defaultLang ? "/icerik-onay" : `/icerik-onay?dil=${encodeURIComponent(d)}`;

  return (
    <div className="p-4 sm:p-6">
      <PageHeader
        title="İçerik Onayı — Yapay Zekâ Asistanı"
        subtitle={`${BOT_LANG_LABEL[dil] ?? dil.toUpperCase()} · ${total} cevap · ${approved} onaylı · ${revision} revizyon · ${total - approved - revision} bekliyor`}
      />

      {tabs.length > 1 && (
        <div className="mb-4 flex flex-wrap gap-1.5">
          {tabs.map((t) => {
            const active = dil === t.key;
            return (
              <Link
                key={t.key}
                href={mkHref(t.key)}
                className={`rounded-lg border px-4 py-2 text-sm font-semibold transition ${
                  active
                    ? "border-sky-500 bg-sky-500 text-white shadow-sm"
                    : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-800"
                }`}
              >
                {t.label}
              </Link>
            );
          })}
        </div>
      )}

      <p className="mb-5 max-w-3xl text-sm text-slate-500">
        avrupacerrahi.net sitesindeki yapay zekâ asistanının hastalara verdiği hazır cevaplar.
        Her cevabı okuyun; doğruysa <b>Onayla</b>, düzeltmek istiyorsanız metni değiştirip{" "}
        <b>Onayla</b>, sonra bakmak için <b>Revizyon gerek</b> deyin. Onaylı metinler bir
        sonraki yayında asistana uygulanır.
      </p>

      {rows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-8 text-center text-sm text-slate-500">
          Bu dilde onaylanacak içerik henüz yok.
        </div>
      ) : (
        <KbReviewList rows={rows as unknown as never[]} />
      )}
    </div>
  );
}
