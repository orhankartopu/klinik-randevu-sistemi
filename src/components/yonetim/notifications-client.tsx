"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { BellRing, Copy, FileText, Plus, Radio, Send, Sparkles, Trash2 } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { formatDateTime, cn } from "@/lib/utils";
import { createChannel, deleteChannel, sendNotification, generateDailyBrief } from "@/lib/actions/notifications";

const NTFY_PUBLIC_URL = "https://panel.example.com:8443";

const PRIORITY_LABEL: Record<string, string> = { "1": "Düşük", "2": "Düşük-Normal", "3": "Normal", "4": "Yüksek", "5": "Acil" };
const PRIORITY_TONE: Record<string, string> = {
  "1": "bg-slate-100 text-slate-500", "2": "bg-slate-100 text-slate-500",
  "3": "bg-sky-50 text-sky-600", "4": "bg-amber-50 text-amber-600", "5": "bg-rose-50 text-rose-600",
};

type Channel = { id: number; name: string; topic: string; createdByName: string | null; createdAt: string | Date };
type Doctor = { id: number; name: string };
type LogRow = {
  id: number; channelId: number | null; channelName: string | null;
  title: string | null; message: string; priority: number; sentByName: string | null; sentAt: string | Date;
};

function copy(text: string) {
  navigator.clipboard.writeText(text).then(
    () => toast.success("Kopyalandı."),
    () => toast.error("Kopyalanamadı."),
  );
}

function tomorrowISO(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return d.toLocaleDateString("en-CA");
}

