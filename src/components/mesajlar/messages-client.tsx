"use client";

import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import {
  Send,
  Inbox,
  MessagesSquare,
  ChevronDown,
  Search,
  UserPlus,
  ShieldAlert,
  Phone,
  Languages,
  Stethoscope,
  CalendarClock,
  Globe,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Pagination } from "@/components/pagination";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { FlaskConical } from "lucide-react";
import { cn, formatDateTime, initials } from "@/lib/utils";
import { CALL_TYPE_LABELS, SEGMENT_LABELS, INQUIRY_SEGMENTS } from "@/lib/constants";
import {
  postTeamMessage,
  updateInquiryStatus,
  startInquiryConversion,
  createTestInquiry,
  markInquiryRead,
} from "@/lib/actions/messages";

/** Talep notundan ilgilenilen tedavi/tanıyı çıkarır ("Web formu — X | ...:https://" → "X"). */
function treatmentFromNote(note: string | null): string | null {
  if (!note) return null;
  let s = note.replace(/^\s*web formu\s*/i, "").replace(/^[—–-]\s*/, "").trim();
  if (!s || /^\(hubspot\)$/i.test(s)) return null;
  s = s.split(/:\s*https?:\/\//i)[0]; // URL'yi at
  s = s.split(/\s[|/]\s/)[0]; // " | Avrupa Cerrahi" son ekini at
  return s.trim() || null;
}

function TestInquiryButton() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [segment, setSegment] = useState(INQUIRY_SEGMENTS[0]?.code ?? "TR");

  const submit = () => {
    start(async () => {
      await createTestInquiry(name, phone, segment);
      toast.success("Test talebi oluşturuldu (mail geldi gibi).");
      setName("");
      setPhone("");
      setOpen(false);
      router.refresh();
    });
  };

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
        title="Mail geliyormuş gibi test talebi oluştur"
      >
        <FlaskConical className="h-3.5 w-3.5" />
        Test talebi
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Test Talebi (mail simülasyonu)</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>Ad Soyad</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Örn. Ahmed Ali" />
            </div>
            <div className="space-y-1.5">
              <Label>Telefon</Label>
              <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="5xx..." />
            </div>
            <div className="space-y-1.5">
              <Label>Dil / Segment</Label>
              <Select value={segment} onValueChange={setSegment}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {INQUIRY_SEGMENTS.map((s) => (
                    <SelectItem key={s.code} value={s.code}>{s.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Vazgeç</Button>
            <Button variant="teal" onClick={submit} disabled={pending}>
              {pending ? "Oluşturuluyor..." : "Talep Oluştur"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

type InquiryStatusT = "yeni" | "okundu" | "randevu" | "kapandi";
type Inquiry = {
  id: number;
  fullName: string;
  phone: string | null;
  source: string;
  requestNote: string | null;
  status: InquiryStatusT;
  createdAt: Date;
  branchName: string | null;
  segment: string | null;
};
type TeamMsg = {
  id: number;
  body: string;
  createdAt: Date;
  userId: number;
  userName: string | null;
};

const ALL = "all";
const INQ_STATUS: Record<InquiryStatusT, { label: string; variant: "default" | "slate" | "emerald" | "rose" }> = {
  yeni: { label: "Yeni", variant: "default" },
  okundu: { label: "Okundu", variant: "slate" },
  randevu: { label: "Randevu", variant: "emerald" },
  kapandi: { label: "Kapandı", variant: "rose" },
};

function InquiryStatus({ id, status }: { id: number; status: InquiryStatusT }) {
  const [current, setCurrent] = useState(status);
  const [, start] = useTransition();
  const change = (s: InquiryStatusT) => {
    setCurrent(s);
    start(async () => {
      await updateInquiryStatus(id, s);
      toast.success("Durum güncellendi.");
    });
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="inline-flex items-center gap-1 focus:outline-none">
        <Badge variant={INQ_STATUS[current].variant}>{INQ_STATUS[current].label}</Badge>
        <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {(Object.keys(INQ_STATUS) as InquiryStatusT[]).map((s) => (
          <DropdownMenuItem key={s} onClick={() => change(s)}>
            {INQ_STATUS[s].label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * "Hastaya Çevir": otomatik kayıt AÇMAZ. Telefon kayıtlıysa hasta detayına,
 * değilse kayıt formuna talebin bilgileri ön-dolu gider (kaydı kullanıcı yapar).
 */
async function routeInquiry(id: number, push: (u: string) => void) {
  const res = await startInquiryConversion(id);
  if (res && "error" in res && res.error) { toast.error(res.error); return; }
  if (res && "existingId" in res && res.existingId) {
    toast("Bu telefon zaten kayıtlı — hasta detayına gidiliyor.");
    push(`/hastalar/${res.existingId}`);
    return;
  }
  if (res && "prefill" in res && res.prefill) {
    const p = res.prefill;
    const qs = new URLSearchParams({
      ad: p.fullName ?? "",
      tel: p.phone ?? "",
      kaynak: p.callType ?? "",
      tip: p.patientType ?? "",
      not: p.note ?? "",
      inq: String(res.inquiryId ?? ""),
    }).toString();
    push(`/hastalar/ekle?${qs}`);
  }
}

function ConvertButton({ id }: { id: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const convert = () => {
    start(async () => { await routeInquiry(id, (u) => router.push(u)); });
  };
  return (
    <button
      onClick={convert}
      disabled={pending}
      title="Hastaya çevir"
      className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-brand text-white transition-transform hover:scale-105 disabled:opacity-50"
    >
      <UserPlus className="h-4 w-4" />
    </button>
  );
}

function DetailRow({
  icon: Icon,
  label,
  value,
  highlight,
}: {
  icon: typeof Phone;
  label: string;
  value: string;
  highlight?: boolean;
}) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-slate-100 px-3 py-2.5">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
      <div className="min-w-0">
        <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">{label}</p>
        <p className={cn("break-words text-slate-700", highlight && "font-semibold text-brand-700")}>
          {value}
        </p>
      </div>
    </div>
  );
}

/** Gelen talebe tıklayınca açılır: HubSpot bilgileri + tanı. Açılış "okundu" sayılır. */
function InquiryDetailDialog({
  inquiry,
  onClose,
}: {
  inquiry: Inquiry | null;
  onClose: () => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const treatment = inquiry ? treatmentFromNote(inquiry.requestNote) : null;
  const lang = inquiry?.segment ? SEGMENT_LABELS[inquiry.segment] ?? inquiry.segment : "-";

  const convert = () => {
    if (!inquiry) return;
    start(async () => { await routeInquiry(inquiry.id, (u) => router.push(u)); });
  };

  return (
    <Dialog open={inquiry !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        {inquiry && (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                {inquiry.fullName}
                {inquiry.segment && (
                  <span className="inline-flex rounded-full bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-700 ring-1 ring-brand-100">
                    {lang}
                  </span>
                )}
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-2.5 text-sm">
              <DetailRow icon={Phone} label="Telefon" value={inquiry.phone ?? "-"} />
              <DetailRow icon={Languages} label="Dil" value={lang} />
              <DetailRow icon={Globe} label="Kaynak" value={CALL_TYPE_LABELS[inquiry.source] ?? inquiry.source} />
              <DetailRow icon={CalendarClock} label="Tarih" value={formatDateTime(inquiry.createdAt)} />
              <DetailRow icon={Stethoscope} label="Tanı / İlgilendiği tedavi" value={treatment ?? "-"} highlight />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={onClose}>Kapat</Button>
              <Button variant="teal" onClick={convert} disabled={pending}>
                <UserPlus className="h-4 w-4" />
                {pending ? "Açılıyor..." : "Hastaya Çevir"}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function MessagesClient({
  inquiries,
  total,
  page,
  totalPages,
  pageSize,
  teamMessages,
  currentUserId,
}: {
  inquiries: Inquiry[];
  total: number;
  page: number;
  totalPages: number;
  pageSize: number;
  teamMessages: TeamMsg[];
  currentUserId: number;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [, startFilter] = useTransition();
  const [notePending, startNote] = useTransition();
  const [, startRead] = useTransition();
  const [detail, setDetail] = useState<Inquiry | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [q, setQ] = useState(params.get("q") ?? "");

  const openDetail = (m: Inquiry) => {
    setDetail(m);
    if (m.status === "yeni") {
      startRead(async () => {
        await markInquiryRead(m.id);
        router.refresh();
      });
    }
  };

  const setParam = useCallback(
    (updates: Record<string, string | null>) => {
      const next = new URLSearchParams(params.toString());
      for (const [k, v] of Object.entries(updates)) {
        if (v === null || v === "" || v === ALL) next.delete(k);
        else next.set(k, v);
      }
      next.delete("page");
      startFilter(() => router.push(`${pathname}?${next.toString()}`));
    },
    [params, pathname, router],
  );

  useEffect(() => {
    const current = params.get("q") ?? "";
    if (q === current) return;
    const t = setTimeout(() => setParam({ q: q || null }), 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const status = params.get("status") ?? ALL;
  const source = params.get("source") ?? ALL;
  const hideSpam = params.get("spam") === "hide";

  const send = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    if (!String(fd.get("body") ?? "").trim()) return;
    startNote(async () => {
      const res = await postTeamMessage(fd);
      if (res?.error) toast.error(res.error);
      else {
        formRef.current?.reset();
        router.refresh();
      }
    });
  };

  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <InquiryDetailDialog inquiry={detail} onClose={() => setDetail(null)} />
      {/* Gelen mesajlar */}
      <div className="rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70 lg:col-span-2">
        <div className="flex items-center gap-2 border-b border-slate-100 px-5 py-4">
          <Inbox className="h-4 w-4 text-brand-500" />
          <h3 className="font-semibold text-slate-800">Gelen Mesajlar</h3>
          <div className="ml-auto flex items-center gap-3">
            <TestInquiryButton />
            <span className="text-xs text-slate-400">
              {total.toLocaleString("tr-TR")} kayıt
            </span>
          </div>
        </div>

        {/* Filtreler */}
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-5 py-3">
          <div className="relative min-w-[180px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Ad / telefon ara..."
              className="h-9 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-700 placeholder:text-slate-400 focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
            />
          </div>
          <Select value={status} onValueChange={(v) => setParam({ status: v })}>
            <SelectTrigger className="h-9 w-[130px]"><SelectValue placeholder="Durum" /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Tüm Durumlar</SelectItem>
              <SelectItem value="yeni">Yeni</SelectItem>
              <SelectItem value="okundu">Okundu</SelectItem>
              <SelectItem value="randevu">Randevu</SelectItem>
              <SelectItem value="kapandi">Kapandı</SelectItem>
            </SelectContent>
          </Select>
          <Select value={source} onValueChange={(v) => setParam({ source: v })}>
            <SelectTrigger className="h-9 w-[130px]"><SelectValue placeholder="Kaynak" /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Tüm Kaynaklar</SelectItem>
              <SelectItem value="web">İnfo</SelectItem>
              <SelectItem value="telefon">Telefon</SelectItem>
              <SelectItem value="whatsapp">WhatsApp</SelectItem>
              <SelectItem value="doktor_sitesi">Doktor Sitesi</SelectItem>
              <SelectItem value="sosyal_medya">Sosyal Medya</SelectItem>
            </SelectContent>
          </Select>
          <button
            onClick={() => setParam({ spam: hideSpam ? null : "hide" })}
            className={cn(
              "inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-sm font-medium transition-colors",
              hideSpam
                ? "border-rose-200 bg-rose-50 text-rose-600"
                : "border-slate-200 text-slate-500 hover:bg-slate-50",
            )}
            title="Spam içerikleri gizle"
          >
            <ShieldAlert className="h-4 w-4" />
            Spam gizle
          </button>
        </div>

        <div className="px-5 pb-4 pt-1">
          {inquiries.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-400">Kayıt bulunamadı.</p>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 text-left text-[13px] font-bold uppercase tracking-wide text-slate-500">
                      <th className="py-2.5 pr-3">Tarih</th>
                      <th className="py-2.5 pr-3">Ad Soyad</th>
                      <th className="py-2.5 pr-3">Dil</th>
                      <th className="py-2.5 pr-3">Telefon</th>
                      <th className="py-2.5 pr-3">Kaynak</th>
                      <th className="py-2.5 pr-3">Talep</th>
                      <th className="py-2.5 pr-3">Durum</th>
                      <th className="py-2.5 text-right">İşlem</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {inquiries.map((m) => {
                      const unread = m.status === "yeni";
                      return (
                      <tr
                        key={m.id}
                        onClick={() => openDetail(m)}
                        className={cn("cursor-pointer hover:bg-slate-50/70", unread && "bg-amber-50/50")}
                        title="Detayı aç"
                      >
                        <td className="whitespace-nowrap py-3 pr-3 text-slate-500">
                          {formatDateTime(m.createdAt)}
                        </td>
                        <td className={cn("py-3 pr-3 text-slate-700", unread ? "font-bold" : "font-medium")}>
                          {unread && (
                            <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-amber-500 align-middle" title="Okunmadı" />
                          )}
                          <span className="underline-offset-2 hover:underline">{m.fullName}</span>
                        </td>
                        <td className="py-3 pr-3">
                          {m.segment ? (
                            <span className="inline-flex rounded-full bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-700 ring-1 ring-brand-100">
                              {SEGMENT_LABELS[m.segment] ?? m.segment}
                            </span>
                          ) : (
                            <span className="text-slate-300">-</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap py-3 pr-3 text-slate-500">{m.phone ?? "-"}</td>
                        <td className="py-3 pr-3 text-slate-600">{CALL_TYPE_LABELS[m.source] ?? m.source}</td>
                        <td className="max-w-[200px] truncate py-3 pr-3 text-slate-500">{m.requestNote ?? "-"}</td>
                        <td className="py-3 pr-3" onClick={(e) => e.stopPropagation()}>
                          <InquiryStatus id={m.id} status={m.status} />
                        </td>
                        <td className="py-3" onClick={(e) => e.stopPropagation()}>
                          <div className="flex justify-end"><ConvertButton id={m.id} /></div>
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Pagination page={page} totalPages={totalPages} total={total} pageSize={pageSize} />
            </>
          )}
        </div>
      </div>

      {/* Ekip not panosu */}
      <div className="flex h-[620px] flex-col rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
        <div className="flex items-center gap-2 border-b border-slate-100 px-5 py-4">
          <MessagesSquare className="h-4 w-4 text-teal-brand" />
          <h3 className="font-semibold text-slate-800">Ekip Notları</h3>
        </div>
        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {teamMessages.map((t) => {
            const mine = t.userId === currentUserId;
            return (
              <div key={t.id} className={cn("flex gap-2.5", mine && "flex-row-reverse")}>
                <Avatar className="h-8 w-8 shrink-0">
                  <AvatarFallback className="text-[11px]">{initials(t.userName ?? "?")}</AvatarFallback>
                </Avatar>
                <div className={cn("max-w-[80%]", mine && "text-right")}>
                  <div className="mb-0.5 flex items-center gap-2 text-[11px] text-slate-400">
                    <span className="font-medium text-slate-500">{t.userName ?? "-"}</span>
                    <span>{formatDateTime(t.createdAt)}</span>
                  </div>
                  <div className={cn("inline-block rounded-2xl px-3.5 py-2 text-sm", mine ? "bg-brand-500 text-white" : "bg-slate-100 text-slate-700")}>
                    {t.body}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        <form ref={formRef} onSubmit={send} className="flex items-center gap-2 border-t border-slate-100 p-3">
          <input
            name="body"
            placeholder="Ekibe not bırakın..."
            className="h-10 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm text-slate-700 placeholder:text-slate-400 focus:border-brand-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-100"
          />
          <button type="submit" disabled={notePending} className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-500 text-white transition-colors hover:bg-brand-600 disabled:opacity-50">
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
