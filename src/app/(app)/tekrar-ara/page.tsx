import { requireSession } from "@/lib/auth";
import { getAllRecalls } from "@/lib/data/followups";
import { PageHeader } from "@/components/page-header";
import { RecallsList } from "@/components/followups/lists";

export default async function TekrarAraPage() {
  const session = await requireSession();
  const items = await getAllRecalls(session);
  const pending = items.filter((i) => i.status === "bekliyor").length;

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Tekrar Ara"
        subtitle={`${pending} bekleyen · ${items.length} toplam`}
      />
      <RecallsList items={items} />
    </div>
  );
}
