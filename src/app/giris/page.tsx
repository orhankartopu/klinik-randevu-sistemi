import { cookies } from "next/headers";
import { ClassicLogin } from "@/components/giris/classic-login";
import { NewLogin } from "@/components/giris/new-login";

/** Giriş: varsayılan yeni animasyonlu ekran; "giris_klasik" çerezi olan
    tarayıcı klasik ekranı görür (bir kullanıcının isteğiyle). */
export default async function LoginPage() {
  const jar = await cookies();
  const klasik = jar.get("giris_klasik")?.value === "1";
  return klasik ? <ClassicLogin /> : <NewLogin />;
}
