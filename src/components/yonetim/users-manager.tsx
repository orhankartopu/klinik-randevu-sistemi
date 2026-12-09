"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { UserPlus, Pencil, ShieldCheck, LogIn } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { ROLE_LABELS } from "@/lib/constants";
import { BOT_LANGS, BOT_LANG_SHORT } from "@/lib/bot-langs";
import { createUser, updateUser, toggleUserActive } from "@/lib/actions/users";
import { impersonateUser } from "@/lib/actions/impersonate";
import type { Role } from "@/lib/db/schema";

type Option = { id: number; name: string };
type UserRow = {
  id: number;
  name: string;
  email: string;
  role: Role;
  isActive: boolean;
  centerId: number | null;
  centerName: string | null;
  doctorId: number | null;
  botLangs: string[];
};

const ROLE_BADGE: Record<Role, "default" | "indigo" | "teal" | "emerald" | "amber"> = {
  superadmin: "default",
  admin: "default",
  temsilci: "indigo",
  doktor: "teal",
  vezne: "emerald",
  hemsire: "amber",
};

export function UsersManager({
  users,
  centers,
  doctors,
  currentUserId,
  currentUserRole,
}: {
  users: UserRow[];
  centers: Option[];
  doctors: Option[];
  currentUserId: number;
  currentUserRole: Role;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [editing, setEditing] = useState<UserRow | null>(null);
  const [creating, setCreating] = useState(false);

  const toggle = (u: UserRow) => {
    start(async () => {
      const res = await toggleUserActive(u.id, !u.isActive);
      if (res?.error) toast.error(res.error);
      else {
        toast.success(u.isActive ? "Pasifleştirildi." : "Aktifleştirildi.");
        router.refresh();
      }
    });
  };

  const impersonate = (u: UserRow) => {
    if (!window.confirm(`${u.name} hesabına giriş yapılsın mı?\nİstediğin an üstteki şeritten kendine geri dönebilirsin.`)) return;
    start(async () => {
      const res = await impersonateUser(u.id);
      if (res?.error) toast.error(res.error);
      // başarılıysa sunucu "/" adresine yönlendirir
    });
  };

  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
      <div className="mb-4 flex items-center justify-between">
        <p className="text-sm text-slate-500">{users.length} kullanıcı</p>
        <Button variant="teal" onClick={() => setCreating(true)}>
          <UserPlus className="h-4 w-4" />
          Kullanıcı Ekle
        </Button>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[700px] text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-[13px] font-bold uppercase tracking-wide text-slate-500">
              <th className="px-3 py-3">Ad Soyad</th>
              <th className="px-3 py-3">E-posta</th>
              <th className="px-3 py-3">Rol</th>
              <th className="px-3 py-3">Merkez</th>
              <th className="px-3 py-3">Bot Dili</th>
              <th className="px-3 py-3">Durum</th>
              <th className="px-3 py-3 text-right">İşlem</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
            {users.map((u) => (
              <tr key={u.id} className="hover:bg-slate-50/70">
                <td className="px-3 py-3 font-medium text-slate-700">
                  {u.name}
                  {u.id === currentUserId && (
                    <span className="ml-2 text-[11px] text-slate-400">(siz)</span>
                  )}
                </td>
                <td className="px-3 py-3 text-slate-500">{u.email}</td>
                <td className="px-3 py-3">
                  <Badge variant={ROLE_BADGE[u.role]}>{ROLE_LABELS[u.role]}</Badge>
                </td>
                <td className="px-3 py-3 text-slate-600">
                  {u.centerName ?? "-"}
                </td>
                <td className="px-3 py-3">
                  {u.botLangs?.length ? (
                    <div className="flex flex-wrap gap-1">
                      {u.botLangs.map((k) => (
                        <span
                          key={k}
                          className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-600"
                        >
                          {BOT_LANG_SHORT[k] ?? k.toUpperCase()}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <span className="text-slate-300">—</span>
                  )}
                </td>
                <td className="px-3 py-3">
                  <button
                    onClick={() => toggle(u)}
                    disabled={pending}
                    className="inline-flex items-center gap-2"
                  >
                    <span
                      className={`relative h-5 w-9 rounded-full transition-colors ${u.isActive ? "bg-emerald-500" : "bg-slate-300"}`}
                    >
                      <span
                        className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all ${u.isActive ? "left-4" : "left-0.5"}`}
                      />
                    </span>
                    <span className="text-xs text-slate-500">
                      {u.isActive ? "Aktif" : "Pasif"}
                    </span>
                  </button>
                </td>
                <td className="px-3 py-3">
                  <div className="flex justify-end gap-2">
                    {currentUserRole === "superadmin" && u.id !== currentUserId && u.role !== "superadmin" && u.isActive && (
                      <button
                        onClick={() => impersonate(u)}
                        disabled={pending}
                        className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet-500 text-white transition-transform hover:scale-105 disabled:opacity-50"
                        title={`${u.name} olarak giriş yap`}
                      >
                        <LogIn className="h-4 w-4" />
                      </button>
                    )}
                    <button
                      onClick={() => setEditing(u)}
                      className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-400 text-white transition-transform hover:scale-105"
                      title="Düzenle"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {creating && (
        <UserDialog
          mode="create"
          centers={centers}
          doctors={doctors}
          currentUserRole={currentUserRole}
          onClose={() => setCreating(false)}
        />
      )}
      {editing && (
        <UserDialog
          mode="edit"
          user={editing}
          centers={centers}
          doctors={doctors}
          currentUserRole={currentUserRole}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

function UserDialog({
  mode,
  user,
  centers,
  doctors,
  currentUserRole,
  onClose,
}: {
  mode: "create" | "edit";
  user?: UserRow;
  centers: Option[];
  doctors: Option[];
  currentUserRole: Role;
  onClose: () => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [role, setRole] = useState<Role>(user?.role ?? "temsilci");
  const [centerId, setCenterId] = useState(
    user?.centerId ? String(user.centerId) : "",
  );
  const [doctorId, setDoctorId] = useState(
    user?.doctorId ? String(user.doctorId) : "",
  );

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    fd.set("role", role);
    if (centerId) fd.set("centerId", centerId);
    if (doctorId) fd.set("doctorId", doctorId);
    start(async () => {
      const res =
        mode === "create"
          ? await createUser(fd)
          : await updateUser(user!.id, fd);
      if (res?.error) toast.error(res.error);
      else {
        toast.success("Kaydedildi.");
        onClose();
        router.refresh();
      }
    });
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-brand-500" />
            {mode === "create" ? "Kullanıcı Ekle" : "Kullanıcıyı Düzenle"}
          </DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Ad Soyad</Label>
              <Input name="name" defaultValue={user?.name} required />
            </div>
            <div className="space-y-1.5">
              <Label>E-posta</Label>
              <Input name="email" type="email" defaultValue={user?.email} required />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Rol</Label>
              <Select value={role} onValueChange={(v) => setRole(v as Role)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {(Object.keys(ROLE_LABELS) as Role[])
                    // "Süper Admin" seçeneğini yalnızca süper admin atayabilir
                    .filter((r) => r !== "superadmin" || currentUserRole === "superadmin")
                    .map((r) => (
                      <SelectItem key={r} value={r}>{ROLE_LABELS[r]}</SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Merkez</Label>
              <Select value={centerId} onValueChange={setCenterId}>
                <SelectTrigger><SelectValue placeholder="Seçiniz" /></SelectTrigger>
                <SelectContent>
                  {centers.map((c) => (
                    <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {role === "doktor" && (
            <div className="space-y-1.5">
              <Label>Bağlı Doktor Kaydı</Label>
              <Select value={doctorId} onValueChange={setDoctorId}>
                <SelectTrigger><SelectValue placeholder="Seçiniz" /></SelectTrigger>
                <SelectContent>
                  {doctors.map((d) => (
                    <SelectItem key={d.id} value={String(d.id)}>{d.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="space-y-1.5">
            <Label>Bot panelleri — diller</Label>
            <p className="text-xs text-slate-400">
              Yönetici olmayan roller için geçerli. Seçilen dillerin Bot Kayıtları ve İçerik
              Onayı yalnızca bu kullanıcıya görünür. (Yönetici / süper admin zaten tümünü görür.)
            </p>
            <div className="flex flex-wrap gap-1.5 pt-1">
              {BOT_LANGS.map((l) => {
                const checked = user?.botLangs?.includes(l.key) ?? false;
                return (
                  <label
                    key={l.key}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm text-slate-600 transition has-[:checked]:border-sky-500 has-[:checked]:bg-sky-50 has-[:checked]:text-sky-700"
                  >
                    <input
                      type="checkbox"
                      name="botLangs"
                      value={l.key}
                      defaultChecked={checked}
                      className="h-3.5 w-3.5 accent-sky-500"
                    />
                    {l.label}
                  </label>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>
              Şifre{" "}
              {mode === "edit" && (
                <span className="text-xs font-normal text-slate-400">
                  (boş bırakılırsa değişmez)
                </span>
              )}
            </Label>
            <Input
              name="password"
              type="text"
              placeholder={mode === "create" ? "Şifre belirleyin" : "••••••"}
              required={mode === "create"}
              autoComplete="new-password"
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Vazgeç
            </Button>
            <Button type="submit" variant="teal" disabled={pending}>
              {pending ? "Kaydediliyor..." : "Kaydet"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
