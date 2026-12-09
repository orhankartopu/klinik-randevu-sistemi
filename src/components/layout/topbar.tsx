"use client";

import Link from "next/link";
import {
  Bell,
  ClipboardList,
  ChevronDown,
  LogOut,
  User as UserIcon,
  UserPlus,
} from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { logoutAction } from "@/lib/actions/auth";
import { ROLE_LABELS, canWrite } from "@/lib/constants";
import { formatDate, initials } from "@/lib/utils";
import { LiveBell } from "@/components/layout/live-bell";
import { TopSearch } from "@/components/layout/top-search";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import type { Role } from "@/lib/db/schema";

type ReminderItem = {
  id: number;
  note: string;
  remindAt: string;
  patientName: string | null;
};

export function Topbar({
  user,
  reminders,
  extraAllowedHrefs = [],
  dark = false,
}: {
  user: { name: string; role: Role; id?: number };
  reminders: ReminderItem[];
  extraAllowedHrefs?: string[];
  dark?: boolean;
}) {
  const writable = canWrite(user.role);

  return (
    <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-slate-200/70 bg-white/80 px-4 backdrop-blur-md lg:px-8">
      <div className="flex items-center gap-1 lg:hidden">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sidebar">
          <span className="text-sm font-black italic text-white">AC</span>
        </div>
      </div>

      <TopSearch />

      <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
        {/* Koyu/Açık tema anahtarı — herkes kendi tercihini seçebilir */}
        <ThemeToggle initialDark={dark} />

        <div className="mx-0.5 h-6 w-px bg-slate-200 sm:mx-1" />

        {/* Hızlı hasta ekle — salt-okunur roller (Hemşire) göremez */}
        {writable && (
          <>
            <Link
              href="/hastalar/ekle"
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-teal-brand px-3.5 text-sm font-medium text-white shadow-sm transition-all hover:brightness-95 active:scale-[0.98]"
              title="Hasta Ekle"
            >
              <UserPlus className="h-4 w-4" />
              <span className="hidden md:inline">Hasta Ekle</span>
            </Link>

            <div className="mx-0.5 h-6 w-px bg-slate-200 sm:mx-1" />
          </>
        )}

        {/* Canlı bildirimler — bugün eklenen işlemler + sesli uyarı */}
        <LiveBell userId={user.id} />

        {/* Bildirimler */}
        <Popover>
          <PopoverTrigger className="relative flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700">
            <Bell className="h-5 w-5" />
            {reminders.length > 0 && (
              <span className="absolute right-1.5 top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white">
                {reminders.length}
              </span>
            )}
          </PopoverTrigger>
          <PopoverContent align="end" className="w-80 p-0">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <p className="text-sm font-semibold text-slate-800">Hatırlatmalar</p>
              <Link
                href="/hatirlatmalar"
                className="text-xs font-medium text-brand-600 hover:underline"
              >
                Tümü
              </Link>
            </div>
            <div className="max-h-80 overflow-y-auto">
              {reminders.length === 0 ? (
                <p className="px-4 py-8 text-center text-sm text-slate-400">
                  Hatırlatmanız yok.
                </p>
              ) : (
                reminders.map((r) => (
                  <div
                    key={r.id}
                    className="border-b border-slate-50 px-4 py-3 last:border-0 hover:bg-slate-50"
                  >
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-medium text-slate-700">
                        {r.patientName ?? "Genel"}
                      </p>
                      <span className="text-[11px] text-slate-400">
                        {formatDate(r.remindAt)}
                      </span>
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-xs text-slate-500">
                      {r.note}
                    </p>
                  </div>
                ))
              )}
            </div>
          </PopoverContent>
        </Popover>

        {/* Raporlar — yalnızca yönetici */}
        {(user.role === "admin" || user.role === "superadmin") && (
          <Link
            href="/raporlar"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700"
            title="Raporlar"
          >
            <ClipboardList className="h-5 w-5" />
          </Link>
        )}

        <div className="mx-1 h-6 w-px bg-slate-200" />

        {/* Profil */}
        <DropdownMenu>
          <DropdownMenuTrigger className="flex items-center gap-2 rounded-xl px-1.5 py-1.5 transition-colors hover:bg-slate-100 focus:outline-none">
            <Avatar className="h-8 w-8">
              <AvatarFallback className="text-xs">
                {initials(user.name)}
              </AvatarFallback>
            </Avatar>
            <div className="hidden text-left leading-tight sm:block">
              <p className="text-sm font-medium text-slate-700">{user.name}</p>
              <p className="text-[11px] text-slate-400">
                {ROLE_LABELS[user.role]}
              </p>
            </div>
            <ChevronDown className="hidden h-4 w-4 text-slate-400 sm:block" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel>Hesap</DropdownMenuLabel>
            <DropdownMenuItem asChild>
              <Link href="/profil">
                <UserIcon className="h-4 w-4" />
                Profilim
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="text-rose-600 focus:bg-rose-50 focus:text-rose-700"
              onSelect={(e) => {
                e.preventDefault();
                logoutAction();
              }}
            >
              <LogOut className="h-4 w-4" />
              Çıkış Yap
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
