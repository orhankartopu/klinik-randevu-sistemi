import { requireSession } from "@/lib/auth";
import { getInquiries, getTeamMessages } from "@/lib/data/messages";
import { PageHeader } from "@/components/page-header";
import { MessagesClient } from "@/components/mesajlar/messages-client";

type SP = Record<string, string | string[] | undefined>;
const one = (v: SP[string]) => (Array.isArray(v) ? v[0] : v);
const num = (v: SP[string]) => {
  const s = one(v);
  return s ? Number(s) : undefined;
};

export default async function MesajlarPage({
  searchParams,
}: {
  searchParams: Promise<SP>;
}) {
  const session = await requireSession();
  const sp = await searchParams;

  const filters = {
    q: one(sp.q),
    status: one(sp.status) as "yeni" | "okundu" | "randevu" | "kapandi" | undefined,
    source: one(sp.source) as "web" | "telefon" | "whatsapp" | undefined,
    hideSpam: one(sp.spam) === "hide",
    page: num(sp.page) ?? 1,
    pageSize: 50,
  };

  const [result, teamMessages] = await Promise.all([
    getInquiries(session, filters),
    getTeamMessages(),
  ]);

  return (
    <div>
      <PageHeader
        title="Mesajlar"
        subtitle={`${result.total.toLocaleString("tr-TR")} gelen talep · ekip notları`}
      />
      <MessagesClient
        inquiries={result.rows}
        total={result.total}
        page={result.page}
        totalPages={result.totalPages}
        pageSize={result.pageSize}
        teamMessages={teamMessages}
        currentUserId={session.id}
      />
    </div>
  );
}
