import Link from "next/link";
import { getBotKayitlari, getBotAnalytics } from "@/lib/data/bot-kayitlari";
import { requireBotPanel } from "@/lib/data/bot-access";
import { BOT_LANGS, BOT_LANG_SHORT, BOT_LANG_LABEL } from "@/lib/bot-langs";
import { PageHeader } from "@/components/page-header";

type SP = Record<string, string | string[] | undefined>;
const s = (v: string | string[] | undefined) => (typeof v === "string" && v ? v : undefined);

const OUTCOME_BADGE: Record<string, { label: string; cls: string }> = {
  dolduruldu: { label: "Sadece doldurdu", cls: "bg-slate-100 text-slate-600" },
  aradi: { label: "Aradı", cls: "bg-sky-100 text-sky-700" },
  whatsapp: { label: "WhatsApp", cls: "bg-emerald-100 text-emerald-700" },
};

// Şikayet (conditionKey) → okunur etiket. Bilinmeyen anahtar olduğu gibi gösterilir.
const COND_LABEL: Record<string, string> = {
  hemoroid: "Hemoroid", hemorrhoid: "Hemoroid", basur: "Hemoroid",
  fissur: "Anal fissür", fissure: "Anal fissür",
  fistul: "Anal fistül", fistula: "Anal fistül",
  apse: "Anal apse", abscess: "Anal apse",
  kil: "Kıl dönmesi", pilonidal: "Kıl dönmesi",
  kopekmemesi: "Hidradenit", hidradenitis: "Hidradenit",
  prolapsus: "Rektal prolapsus", prolapse: "Rektal prolapsus",
  sigil: "Genital siğil", wart: "Genital siğil",
  bleeding: "Rektal kanama",
  genel: "Genel / klinik", hemoroid_fissur: "Hemoroid + fissür",
};

// Ülke kodu → Türkçe ad.
const COUNTRY_LABEL: Record<string, string> = {
  TR: "Türkiye", RO: "Romanya", BG: "Bulgaristan", SA: "Suudi Arabistan", IR: "İran",
  AZ: "Azerbaycan", RS: "Sırbistan", CH: "İsviçre", DE: "Almanya", GB: "İngiltere",
  FR: "Fransa", BY: "Belarus", UA: "Ukrayna", RU: "Rusya", IT: "İtalya", GR: "Yunanistan",
  AL: "Arnavutluk", NL: "Hollanda", BE: "Belçika", AT: "Avusturya", US: "ABD", LR: "Liberya",
  MK: "K. Makedonya", XK: "Kosovo", ME: "Karadağ", SE: "İsveç", NO: "Norveç", PL: "Polonya",
};

const SOURCE_META: Record<string, { label: string; cls: string }> = {
  reklam: { label: "Reklam", cls: "bg-amber-500" },
  organik: { label: "Organik arama", cls: "bg-emerald-500" },
  sosyal: { label: "Sosyal medya", cls: "bg-violet-500" },
  direkt: { label: "Direkt", cls: "bg-sky-500" },
  diger: { label: "Diğer", cls: "bg-slate-400" },
  bilinmiyor: { label: "Bilinmiyor (eski kayıt)", cls: "bg-slate-300" },
};

const fmt = (d: Date | null) =>
  d
    ? new Date(d).toLocaleString("tr-TR", {
        day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit",
      })
    : "—";

const prettyPage = (p: string) => {
  let out = p;
  try { out = decodeURIComponent(p); } catch { /* noop */ }
  return out.length > 60 ? out.slice(0, 58) + "…" : out;
};

/* ---- küçük grafik yardımcıları (saf CSS, bağımlılık yok) ---- */

