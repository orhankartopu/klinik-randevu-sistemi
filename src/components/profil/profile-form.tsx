"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { UserCog } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { updateOwnProfile } from "@/lib/actions/profile";

export function ProfileForm({
  name,
  email,
  roleLabel,
}: {
  name: string;
  email: string;
  roleLabel: string;
}) {
  const router = useRouter();
  const [pendingInfo, startInfo] = useTransition();

  const saveInfo = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startInfo(async () => {
      const res = await updateOwnProfile(fd);
      if (res?.error) toast.error(res.error);
      else {
        toast.success("Bilgiler güncellendi.");
        router.refresh();
      }
    });
  };

  return (
    <div className="max-w-xl">
      {/* Hesap bilgileri */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <UserCog className="h-5 w-5 text-brand-500" />
            Hesap Bilgileri
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={saveInfo} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="name">Ad Soyad</Label>
              <Input id="name" name="name" defaultValue={name} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="email">E-Posta</Label>
              <Input id="email" name="email" type="email" defaultValue={email} required />
            </div>
            <div className="space-y-1.5">
              <Label>Rol</Label>
              <div className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-500 ring-1 ring-slate-200">
                {roleLabel}
              </div>
            </div>
            <div className="flex justify-end">
              <Button type="submit" variant="teal" disabled={pendingInfo}>
                {pendingInfo ? "Kaydediliyor..." : "Kaydet"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
