import { requireAdmin } from "@/lib/auth";
import { getUsers, getDoctorsPlain } from "@/lib/data/users";
import { getCenters } from "@/lib/data/lookups";
import { PageHeader } from "@/components/page-header";
import { UsersManager } from "@/components/yonetim/users-manager";

export default async function KullanicilarPage() {
  const session = await requireAdmin();
  const [users, centers, doctors] = await Promise.all([
    getUsers(session.role === "superadmin"),
    getCenters(),
    getDoctorsPlain(),
  ]);

  return (
    <div>
      <PageHeader
        title="Kullanıcı Yönetimi"
        subtitle="Personel hesapları, roller ve merkez atamaları"
      />
      <UsersManager
        users={users}
        centers={centers.map((c) => ({ id: c.id, name: c.name }))}
        doctors={doctors}
        currentUserId={session.id}
        currentUserRole={session.role}
      />
    </div>
  );
}
