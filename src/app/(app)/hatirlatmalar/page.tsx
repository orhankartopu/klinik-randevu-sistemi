import { requireSession } from "@/lib/auth";
import { getAllReminders } from "@/lib/data/followups";
import { PageHeader } from "@/components/page-header";
import { RemindersList } from "@/components/followups/lists";

export default async function HatirlatmalarPage() {
  const session = await requireSession();
  const { items, total, pending, limited, limit } = await getAllReminders(session);

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Hatırlatmalar"
        subtitle={`${pending} bekleyen · ${total} toplam${limited ? ` · en yeni ${limit} gösteriliyor` : ""}`}
      />
      <RemindersList items={items} />
    </div>
  );
}
