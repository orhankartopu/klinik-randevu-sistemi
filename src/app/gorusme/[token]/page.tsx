import type { Metadata } from "next";
import { findVideoSessionByToken } from "@/lib/data/video";
import { PatientJoin } from "@/components/video/patient-join";

export const dynamic = "force-dynamic";

// Arama motorlarına kapalı: katılım linkleri indekslenmemeli.
export const metadata: Metadata = {
  robots: { index: false, follow: false, nocache: true },
  title: "Online Görüşme",
};

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[#f4f5fb] p-6">
      {/* Token path'inin referrer ile sızmasını engelle */}
      <meta name="referrer" content="no-referrer" />
      <div className="w-full max-w-md">{children}</div>
    </main>
  );
}

function ErrorCard({ title, detail }: { title: string; detail: string }) {
  return (
    <Shell>
      <div className="rounded-2xl bg-white p-8 text-center shadow-sm ring-1 ring-slate-200/70">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-rose-50 text-2xl">
          ⚠️
        </div>
        <h1 className="mb-2 text-lg font-semibold text-slate-800">{title}</h1>
        <p className="text-sm text-slate-500">{detail}</p>
      </div>
    </Shell>
  );
}

export default async function GorusmePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const vs = await findVideoSessionByToken(token);

  if (!vs) {
    return (
      <ErrorCard
        title="Bağlantı geçersiz"
        detail="Bu görüşme bağlantısı bulunamadı. Lütfen size gönderilen en güncel bağlantıyı kullanın."
      />
    );
  }
  if (vs.status === "iptal") {
    return <ErrorCard title="Görüşme iptal edildi" detail="Bu görüşme iptal edilmiştir. Lütfen kliniğinizle iletişime geçin." />;
  }
  if (vs.status === "bitti" || vs.status === "kacirildi") {
    return <ErrorCard title="Görüşme sona erdi" detail="Bu görüşme tamamlanmıştır." />;
  }
  if (new Date(vs.tokenExpiresAt).getTime() < Date.now()) {
    return <ErrorCard title="Bağlantının süresi doldu" detail="Lütfen kliniğinizden yeni bir bağlantı isteyin." />;
  }

  return (
    <Shell>
      <PatientJoin
        token={token}
        patientName={vs.patientName ?? "Hasta"}
        doctorName={vs.doctorName ?? null}
      />
    </Shell>
  );
}
