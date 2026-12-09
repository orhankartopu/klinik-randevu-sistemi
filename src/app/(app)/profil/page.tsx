import { requireSession } from "@/lib/auth";
import { PageHeader } from "@/components/page-header";
import { ProfileForm } from "@/components/profil/profile-form";
import { ROLE_LABELS } from "@/lib/constants";

export default async function ProfilPage() {
  const session = await requireSession();

  return (
    <div>
      <PageHeader
        title="Profilim"
        subtitle="Hesap bilgilerinizi güncelleyin"
      />
      <ProfileForm
        name={session.name}
        email={session.email}
        roleLabel={ROLE_LABELS[session.role]}
      />
    </div>
  );
}
