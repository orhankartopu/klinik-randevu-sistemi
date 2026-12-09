"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { Stethoscope, LogIn, ShieldCheck, Sparkles } from "lucide-react";
import { loginAction, type LoginState } from "@/lib/actions/auth";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="lg" className="w-full" disabled={pending}>
      <LogIn className="h-4 w-4" />
      {pending ? "Giriş yapılıyor..." : "Giriş Yap"}
    </Button>
  );
}

export function ClassicLogin() {
  const [state, formAction] = useActionState<LoginState, FormData>(loginAction, {});

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="relative hidden overflow-hidden bg-sidebar lg:flex lg:flex-col lg:justify-between p-12">
        <div
          className="absolute inset-0 opacity-30"
          style={{
            backgroundImage:
              "radial-gradient(circle at 20% 20%, #6d5ce7 0, transparent 40%), radial-gradient(circle at 80% 70%, #26c6a5 0, transparent 40%)",
          }}
        />
        <div className="relative flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/10 ring-1 ring-white/20">
            <span className="text-xl font-black italic text-white">AC</span>
          </div>
          <div>
            <p className="font-semibold text-white">Avrupa Cerrahi</p>
            <p className="text-xs text-sidebar-fg">Randevu Yönetim Sistemi</p>
          </div>
        </div>
        <div className="relative space-y-6">
          <h1 className="text-3xl font-bold leading-tight text-white">
            Hasta, randevu ve<br />takip süreçleri<br />
            <span className="text-teal-brand">tek panelde.</span>
          </h1>
          <p className="max-w-sm text-sm leading-relaxed text-sidebar-fg">
            Randevular, kontroller, seanslar ve operasyonlar; hatırlatmalar ve
            görüşme takibi ile birlikte modern ve hızlı bir arayüzde.
          </p>
        </div>
        <div className="relative flex items-center gap-2 text-xs text-sidebar-fg">
          <ShieldCheck className="h-4 w-4" />
          Güvenli oturum · KVKK uyumlu altyapı
        </div>
      </div>

      <div className="flex items-center justify-center bg-canvas px-6 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-sidebar">
              <span className="text-xl font-black italic text-white">AC</span>
            </div>
          </div>
          <div className="mb-8">
            <div className="mb-3 inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-50 text-brand-600">
              <Stethoscope className="h-5 w-5" />
            </div>
            <h2 className="text-2xl font-bold text-slate-800">Tekrar hoş geldiniz</h2>
            <p className="mt-1 text-sm text-slate-500">Devam etmek için hesabınıza giriş yapın.</p>
          </div>

          <form action={formAction} className="space-y-5">
            <div className="space-y-2">
              <Label htmlFor="email">E-posta</Label>
              <Input id="email" name="email" type="email" autoComplete="username" placeholder="ornek@ornek.local" required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Şifre</Label>
              <Input id="password" name="password" type="password" autoComplete="current-password" placeholder="••••••••" required />
            </div>
            {state.error && (
              <div className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-600 ring-1 ring-rose-200">
                {state.error}
              </div>
            )}
            <SubmitButton />
          </form>

          <button
            type="button"
            onClick={() => {
              document.cookie = "giris_klasik=; path=/; max-age=0; samesite=lax";
              window.location.href = "/giris";
            }}
            className="mt-6 inline-flex w-full items-center justify-center gap-1.5 text-xs font-medium text-slate-400 transition-colors hover:text-brand-600"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Yeni görünüme geç
          </button>
        </div>
      </div>
    </div>
  );
}