function BarList({
  title, rows, accent = "bg-sky-500",
}: {
  title: string;
  rows: { label: string; n: number; note?: string }[];
  accent?: string;
}) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <h3 className="mb-3 text-sm font-bold text-slate-700">{title}</h3>
      <div className="space-y-2.5">
        {rows.length === 0 && <div className="text-xs text-slate-400">Veri yok.</div>}
        {rows.map((r, i) => (
          <div key={i}>
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <span className="truncate text-slate-600">{r.label}</span>
              <span className="shrink-0 font-semibold text-slate-800">
                {r.n}
                {r.note ? <span className="ml-1 font-normal text-slate-400">{r.note}</span> : null}
              </span>
            </div>
            <div className="mt-1 h-2 rounded-full bg-slate-100">
              <div className={`h-2 rounded-full ${accent}`} style={{ width: `${Math.round((100 * r.n) / max)}%` }} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function DayTrend({ rows }: { rows: { day: string; n: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <h3 className="mb-3 text-sm font-bold text-slate-700">Günlük sohbet (son 14 gün)</h3>
      {rows.length === 0 ? (
        <div className="text-xs text-slate-400">Veri yok.</div>
      ) : (
        <div className="flex h-32 items-end gap-1">
          {rows.map((r) => (
            <div key={r.day} className="flex flex-1 flex-col items-center justify-end gap-1">
              <div className="text-[10px] font-semibold text-slate-500">{r.n}</div>
              <div
                className="w-full rounded-t bg-gradient-to-t from-sky-500 to-sky-400"
                style={{ height: `${Math.max(3, Math.round((100 * r.n) / max))}%` }}
                title={`${r.day}: ${r.n}`}
              />
              <div className="text-[9px] text-slate-400">{r.day.slice(5)}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function SourceCard({ source }: { source: Record<string, number> }) {
  const order = ["reklam", "organik", "sosyal", "direkt", "diger", "bilinmiyor"];
  const rows = order
    .map((k) => ({ k, n: source[k] ?? 0 }))
    .filter((r) => r.n > 0);
  const total = rows.reduce((a, r) => a + r.n, 0);
  const liveTotal = rows.filter((r) => r.k !== "bilinmiyor").reduce((a, r) => a + r.n, 0);
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <h3 className="mb-1 text-sm font-bold text-slate-700">Reklam mı, organik mi?</h3>
      <p className="mb-3 text-[11px] text-slate-400">
        Yeni kayıtlarda iniş kaynağı (Google Ads tıklaması / utm / yönlendiren) yakalanır. Eski
        kayıtlarda bu veri yok.
      </p>
      {/* oranlı tek çizgi */}
      {liveTotal > 0 && (
        <div className="mb-3 flex h-3 overflow-hidden rounded-full">
          {rows.filter((r) => r.k !== "bilinmiyor").map((r) => (
            <div
              key={r.k}
              className={SOURCE_META[r.k]?.cls ?? "bg-slate-400"}
              style={{ width: `${Math.round((100 * r.n) / liveTotal)}%` }}
              title={`${SOURCE_META[r.k]?.label}: ${r.n}`}
            />
          ))}
        </div>
      )}
      <div className="space-y-1.5">
        {rows.map((r) => (
          <div key={r.k} className="flex items-center justify-between text-xs">
            <span className="flex items-center gap-2 text-slate-600">
              <span className={`inline-block h-2.5 w-2.5 rounded-full ${SOURCE_META[r.k]?.cls ?? "bg-slate-400"}`} />
              {SOURCE_META[r.k]?.label ?? r.k}
            </span>
            <span className="font-semibold text-slate-800">
              {r.n}
              <span className="ml-1 font-normal text-slate-400">
                %{total ? Math.round((100 * r.n) / total) : 0}
              </span>
            </span>
          </div>
        ))}
        {rows.length === 0 && <div className="text-xs text-slate-400">Veri yok.</div>}
      </div>
    </div>
  );
}

export default async function BotKayitlariPage({
  searchParams,
}: {
  searchParams: Promise<SP>;
}) {
  const { session, allowed } = await requireBotPanel();
  const sp = await searchParams;
  const outcome = s(sp.sonuc);
  const visibleLangs = allowed === null ? BOT_LANGS : BOT_LANGS.filter((l) => allowed.includes(l.key));
  const defaultLang = allowed === null ? "tr" : (visibleLangs[0]?.key ?? "tr");
  let dil = s(sp.dil) ?? defaultLang;
  if (dil !== "hepsi" && allowed !== null && !allowed.includes(dil)) dil = defaultLang;
  const langFilter = dil === "hepsi" ? undefined : dil;

  const [{ rows, stats }, analytics] = await Promise.all([
    getBotKayitlari(session, { outcome, lang: langFilter, allowedLangs: allowed }),
    getBotAnalytics(session, { lang: langFilter, allowedLangs: allowed }),
  ]);

  const iletisim = stats.whatsapp + stats.aradi;
  const donusumPct = stats.toplam ? Math.round((100 * iletisim) / stats.toplam) : 0;

  const tiles = [
    { label: "Toplam sohbet", value: stats.toplam, cls: "text-slate-800" },
    { label: "İletişime geçti", value: `${iletisim}`, sub: `%${donusumPct}`, cls: "text-emerald-600" },
    { label: "WhatsApp", value: stats.whatsapp, cls: "text-emerald-600" },
    { label: "Aradı", value: stats.aradi, cls: "text-sky-600" },
  ];

  const outcomeTabs = [
    { key: undefined as string | undefined, label: "Hepsi" },
    { key: "whatsapp", label: "WhatsApp" },
    { key: "aradi", label: "Aradı" },
    { key: "dolduruldu", label: "Sadece doldurdu" },
  ];

  const langTabs = [
    ...visibleLangs.map((l) => ({ key: l.key, label: l.label })),
    ...(allowed === null || visibleLangs.length > 1 ? [{ key: "hepsi", label: "Hepsi" }] : []),
  ];

  const mkHref = (d: string | undefined, o: string | undefined) => {
    const p = new URLSearchParams();
    if (d && d !== defaultLang) p.set("dil", d);
    if (o) p.set("sonuc", o);
    const q = p.toString();
    return q ? `/bot-kayitlari?${q}` : "/bot-kayitlari";
  };

  const condRows = analytics.byCondition.map((c) => ({
    label: COND_LABEL[c.key] ?? c.key,
    n: c.n,
  }));
  const countryRows = analytics.byCountry.map((c) => ({
    label: COUNTRY_LABEL[c.code] ?? c.code,
    n: c.n,
  }));
  const langRows = analytics.byLang.map((l) => ({
    label: BOT_LANG_LABEL[l.lang] ?? l.lang.toUpperCase(),
    n: l.n,
  }));
  const showLangCard = langFilter === undefined && langRows.length > 1;

  return (
    <div>
      <PageHeader
        title="Bot Kayıtları"
        subtitle="Sohbet asistanını dolduran ziyaretçiler. İsim/telefon tutulmaz; dil, sayfa, şikayet, konum, kaynak (reklam/organik) ve sonuç tutulur."
      />

      {/* Dil menüsü */}
      <div className="mb-4 flex flex-wrap gap-1.5">
        {langTabs.map((t) => {
          const active = dil === t.key;
          return (
            <Link
              key={t.key}
              href={mkHref(t.key, outcome)}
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

      {/* Özet kutuları */}
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className={`flex items-baseline gap-1.5 text-2xl font-bold tracking-tight ${t.cls}`}>
              {t.value}
              {"sub" in t && t.sub ? <span className="text-sm font-semibold text-slate-400">{t.sub}</span> : null}
            </div>
            <div className="mt-1 text-xs font-medium text-slate-500">{t.label}</div>
          </div>
        ))}
      </div>

      {/* Günlük trend */}
      <div className="mb-4">
        <DayTrend rows={analytics.byDay} />
      </div>

      {/* Kaynak + Şikayet */}
      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <SourceCard source={analytics.source} />
        <BarList title="En çok şikayet" rows={condRows} accent="bg-rose-500" />
      </div>

      {/* Ülke + Dil */}
      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <BarList title="Ülkelere göre" rows={countryRows} accent="bg-indigo-500" />
        {showLangCard ? (
          <BarList title="Dillere göre" rows={langRows} accent="bg-teal-500" />
        ) : (
          <BarList
            title="En çok sayfa"
            rows={analytics.topPages.map((p) => ({
              label: prettyPage(p.page),
              n: p.n,
              note: p.wa + p.aradi > 0 ? `${p.wa + p.aradi} iletişim` : undefined,
            }))}
            accent="bg-amber-500"
          />
        )}
      </div>

      {/* Dil kartı gösterildiyse sayfa kartını ayrı satırda ver */}
      {showLangCard && (
        <div className="mb-4">
          <BarList
            title="En çok sayfa"
            rows={analytics.topPages.map((p) => ({
              label: prettyPage(p.page),
              n: p.n,
              note: p.wa + p.aradi > 0 ? `${p.wa + p.aradi} iletişim` : undefined,
            }))}
            accent="bg-amber-500"
          />
        </div>
      )}

      {/* Ham kayıtlar */}
      <h2 className="mb-2 mt-6 text-sm font-bold uppercase tracking-wide text-slate-500">Ham kayıtlar</h2>

      {/* Sonuç filtresi */}
      <div className="mb-4 flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1">
        {outcomeTabs.map((t) => {
          const active = (outcome ?? undefined) === t.key;
          return (
            <Link
              key={t.label}
              href={mkHref(dil, t.key)}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                active ? "bg-white text-slate-800 shadow-sm" : "text-slate-500 hover:text-slate-700"
              }`}
            >
              {t.label}
            </Link>
          );
        })}
      </div>

      {/* Tablo */}
      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr className="border-b border-slate-100 text-left text-xs uppercase tracking-wide text-slate-400">
              <th className="px-4 py-3 font-semibold">Tarih</th>
              <th className="px-4 py-3 font-semibold">Dil</th>
              <th className="px-4 py-3 font-semibold">Şehir</th>
              <th className="px-4 py-3 font-semibold">Sayfa</th>
              <th className="px-4 py-3 font-semibold">Şikayet</th>
              <th className="px-4 py-3 font-semibold">Süre</th>
              <th className="px-4 py-3 font-semibold">Bölüm</th>
              <th className="px-4 py-3 font-semibold">Sonuç</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-slate-400">
                  Henüz kayıt yok.
                </td>
              </tr>
            ) : (
              rows.map((r) => {
                const b = OUTCOME_BADGE[r.outcome] ?? OUTCOME_BADGE.dolduruldu;
                const langShort = r.lang ? BOT_LANG_SHORT[r.lang] ?? r.lang.toUpperCase() : "—";
                return (
                  <tr key={r.id} className="border-b border-slate-50 last:border-0 hover:bg-slate-50/60">
                    <td className="whitespace-nowrap px-4 py-3 text-slate-500">{fmt(r.createdAt)}</td>
                    <td className="px-4 py-3">
                      <span className="inline-block rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
                        {langShort}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-700">
                      <div>
                        {r.city ?? r.country ?? "—"}
                        {r.city && r.country ? <span className="ml-1 text-xs text-slate-400">{r.country}</span> : null}
                      </div>
                      {r.ip ? <div className="text-xs text-slate-400">{r.ip}</div> : null}
                    </td>
                    <td className="px-4 py-3 text-slate-700">{r.sourcePage ?? "—"}</td>
                    <td className="px-4 py-3 font-medium text-slate-800">{r.complaint ?? "—"}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-600">{r.duration ?? "—"}</td>
                    <td className="px-4 py-3 text-slate-600">{r.section ?? "—"}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-block rounded-full px-2.5 py-1 text-xs font-semibold ${b.cls}`}>
                        {b.label}
                      </span>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
