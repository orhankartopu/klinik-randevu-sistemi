import { Globe, Send, Headphones, CheckCircle2, XCircle } from "lucide-react";
import { requireAdmin } from "@/lib/auth";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

function StatusBadge({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
        ok ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200" : "bg-slate-100 text-slate-500 ring-1 ring-slate-200"
      }`}
    >
      {ok ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
      {label}
    </span>
  );
}

function Code({ children }: { children: React.ReactNode }) {
  return (
    <pre className="overflow-x-auto rounded-xl bg-slate-900 p-4 text-xs leading-relaxed text-slate-100">
      <code>{children}</code>
    </pre>
  );
}

export default async function EntegrasyonlarPage() {
  await requireAdmin();

  const intakeOk = !!process.env.INTAKE_TOKEN;
  const cronOk = !!process.env.CRON_TOKEN;
  const telegramOk = !!(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID);
  const asteraOk = !!process.env.ASTERA_TOKEN;

  return (
    <div>
      <PageHeader
        title="Entegrasyonlar"
        subtitle="Web sitesi formu ve randevu hatırlatma otomasyonu"
      />

      <div className="space-y-5">
        {/* Web formu → Gelen Talepler */}
        <Card>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-3">
              <span className="flex items-center gap-2">
                <Globe className="h-5 w-5 text-brand-500" />
                Web Sitesi Formu → Gelen Talepler
              </span>
              <StatusBadge ok={intakeOk} label={intakeOk ? "Token tanımlı" : "Token yok"} />
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-slate-600">
            <p>
              Web sitelerinizdeki iletişim/randevu formları, gönderimi kendi sunucusundan
              (server-to-server) aşağıdaki adrese ileterek talebi <strong>Mesajlar → Gelen
              Talepler</strong>&apos;e düşürür. Gizli token tarayıcıya değil, sitenin backend&apos;ine konur.
            </p>
            <Code>{`POST https://<panel-adresiniz>/api/intake
Content-Type: application/json
x-intake-token: <INTAKE_TOKEN>   # .env dosyasında

{
  "fullName": "Ahmet Yılmaz",
  "phone": "5551112233",
  "note": "Hemoroid hakkında bilgi almak istiyorum",
  "source": "web"          // web | telefon | whatsapp
}`}</Code>
            <p className="text-xs text-slate-400">
              Başarılı yanıt: <code className="rounded bg-slate-100 px-1">201 {`{ "ok": true, "id": 123 }`}</code>.
              Token <code className="rounded bg-slate-100 px-1">.env</code> içindeki
              <code className="rounded bg-slate-100 px-1">INTAKE_TOKEN</code> değeridir.
            </p>
          </CardContent>
        </Card>

        {/* Telegram günlük randevu özeti */}
        <Card>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-3">
              <span className="flex items-center gap-2">
                <Send className="h-5 w-5 text-brand-500" />
                Telegram — Günlük Randevu Özeti
              </span>
              <StatusBadge ok={cronOk} label={cronOk ? "Cron token tanımlı" : "Cron token yok"} />
              <StatusBadge ok={telegramOk} label={telegramOk ? "Bot bağlı" : "Bot bekliyor (dry-run)"} />
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-slate-600">
            <p>
              Bot, ertesi günün randevularını doktora göre gruplayıp <strong>ekip
              Telegram grubuna</strong> gönderir (hastaya değil). Sunucu cron&apos;u her
              gün çağırır; <code className="rounded bg-slate-100 px-1">?dryRun=1</code> ile
              göndermeden mesaj önizlenir. Bot bağlı değilken otomatik dry-run çalışır.
            </p>
            <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-500 ring-1 ring-slate-200">
              <p className="mb-1 font-semibold text-slate-600">Kurulum (tek seferlik):</p>
              <ol className="list-inside list-decimal space-y-0.5">
                <li>Telegram&apos;da <strong>@BotFather</strong> → <code className="rounded bg-white px-1">/newbot</code> → token&apos;ı al</li>
                <li>Botu ekip grubuna ekle, gruba bir mesaj yaz</li>
                <li>chat_id&apos;yi öğren: <code className="rounded bg-white px-1">?whoami=1</code> ile çağır</li>
                <li><code className="rounded bg-white px-1">.env</code>&apos;e TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID ekle</li>
              </ol>
            </div>
            <Code>{`# .env
TELEGRAM_BOT_TOKEN="123456:ABC-..."
TELEGRAM_CHAT_ID="-1001234567890"

# Her gün 19:00'da yarının randevu özetini gönder (sunucu crontab)
0 19 * * *  curl -s -X POST "https://<panel-adresiniz>/api/reminders/run" \\
  -H "x-cron-token: <CRON_TOKEN>"

# Her ayın 1'inde performans + iyileştirme önerileri özeti
0 9 1 * *   curl -s -X POST "https://<panel-adresiniz>/api/reminders/run?monthly=1" \\
  -H "x-cron-token: <CRON_TOKEN>"

# chat_id keşfi ve test:
curl -X POST ".../api/reminders/run?whoami=1" -H "x-cron-token: <CRON_TOKEN>"
curl -X POST ".../api/reminders/run?test=1"   -H "x-cron-token: <CRON_TOKEN>"`}</Code>
            <p className="text-xs text-slate-400">
              Not: Telegram botu telefon numarasına mesaj gönderemez; bildirimler ekip
              grubuna gider. Hastaya doğrudan hatırlatma için ileride ayrı bir SMS kanalı eklenebilir.
            </p>
          </CardContent>
        </Card>

        {/* Astera çağrı merkezi */}
        <Card>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-3">
              <span className="flex items-center gap-2">
                <Headphones className="h-5 w-5 text-brand-500" />
                Astera Çağrı Merkezi
              </span>
              <StatusBadge ok={asteraOk} label={asteraOk ? "Token tanımlı" : "Token yok"} />
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-slate-600">
            <p>
              Yerel Astera santrali çağrı olaylarını aşağıdaki adreslere gönderir; sistem
              telefonu <strong>hasta ile otomatik eşleştirir</strong> ve çağrı, ilgili
              hastanın detay sayfasındaki <strong>Çağrı Kayıtları</strong> panelinde görünür.
              Eşleşmeyen numaralar da kaybolmadan saklanır.
            </p>
            <Code>{`POST https://<panel-adresiniz>/api/astera/call-started
POST https://<panel-adresiniz>/api/astera/call-ended
POST https://<panel-adresiniz>/api/astera/recording-ready

Header:
  x-clinic-token: <ASTERA_TOKEN>
  x-webhook-signature: hex(hmac_sha256(rawBody, ASTERA_TOKEN))   # opsiyonel

# call-started gövdesi:
{ "astera_call_id":"AST-001", "phone_number":"05321234567",
  "agent_extension":"101", "agent_name":"Temsilci A", "queue_name":"Satış" }

# call-ended gövdesi:
{ "astera_call_id":"AST-001", "duration":245, "call_result":"görüşüldü" }

# recording-ready gövdesi:
{ "astera_call_id":"AST-001", "recording_url":"https://.../AST-001.mp3" }`}</Code>
            <p className="text-xs text-slate-400">
              Santralin webhook adresi bu üç uca yönlendirilir; token <code className="rounded bg-slate-100 px-1">.env</code>
              içindeki <code className="rounded bg-slate-100 px-1">ASTERA_TOKEN</code> değeridir.
              call_result boşsa süre &lt; 15 sn → &quot;ulaşılamadı&quot;, aksi halde &quot;görüşüldü&quot; sayılır.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
