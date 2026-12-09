import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { getActivityLog, getAuditFacets, actionLabel } from "@/lib/data/audit";
import { PageHeader } from "@/components/page-header";
import { AuditClient } from "@/components/yonetim/audit-client";

type SP = Record<string, string | string[] | undefined>;
const s = (v: string | string[] | undefined) => (typeof v === "string" && v ? v : undefined);

export default async function DenetimGunluguPage({ searchParams }: { searchParams: Promise<SP> }) {
  const session = await requireAdmin();
  if (session.role !== "superadmin" && session.role !== "admin") notFound(); // denetim = süperadmin

  const sp = await searchParams;
  const userId = s(sp.user) ? Number(s(sp.user)) : undefined;
  const action = s(sp.action);
  const q = s(sp.q);
  const from = s(sp.from);
  const to = s(sp.to);
  const outOfShift = s(sp.oos) === "1";

  const [raw, facets] = await Promise.all([
    getActivityLog({ userId, action, q, from, to, outOfShift, limit: 400 }),
    getAuditFacets(),
  ]);
  const rows = raw.map((r) => ({ ...r, actionText: actionLabel(r.action) }));
  const actionOptions = facets.actions.map((a) => ({ value: a, label: actionLabel(a) }));

  return (
    <div>
      <PageHeader
        title="Denetim Günlüğü"
        subtitle="Sistemde kim, ne zaman, hangi kaydı değiştirdi — tüm işlemlerin izi"
      />
      <AuditClient
        rows={rows}
        users={facets.users}
        actionOptions={actionOptions}
        current={{ user: userId ? String(userId) : "", action: action ?? "", q: q ?? "", from: from ?? "", to: to ?? "", oos: outOfShift }}
      />
    </div>
  );
}
