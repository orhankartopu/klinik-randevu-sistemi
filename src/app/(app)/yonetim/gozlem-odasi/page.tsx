import { notFound } from "next/navigation";
import { requireSession } from "@/lib/auth";
import { canViewRooms, canManageRooms } from "@/lib/constants";
import { getRooms } from "@/lib/data/rooms";
import { GozlemOdasiClient } from "@/components/yonetim/gozlem-odasi-client";

export const dynamic = "force-dynamic";

export default async function GozlemOdasiPage() {
  const session = await requireSession();
  if (!canViewRooms(session.role, session.id)) notFound();
  const rooms = await getRooms();
  const canEdit = canManageRooms(session.role, session.id);
  return <GozlemOdasiClient initialRooms={rooms} canEdit={canEdit} />;
}
