"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  RefreshCw, Flame, Target, UserSearch, ShieldAlert, ChevronRight, ChevronDown,
  TrendingDown, Users, Sparkles, LayoutDashboard, ClipboardList, MessagesSquare, Filter,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { scoreCallsNow, scoreEffortNow, generateGoalsNow, generateCharactersNow } from "@/lib/actions/call-qa";

type Crit = { key: string; label: string; avg: number };
type Example = { quote: string; note: string; date: string | null; patient: string | null; score: number };
type Character = {
  persona: string;
  dims: { key: string; label: string; puan: number; degerlendirme: string; kanit: string }[];
  guclu: string[]; zayif: string[]; gelisimPlani: string[];
  zorAn: { durum: string; tepki: string; alinti: string } | null; sampleSize: number;
};
type Rep = {
  agent: string; label: string; calls: number; avgOverall: number;
  perCriteria: Crit[]; weakest: Crit | null; examples: Example[];
  goal: { goal: string; focusArea: string } | null; character: Character | null;
  avgCaba: number; erkenPesRate: number;
  abuse: { category: string; label: string; count: number }[];
};
type Call = {
  id: number; callLogId: number; agent: string; patientName: string | null;
  startedAt: string | null; overall: number; relevant: boolean;
  scores: Record<string, number>; evidence: Record<string, { quote: string; note: string }>;
  takeaway: string; summary: string;
  caba: number | null; erkenPes: boolean; etikIhlal: boolean; cabaOzet: string;
};
type Overview = {
  scored: number; relevant: number; unscored: number; avgOverall: number;
  perCriteria: { key: string; label: string; avg: number }[];
  avgCaba: number; cabaOlculen: number; cabaKuyrukta: number; erkenPesSayi: number; etikIhlalSayi: number;
};
type Funnel = {
  repId: number; name: string; verilen: number; tarihDegisti: number;
  gelmeyen: number; geldi: number; geldiOp: number; geldiIslemsiz: number;
  bekliyor: number; iptal: number;
};

const CRIT = [
  { key: "acilis", short: "Açılış" }, { key: "kesif", short: "Keşif" }, { key: "deger", short: "Değer" },
  { key: "itiraz", short: "İtiraz" }, { key: "kapanis", short: "Kapanış" }, { key: "teyit", short: "Teyit" },
];
const sc = (s: number) => s >= 4 ? "bg-emerald-100 text-emerald-700" : s === 3 ? "bg-amber-100 text-amber-700" : s > 0 ? "bg-rose-100 text-rose-700" : "bg-slate-100 text-slate-400";
const oc = (o: number) => o >= 80 ? "bg-emerald-500" : o >= 60 ? "bg-amber-500" : "bg-rose-500";

const OBJ = [
  { i: "\"Pahalı / bütçem yok\"", y: "Muayene–işlem ücretini ayır; toplam değeri/sonucu anlat.", e: "\"Fiyatı konuşmadan önce hangi işlemden bahsettiğimizi netleştirelim. Muayene X; işlem ücreti doktor lezyonu görünce netleşir.\"" },
  { i: "\"Düşüneyim\"", y: "Gerçek engeli çıkar (bilgi/para/güven?).", e: "\"Tabii. Kafanızdaki en büyük soru işareti ne? Onu şimdi netleştirebilirim — doktor muayenede net söylesin.\"" },
  { i: "\"Başka yere bakacağım\"", y: "Ortak gibi konumlan; güçlü yanı soruya göm.", e: "\"Çok mantıklı. Bakarken şunu sorun: doktorun bu işlemde deneyimi kaç yıl ve hangi yöntem? Doğru kıyas için önemli.\"" },
  { i: "\"Sonra ararım\"", y: "Belirsiz 'sonra'yı somut zamana bağla.", e: "\"Size dönmeyi ben üstleneyim ki unutulmasın — bugün mü yarın mı arayayım?\"" },
  { i: "\"Korkuyorum\"", y: "Feel-Felt-Found; süreci somutla, ertelemenin riskini nazik hatırlat.", e: "\"Çok normal. Birçok hastamız da böyle hissetti; nasıl yapıldığını öğrenince rahatladılar. Önce bir muayene olalım, kararı sonra siz verin.\"" },
];

