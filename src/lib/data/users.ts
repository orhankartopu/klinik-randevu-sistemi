import "server-only";
import { asc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { users, centers, doctors } from "@/lib/db/schema";

export async function getUsers(viewerIsSuperadmin = false) {
  const rows = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      isActive: users.isActive,
      centerId: users.centerId,
      centerName: centers.name,
      doctorId: users.doctorId,
      botLangs: users.botLangs,
      createdAt: users.createdAt,
    })
    .from(users)
    .leftJoin(centers, eq(users.centerId, centers.id))
    .orderBy(asc(users.name));
  // Süper admin, yalnızca başka bir süper admin tarafından görülebilir.
  return viewerIsSuperadmin ? rows : rows.filter((u) => u.role !== "superadmin");
}

export async function getDoctorsPlain() {
  // Yalnızca aktif doktorlar (eski/ayrılmış doktorlar is_active=false; seçim
  // listelerinde — online görüşme, kullanıcı eşleme — görünmesinler).
  return db
    .select({ id: doctors.id, name: doctors.name })
    .from(doctors)
    .where(eq(doctors.isActive, true))
    .orderBy(asc(doctors.name));
}