export function NotificationsClient({ channels, doctors, log }: { channels: Channel[]; doctors: Doctor[]; log: LogRow[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const channelFormRef = useRef<HTMLFormElement>(null);
  const [channelId, setChannelId] = useState<string>(channels[0] ? String(channels[0].id) : "");
  const [priority, setPriority] = useState("3");
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");

  // Yeni kanal oluşturunca (router.refresh ile channels prop'u güncellenince) seçili
  // kanal yoksa/kaldırıldıysa otomatik ilk kanala düş — kullanıcının seçtiği kanal
  // hâlâ listede duruyorsa dokunma.
  useEffect(() => {
    if (channels.length === 0) { setChannelId(""); return; }
    if (!channels.some((c) => String(c.id) === channelId)) {
      setChannelId(String(channels[0].id));
    }
  }, [channels, channelId]);

  // Günlük özet formu
  const [briefDoctorId, setBriefDoctorId] = useState<string>(doctors[0] ? String(doctors[0].id) : "");
  const [briefDate, setBriefDate] = useState(tomorrowISO());
  const [briefDayWord, setBriefDayWord] = useState<"Yarın" | "Bugün">("Yarın");
  const [briefPending, startBrief] = useTransition();

  const generateBrief = () => {
    if (!briefDoctorId || !briefDate) { toast.error("Doktor ve tarih seçin."); return; }
    startBrief(async () => {
      const res = await generateDailyBrief(Number(briefDoctorId), briefDate, briefDayWord);
      if (res?.error) { toast.error(res.error); return; }
      if (res?.message) {
        setMessage(res.message);
        const doc = doctors.find((d) => String(d.id) === briefDoctorId);
        setTitle(`Günlük Özet — ${doc?.name ?? ""} — ${briefDate}`);
        toast.success("Özet oluşturuldu, mesaj alanına eklendi. Göndermeden önce kontrol edin.");
      }
    });
  };

  const createChannelSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    start(async () => {
      const res = await createChannel(fd);
      if (res?.error) toast.error(res.error);
      else {
        toast.success("Kanal oluşturuldu.");
        channelFormRef.current?.reset();
        router.refresh();
      }
    });
  };

  const removeChannel = (id: number) => {
    if (!window.confirm("Bu kanal silinsin mi? Kodu paylaştığınız kişiler artık bildirim almaz.")) return;
    start(async () => {
      await deleteChannel(id);
      toast.success("Kanal silindi.");
      router.refresh();
    });
  };

  const sendSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!channelId) { toast.error("Önce bir kanal seçin."); return; }
    if (!message.trim()) { toast.error("Mesaj boş olamaz."); return; }
    const fd = new FormData();
    fd.set("channelId", channelId);
    fd.set("title", title);
    fd.set("message", message);
    fd.set("priority", priority);
    start(async () => {
      const res = await sendNotification(fd);
      if (res?.error) toast.error(res.error);
      else {
        toast.success("Bildirim gönderildi.");
        setTitle("");
        setMessage("");
        router.refresh();
      }
    });
  };

  return (
    <div className="space-y-5">
      {/* Günlük özet oluşturucu */}
      <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70">
        <h3 className="mb-1 flex items-center gap-2 font-semibold text-slate-800">
          <FileText className="h-4 w-4 text-brand-500" /> Günlük Özet Oluştur
        </h3>
        <p className="mb-4 text-xs text-slate-400">
          Seçtiğiniz doktor + tarih için o gün kaç muayene/kontrol/seans/operasyon var, kaçı iptal/ulaşılamadı, otomatik hesaplanıp aşağıdaki mesaj alanına yazılır — göndermeden önce dilediğiniz gibi düzenleyebilirsiniz.
        </p>
        {doctors.length === 0 ? (
          <p className="text-sm text-slate-400">Sistemde doktor kaydı yok.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="space-y-1.5 sm:col-span-2">
              <Label>Doktor</Label>
              <Select value={briefDoctorId} onValueChange={setBriefDoctorId}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {doctors.map((d) => <SelectItem key={d.id} value={String(d.id)}>{d.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Tarih</Label>
              <Input type="date" value={briefDate} onChange={(e) => setBriefDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Kelime</Label>
              <Select value={briefDayWord} onValueChange={(v) => setBriefDayWord(v as "Yarın" | "Bugün")}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Yarın">Yarın</SelectItem>
                  <SelectItem value="Bugün">Bugün</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="sm:col-span-4">
              <Button type="button" variant="teal" onClick={generateBrief} disabled={briefPending}>
                <Sparkles className="h-4 w-4" /> Özeti Oluştur
              </Button>
            </div>
          </div>
        )}
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        {/* Kanal oluştur + gönder formu */}
        <div className="space-y-5 lg:col-span-1">
          <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70">
            <h3 className="mb-4 flex items-center gap-2 font-semibold text-slate-800">
              <Plus className="h-4 w-4 text-brand-500" /> Yeni Kanal
            </h3>
            <form ref={channelFormRef} onSubmit={createChannelSubmit} className="space-y-3">
              <div className="space-y-1.5">
                <Label>Kanal Adı</Label>
                <Input name="name" placeholder="Örn. Genel, Acil Durum" required />
              </div>
              <Button type="submit" variant="teal" className="w-full" disabled={pending}>
                <Radio className="h-4 w-4" /> Kanal Oluştur
              </Button>
            </form>
          </div>

          <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70">
            <h3 className="mb-4 flex items-center gap-2 font-semibold text-slate-800">
              <Send className="h-4 w-4 text-brand-500" /> Bildirim Gönder
            </h3>
            {channels.length === 0 ? (
              <p className="text-sm text-slate-400">Önce bir kanal oluşturun.</p>
            ) : (
              <form onSubmit={sendSubmit} className="space-y-3">
                <div className="space-y-1.5">
                  <Label>Kanal</Label>
                  <Select value={channelId} onValueChange={setChannelId}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {channels.map((c) => <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>Başlık (opsiyonel)</Label>
                  <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Örn. Dikkat" />
                </div>
                <div className="space-y-1.5">
                  <Label>Mesaj</Label>
                  <Textarea value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Göndermek istediğiniz mesaj..." rows={7} required />
                </div>
                <div className="space-y-1.5">
                  <Label>Öncelik</Label>
                  <Select value={priority} onValueChange={setPriority}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {Object.entries(PRIORITY_LABEL).map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <Button type="submit" variant="teal" className="w-full" disabled={pending}>
                  <BellRing className="h-4 w-4" /> Gönder
                </Button>
              </form>
            )}
          </div>
        </div>

        {/* Kanal listesi */}
        <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70 lg:col-span-2">
          <h3 className="mb-4 font-semibold text-slate-800">Kanallar ({channels.length})</h3>
          {channels.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-10 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
                <Radio className="h-6 w-6" />
              </div>
              <p className="text-sm text-slate-400">Henüz kanal yok. Solda yeni bir kanal oluşturun.</p>
            </div>
          ) : (
            <ul className="space-y-3">
              {channels.map((c) => {
                const subUrl = `${NTFY_PUBLIC_URL}/${c.topic}`;
                return (
                  <li key={c.id} className="rounded-xl border border-slate-100 p-4">
                    <div className="flex items-center justify-between gap-3">
                      <p className="font-medium text-slate-700">{c.name}</p>
                      <button
                        onClick={() => removeChannel(c.id)}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-rose-400 text-white transition-transform hover:scale-105"
                        title="Sil"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <code className="rounded-lg bg-slate-50 px-2.5 py-1 text-xs font-mono text-slate-600 ring-1 ring-slate-200">{c.topic}</code>
                      <button
                        onClick={() => copy(c.topic)}
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-200"
                      >
                        <Copy className="h-3 w-3" /> Kod
                      </button>
                      <button
                        onClick={() => copy(subUrl)}
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-200"
                      >
                        <Copy className="h-3 w-3" /> Tam Adres
                      </button>
                    </div>
                    <p className="mt-2 text-[11px] text-slate-400">
                      Abone olmak için: ntfy uygulamasında &quot;+&quot; ile sunucu <code className="text-slate-500">{NTFY_PUBLIC_URL}</code>, konu <code className="text-slate-500">{c.topic}</code> girilir.
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      {/* Gönderim geçmişi */}
      <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70">
        <h3 className="mb-4 font-semibold text-slate-800">Son Gönderilenler</h3>
        {log.length === 0 ? (
          <p className="py-4 text-center text-sm text-slate-400">Henüz bildirim gönderilmedi.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-xs font-semibold uppercase tracking-wide text-slate-400">
                  <th className="pb-2 pr-4">Zaman</th>
                  <th className="pb-2 pr-4">Kanal</th>
                  <th className="pb-2 pr-4">Başlık</th>
                  <th className="pb-2 pr-4">Mesaj</th>
                  <th className="pb-2 pr-4">Öncelik</th>
                  <th className="pb-2">Gönderen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {log.map((l) => (
                  <tr key={l.id}>
                    <td className="py-2.5 pr-4 whitespace-nowrap text-slate-500">{formatDateTime(l.sentAt)}</td>
                    <td className="py-2.5 pr-4 text-slate-600">{l.channelName ?? "—"}</td>
                    <td className="py-2.5 pr-4 font-medium text-slate-700">{l.title || "—"}</td>
                    <td className="py-2.5 pr-4 max-w-[280px] truncate text-slate-600">{l.message}</td>
                    <td className="py-2.5 pr-4">
                      <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold", PRIORITY_TONE[String(l.priority)])}>
                        {PRIORITY_LABEL[String(l.priority)] ?? l.priority}
                      </span>
                    </td>
                    <td className="py-2.5 text-slate-500">{l.sentByName ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