export function KoclamaMerkezi({ overview, reps, calls, funnel }: { overview: Overview; reps: Rep[]; calls: Call[]; funnel: Funnel[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [tab, setTab] = useState<"genel" | "temsilciler" | "cagrilar" | "itiraz" | "huni">("genel");
  const [selRep, setSelRep] = useState<string | null>(null);
  const [openCall, setOpenCall] = useState<number | null>(null);
  const [onlyRelevant, setOnlyRelevant] = useState(true);

  const act = (fn: () => Promise<{ error?: string } & Record<string, unknown>>, ok: (r: Record<string, unknown>) => string) =>
    start(async () => { const r = await fn(); if (r?.error) toast.error(r.error); else { toast.success(ok(r)); router.refresh(); } });

  const byEffort = [...reps].sort((a, b) => b.avgCaba - a.avgCaba);
  const crits = reps[0]?.perCriteria ?? [];
  const commonWeak = crits.map((c) => ({ label: c.label, key: c.key, avg: reps.length ? Math.round((reps.reduce((s, r) => s + (r.perCriteria.find((p) => p.key === c.key)?.avg ?? 0), 0) / reps.length) * 10) / 10 : 0 })).sort((a, b) => a.avg - b.avg)[0];
  const rep = selRep ? reps.find((r) => r.agent === selRep) ?? null : null;
  const list = onlyRelevant ? calls.filter((c) => c.relevant) : calls;

  const TABS = [
    { k: "genel", label: "Genel", icon: LayoutDashboard },
    { k: "temsilciler", label: "Temsilciler", icon: Users },
    { k: "cagrilar", label: "Çağrılar", icon: ClipboardList },
    { k: "huni", label: "Randevu Hunisi", icon: Filter },
    { k: "itiraz", label: "İtiraz Kütüphanesi", icon: MessagesSquare },
  ] as const;

  return (
    <div>
      {/* Araç çubuğu */}
      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200/70">
        <div className="mr-auto text-xs text-slate-500">
          Kalite <b>{overview.avgOverall}</b> · Çaba <b className="text-brand-600">{overview.avgCaba}</b> · <b className="text-rose-600">{overview.erkenPesSayi} erken pes</b> · {overview.cabaKuyrukta} çaba kuyrukta
        </div>
        <button type="button" onClick={() => act(scoreCallsNow, (r) => `${r.scored ?? 0} çağrı puanlandı`)} disabled={pending || overview.unscored === 0}
          className="inline-flex items-center gap-1.5 rounded-lg bg-brand-500 px-3 py-2 text-xs font-semibold text-white hover:bg-brand-600 disabled:opacity-50"><RefreshCw className={cn("h-3.5 w-3.5", pending && "animate-spin")} /> Puanla</button>
        <button type="button" onClick={() => act(scoreEffortNow, (r) => `${r.scored ?? 0} çaba denetimi`)} disabled={pending || overview.cabaKuyrukta === 0}
          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-900 disabled:opacity-50"><Flame className="h-3.5 w-3.5" /> Çaba</button>
        <button type="button" onClick={() => act(generateGoalsNow, (r) => `${r.made ?? 0} hedef üretildi`)} disabled={pending}
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"><Target className="h-3.5 w-3.5" /> Hedef</button>
        <button type="button" onClick={() => act(generateCharactersNow, (r) => `${r.made ?? 0} karakter analizi`)} disabled={pending}
          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-700 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"><UserSearch className="h-3.5 w-3.5" /> Karakter</button>
      </div>

      {/* Sekmeler */}
      <div className="mb-5 flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1">
        {TABS.map((t) => (
          <button key={t.k} type="button" onClick={() => setTab(t.k)}
            className={cn("inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors", tab === t.k ? "bg-white text-slate-800 shadow-sm" : "text-slate-500 hover:text-slate-700")}>
            <t.icon className="h-4 w-4" /> {t.label}
          </button>
        ))}
      </div>

      {/* GENEL */}
      {tab === "genel" && (
        <div>
          <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat n={overview.avgCaba} l="Ekip ikna çabası /100" tone="brand" />
            <Stat n={overview.erkenPesSayi} l="Erken pes eden çağrı" tone="rose" />
            <Stat n={overview.avgOverall} l="Kalite ort /100" tone="slate" />
            <Stat n={overview.cabaOlculen} l="Ölçülen çağrı" tone="slate" />
          </div>
          <div className="mb-5 rounded-2xl bg-brand-50/70 p-4 text-sm text-slate-700 ring-1 ring-brand-200/60">
            <div className="mb-1 text-xs font-bold uppercase tracking-wide text-brand-700">🎯 Bugünün odağı</div>
            <p>{commonWeak ? `Ekibin ortak en zayıf konusu "${commonWeak.label}" (${commonWeak.avg}/5). İtiraz gelince pes etme — nedenini sor, değer cümlesi kur, kapatmayı dene.` : "Her çağrıyı somut sonraki adımla kapat."}</p>
          </div>
          <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70">
            <h3 className="mb-3 text-sm font-semibold text-slate-800">İkna Çabası sıralaması</h3>
            {byEffort.length === 0 ? <p className="py-6 text-center text-sm text-slate-400">Henüz çaba ölçümü yok — üstten "Çaba" ile başlat.</p> : (
              <ul className="space-y-2">
                {byEffort.map((r, i) => (
                  <li key={r.agent}>
                    <button type="button" onClick={() => { setSelRep(r.agent); setTab("temsilciler"); }} className="flex w-full items-center gap-3 rounded-xl border border-slate-100 px-3 py-2.5 text-left hover:bg-slate-50">
                      <span className="w-5 text-center text-sm font-bold text-slate-400">{i + 1}</span>
                      <span className={cn("flex h-9 w-9 items-center justify-center rounded-lg text-xs font-bold text-white", oc(r.avgCaba))}>{r.avgCaba || "–"}</span>
                      <div className="min-w-0 flex-1"><div className="truncate text-sm font-medium text-slate-700">{r.label}</div><div className="truncate text-[11px] text-slate-400">{r.calls} çağrı · kalite {r.avgOverall}{r.weakest ? ` · zayıf: ${r.weakest.label}` : ""}</div></div>
                      <span className={cn("shrink-0 rounded-md px-2 py-1 text-[11px] font-bold", r.erkenPesRate >= 30 ? "bg-rose-100 text-rose-700" : r.erkenPesRate >= 15 ? "bg-amber-100 text-amber-700" : "bg-emerald-100 text-emerald-700")}>erken pes %{r.erkenPesRate}</span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-slate-300" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* TEMSİLCİLER */}
      {tab === "temsilciler" && (
        <div className="grid gap-5 lg:grid-cols-3">
          <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70">
            <h3 className="mb-3 text-sm font-semibold text-slate-800">Temsilciler</h3>
            <ul className="space-y-1.5">
              {byEffort.map((r) => (
                <li key={r.agent}>
                  <button type="button" onClick={() => setSelRep(selRep === r.agent ? null : r.agent)} className={cn("flex w-full items-center gap-2 rounded-xl border px-3 py-2.5 text-left", selRep === r.agent ? "border-brand-300 bg-brand-50" : "border-slate-100 hover:bg-slate-50")}>
                    <span className={cn("flex h-9 w-9 items-center justify-center rounded-lg text-xs font-bold text-white", oc(r.avgOverall))}>{r.avgOverall}</span>
                    <div className="min-w-0 flex-1"><div className="truncate text-sm font-medium text-slate-700">{r.label}</div><div className="truncate text-[11px] text-slate-400">çaba {r.avgCaba} · erken pes %{r.erkenPesRate}{r.goal ? " · 🎯" : ""}{r.character ? " · 👤" : ""}</div></div>
                    <ChevronRight className={cn("h-4 w-4 shrink-0", selRep === r.agent ? "text-brand-500" : "text-slate-300")} />
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70 lg:col-span-2">
            {!rep ? <div className="flex h-full min-h-[220px] items-center justify-center text-center text-sm text-slate-400">Bir temsilciye tıkla — puan, çaba, zayıflık, karakter, hedef ve örnek çağrılar burada.</div> : (
              <div>
                <h3 className="mb-3 text-sm font-semibold text-slate-800">{rep.label} <span className="font-normal text-slate-400">· {rep.calls} çağrı · kalite {rep.avgOverall} · çaba {rep.avgCaba} · erken pes %{rep.erkenPesRate}</span></h3>
                {rep.goal && <div className="mb-3 rounded-xl bg-emerald-50 px-4 py-3 ring-1 ring-emerald-200"><div className="mb-0.5 flex items-center gap-1.5 text-xs font-bold text-emerald-700"><Target className="h-4 w-4" /> Bu haftaki hedef · {rep.goal.focusArea}</div><p className="text-sm text-slate-700">{rep.goal.goal}</p></div>}
                {rep.character && (
                  <div className="mb-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
                    <div className="mb-1 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-600"><UserSearch className="h-4 w-4" /> Davranışsal Karakter Analizi <span className="font-normal text-slate-400">· {rep.character.sampleSize} çağrı · bilimsel</span></div>
                    <p className="mb-3 text-sm font-medium text-slate-800">{rep.character.persona}</p>

                    {/* Bilimsel boyutlar */}
                    <div className="space-y-2">
                      {rep.character.dims.map((d) => (
                        <div key={d.key} className="rounded-lg bg-white px-3 py-2 ring-1 ring-slate-100">
                          <div className="mb-0.5 flex items-center gap-2">
                            <span className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded text-[11px] font-bold", sc(d.puan))}>{d.puan || "–"}</span>
                            <span className="text-xs font-semibold text-slate-700">{d.label}</span>
                          </div>
                          {d.degerlendirme && <p className="text-[12px] text-slate-600">{d.degerlendirme}</p>}
                          {d.kanit && <p className="mt-0.5 text-[12px] italic text-slate-400">"{d.kanit}"</p>}
                        </div>
                      ))}
                    </div>

                    {(rep.character.guclu.length > 0 || rep.character.zayif.length > 0) && (
                      <div className="mt-3 grid gap-2 sm:grid-cols-2 text-[13px]">
                        {rep.character.guclu.length > 0 && <div><div className="text-[11px] font-semibold text-emerald-700">Güçlü davranışlar</div>{rep.character.guclu.map((g, i) => <div key={i} className="text-slate-700">✓ {g}</div>)}</div>}
                        {rep.character.zayif.length > 0 && <div><div className="text-[11px] font-semibold text-rose-700">Gelişime açık</div>{rep.character.zayif.map((g, i) => <div key={i} className="text-slate-700">• {g}</div>)}</div>}
                      </div>
                    )}
                    {rep.character.gelisimPlani.length > 0 && (
                      <div className="mt-3 rounded-lg bg-brand-50/70 px-3 py-2 ring-1 ring-brand-200/50">
                        <div className="text-[11px] font-bold text-brand-700">Öncelikli gelişim planı</div>
                        <ol className="ml-4 list-decimal text-[13px] text-slate-700">{rep.character.gelisimPlani.map((g, i) => <li key={i}>{g}</li>)}</ol>
                      </div>
                    )}
                    {rep.character.zorAn && (
                      <div className="mt-3 rounded-lg bg-amber-50 px-3 py-2 ring-1 ring-amber-200">
                        <div className="text-[11px] font-bold text-amber-800">🔥 Zor an örneği</div>
                        <div className="text-[12px] text-slate-700">{rep.character.zorAn.durum} → {rep.character.zorAn.tepki}</div>
                        <div className="mt-0.5 text-[12px] italic text-slate-500">"{rep.character.zorAn.alinti}"</div>
                      </div>
                    )}
                  </div>
                )}
                {rep.abuse.length > 0 && (
                  <div className="mb-3 rounded-xl bg-rose-50 px-4 py-3 ring-1 ring-rose-200">
                    <div className="mb-1 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-rose-700"><ShieldAlert className="h-4 w-4" /> Sistem suistimali (operasyonel — işlem loglarından)</div>
                    <div className="flex flex-wrap gap-1.5">{rep.abuse.map((a) => <span key={a.category} className="rounded-full bg-rose-100 px-2.5 py-1 text-[12px] font-semibold text-rose-700">{a.label} ×{a.count}</span>)}</div>
                  </div>
                )}
                {rep.weakest && <div className="mb-3 rounded-xl bg-rose-50 px-4 py-2.5 text-sm font-bold text-rose-700 ring-1 ring-rose-200"><TrendingDown className="mr-1 inline h-4 w-4" /> #1 Gelişim alanı: {rep.weakest.label} ({rep.weakest.avg}/5)</div>}
                <div className="mb-3 grid grid-cols-3 gap-2 sm:grid-cols-6">
                  {rep.perCriteria.map((c) => <div key={c.key} className={cn("rounded-xl border p-2 text-center", rep.weakest?.key === c.key ? "border-rose-300 bg-rose-50/50" : "border-slate-100")}><div className={cn("mx-auto mb-1 flex h-8 w-8 items-center justify-center rounded-lg text-sm font-bold", sc(c.avg))}>{c.avg}</div><div className="text-[10px] leading-tight text-slate-500">{c.label}</div></div>)}
                </div>
                {rep.examples.length > 0 && (
                  <div><div className="mb-2 text-xs font-semibold text-slate-600">"{rep.weakest?.label}" — kaybettiği örnekler:</div><div className="space-y-2">
                    {rep.examples.map((e, i) => <div key={i} className="rounded-xl border border-slate-100 p-3"><div className="mb-1 flex items-center gap-2"><span className={cn("flex h-6 w-6 items-center justify-center rounded text-[11px] font-bold", sc(e.score))}>{e.score}</span><span className="text-[11px] text-slate-400">{e.date}{e.patient ? ` · ${e.patient}` : ""}</span></div>{e.quote && <div className="text-[12px] italic text-slate-500">"{e.quote}"</div>}{e.note && <div className="text-[12px] text-slate-600">{e.note}</div>}</div>)}
                  </div></div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ÇAĞRILAR */}
      {tab === "cagrilar" && (
        <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70">
          <div className="mb-3 flex items-center justify-between"><h3 className="text-sm font-semibold text-slate-800">Puanlanan çağrılar ({list.length})</h3><label className="flex items-center gap-1.5 text-xs text-slate-500"><input type="checkbox" checked={onlyRelevant} onChange={(e) => setOnlyRelevant(e.target.checked)} /> sadece satış çağrıları</label></div>
          <div className="space-y-2">
            {list.map((c) => {
              const isOpen = openCall === c.id;
              return (
                <div key={c.id} className="rounded-xl border border-slate-100">
                  <button type="button" onClick={() => setOpenCall(isOpen ? null : c.id)} className="flex w-full items-center gap-3 px-3 py-2.5 text-left">
                    <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-xs font-bold text-white", oc(c.overall))}>{c.overall}</span>
                    <div className="min-w-0 flex-1"><div className="truncate text-sm font-medium text-slate-700">{c.patientName || `Dahili ${c.agent}`}{c.erkenPes && <span className="ml-1 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">erken pes</span>}{c.etikIhlal && <span className="ml-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700">etik</span>}</div><div className="truncate text-[11px] text-slate-400">{c.startedAt} · {c.summary}</div></div>
                    {c.caba != null && <span className={cn("hidden shrink-0 items-center rounded-lg px-2 text-[11px] font-bold sm:flex", c.caba >= 60 ? "bg-emerald-100 text-emerald-700" : c.caba >= 40 ? "bg-amber-100 text-amber-700" : "bg-rose-100 text-rose-700")}>çaba {c.caba}</span>}
                    <div className="hidden shrink-0 gap-1 sm:flex">{CRIT.map((k) => <span key={k.key} className={cn("flex h-6 w-6 items-center justify-center rounded text-[11px] font-bold", sc(c.scores[k.key] ?? 0))} title={k.short}>{c.scores[k.key] || "–"}</span>)}</div>
                    <ChevronDown className={cn("h-4 w-4 shrink-0 text-slate-300 transition-transform", isOpen && "rotate-180")} />
                  </button>
                  {isOpen && (
                    <div className="border-t border-slate-100 px-3 py-3">
                      {c.takeaway && <div className="mb-2 rounded-lg bg-brand-50/70 px-3 py-2 text-sm text-slate-700"><b className="text-brand-700">Koçluk:</b> {c.takeaway}</div>}
                      {c.cabaOzet && <div className="mb-2 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700"><b>İkna çabası:</b> {c.cabaOzet}{c.caba != null ? ` (${c.caba}/100)` : ""}</div>}
                      <div className="space-y-1.5">{CRIT.map((k) => { const ev = c.evidence[k.key]; const s = c.scores[k.key] ?? 0; return (<div key={k.key} className="flex gap-2"><span className={cn("mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded text-[10px] font-bold", sc(s))}>{s || "–"}</span><div className="min-w-0 flex-1"><span className="text-[11px] font-semibold text-slate-600">{k.short}: </span>{ev?.quote && <span className="text-[12px] italic text-slate-500">"{ev.quote}" </span>}{ev?.note && <span className="text-[12px] text-slate-600">{ev.note}</span>}</div></div>); })}</div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* RANDEVU HUNİSİ */}
      {tab === "huni" && <BookingFunnel funnel={funnel} />}

      {/* İTİRAZ KÜTÜPHANESİ */}
      {tab === "itiraz" && (
        <div className="space-y-3">
          <div className="rounded-xl bg-amber-50/60 p-3 text-[13px] text-slate-700 ring-1 ring-amber-200">Kural: bilgilendirme/ikna EVET; korku, sahte aciliyet, baskı HAYIR. Tek "hayır"da kapatma yok — her temada yeni değer taşı, somut sonraki adımla kapat.</div>
          {OBJ.map((o) => (
            <div key={o.i} className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
              <div className="mb-1 text-sm font-bold text-rose-600">{o.i}</div>
              <div className="mb-2 text-[13px] text-slate-600"><b className="text-slate-700">Yaklaşım:</b> {o.y}</div>
              <div className="rounded-xl bg-emerald-50/60 px-4 py-2.5 text-[13px] italic text-slate-700 ring-1 ring-emerald-200/50">{o.e}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Stat({ n, l, tone }: { n: number | string; l: string; tone: "brand" | "rose" | "slate" }) {
  const c = tone === "brand" ? "text-brand-600" : tone === "rose" ? "text-rose-600" : "text-slate-800";
  return <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70"><div className={cn("text-2xl font-extrabold", c)}>{n}</div><div className="text-xs text-slate-500">{l}</div></div>;
}

const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 1000) / 10 : 0);

function BookingFunnel({ funnel }: { funnel: Funnel[] }) {
  if (!funnel || funnel.length === 0)
    return <div className="rounded-2xl bg-white p-10 text-center text-sm text-slate-400 shadow-sm ring-1 ring-slate-200/70">Bu dönemde veri yok.</div>;

  const rows = [...funnel].sort((a, b) => b.verilen - a.verilen);
  const tot = rows.reduce(
    (s, r) => ({
      verilen: s.verilen + r.verilen, tarihDegisti: s.tarihDegisti + r.tarihDegisti,
      gelmeyen: s.gelmeyen + r.gelmeyen, geldi: s.geldi + r.geldi,
      geldiOp: s.geldiOp + r.geldiOp, geldiIslemsiz: s.geldiIslemsiz + r.geldiIslemsiz,
      bekliyor: s.bekliyor + r.bekliyor, iptal: s.iptal + r.iptal,
    }),
    { verilen: 0, tarihDegisti: 0, gelmeyen: 0, geldi: 0, geldiOp: 0, geldiIslemsiz: 0, bekliyor: 0, iptal: 0 },
  );
  // En yüksek operasyon dönüşümü (gelen içinde), min 20 gelen şartıyla
  const elig = rows.filter((r) => r.geldi >= 20);
  const bestOpId = elig.length ? elig.reduce((a, b) => (pct(b.geldiOp, b.geldi) > pct(a.geldiOp, a.geldi) ? b : a)).repId : null;

  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-brand-50/60 p-3 text-[13px] text-slate-700 ring-1 ring-brand-200/60">
        Son <b>1 yıl</b>da 4 TR temsilcinin verdiği randevular (Temsilci A, Temsilci B, Temsilci D, Temsilci C).
        <span className="text-slate-500"> Tarih değişti ve Gelmeyen oranları <b>verilen toplam randevuya</b>; Operasyona dönüşüm ve Gelip işlemsiz oranları <b>muayeneye gelenlere</b> göre. “Tarih değişti” = randevunun günü sonradan değiştirilmiş (saat-içi değişiklik sayılmaz).</span>
      </div>

      <div className="overflow-x-auto rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="border-b border-slate-100 text-left text-[11px] uppercase tracking-wide text-slate-400">
              <th className="px-4 py-3 font-semibold">Temsilci</th>
              <th className="px-3 py-3 text-right font-semibold">Verilen</th>
              <th className="px-3 py-3 text-right font-semibold">Tarih değişti</th>
              <th className="px-3 py-3 text-right font-semibold">Gelmeyen</th>
              <th className="px-3 py-3 text-right font-semibold">Geldi</th>
              <th className="px-3 py-3 text-right font-semibold">Operasyona dönüşüm</th>
              <th className="px-3 py-3 text-right font-semibold">Gelip işlemsiz</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.repId} className="border-b border-slate-50 last:border-0">
                <td className="px-4 py-3 font-medium text-slate-700">
                  {r.name}
                  {r.repId === bestOpId && <span className="ml-1.5 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">en yüksek dönüşüm</span>}
                </td>
                <td className="px-3 py-3 text-right font-bold text-slate-800">{r.verilen}</td>
                <td className="px-3 py-3 text-right"><Cell n={r.tarihDegisti} p={pct(r.tarihDegisti, r.verilen)} bad /></td>
                <td className="px-3 py-3 text-right"><Cell n={r.gelmeyen} p={pct(r.gelmeyen, r.verilen)} bad /></td>
                <td className="px-3 py-3 text-right"><Cell n={r.geldi} p={pct(r.geldi, r.verilen)} /></td>
                <td className="px-3 py-3 text-right"><Cell n={r.geldiOp} p={pct(r.geldiOp, r.geldi)} good hi={r.repId === bestOpId} /></td>
                <td className="px-3 py-3 text-right"><Cell n={r.geldiIslemsiz} p={pct(r.geldiIslemsiz, r.geldi)} /></td>
              </tr>
            ))}
            <tr className="bg-slate-50/70 text-slate-700">
              <td className="px-4 py-3 font-bold">Toplam (4 temsilci)</td>
              <td className="px-3 py-3 text-right font-bold">{tot.verilen}</td>
              <td className="px-3 py-3 text-right font-semibold">{tot.tarihDegisti} <span className="text-[11px] text-slate-400">%{pct(tot.tarihDegisti, tot.verilen)}</span></td>
              <td className="px-3 py-3 text-right font-semibold">{tot.gelmeyen} <span className="text-[11px] text-slate-400">%{pct(tot.gelmeyen, tot.verilen)}</span></td>
              <td className="px-3 py-3 text-right font-semibold">{tot.geldi} <span className="text-[11px] text-slate-400">%{pct(tot.geldi, tot.verilen)}</span></td>
              <td className="px-3 py-3 text-right font-semibold">{tot.geldiOp} <span className="text-[11px] text-slate-400">%{pct(tot.geldiOp, tot.geldi)}</span></td>
              <td className="px-3 py-3 text-right font-semibold">{tot.geldiIslemsiz} <span className="text-[11px] text-slate-400">%{pct(tot.geldiIslemsiz, tot.geldi)}</span></td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* Huni çubukları */}
      <div className="grid gap-3 sm:grid-cols-2">
        {rows.map((r) => (
          <div key={r.repId} className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-800">{r.name}</span>
              <span className="text-[11px] text-slate-400">{r.verilen} randevu · bekleyen {r.bekliyor} · iptal {r.iptal}</span>
            </div>
            <div className="flex h-7 w-full overflow-hidden rounded-lg text-[10px] font-bold text-white">
              {r.geldiOp > 0 && <div className="flex items-center justify-center bg-emerald-500" style={{ width: `${pct(r.geldiOp, r.verilen)}%` }} title={`Operasyon ${r.geldiOp}`}>{pct(r.geldiOp, r.verilen) >= 8 ? r.geldiOp : ""}</div>}
              {r.geldiIslemsiz > 0 && <div className="flex items-center justify-center bg-sky-400" style={{ width: `${pct(r.geldiIslemsiz, r.verilen)}%` }} title={`Gelip işlemsiz ${r.geldiIslemsiz}`}>{pct(r.geldiIslemsiz, r.verilen) >= 8 ? r.geldiIslemsiz : ""}</div>}
              {r.gelmeyen > 0 && <div className="flex items-center justify-center bg-rose-400" style={{ width: `${pct(r.gelmeyen, r.verilen)}%` }} title={`Gelmeyen ${r.gelmeyen}`}>{pct(r.gelmeyen, r.verilen) >= 8 ? r.gelmeyen : ""}</div>}
              {r.bekliyor + r.iptal > 0 && <div className="flex items-center justify-center bg-slate-300" style={{ width: `${pct(r.bekliyor + r.iptal, r.verilen)}%` }} title={`Bekleyen/iptal ${r.bekliyor + r.iptal}`} />}
            </div>
            <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500">
              <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-emerald-500" /> Operasyon %{pct(r.geldiOp, r.verilen)}</span>
              <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-sky-400" /> Gelip işlemsiz %{pct(r.geldiIslemsiz, r.verilen)}</span>
              <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-rose-400" /> Gelmeyen %{pct(r.gelmeyen, r.verilen)}</span>
              <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-slate-300" /> Bekleyen/iptal</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Cell({ n, p, good, bad, hi }: { n: number; p: number; good?: boolean; bad?: boolean; hi?: boolean }) {
  const tone = good ? "text-emerald-700" : bad ? "text-rose-600" : "text-slate-700";
  return (
    <span className="inline-flex items-baseline gap-1">
      <span className={cn("font-semibold", tone)}>{n}</span>
      <span className={cn("rounded px-1 py-0.5 text-[11px] font-bold", hi ? "bg-emerald-100 text-emerald-700" : "text-slate-400")}>%{p}</span>
    </span>
  );
}
