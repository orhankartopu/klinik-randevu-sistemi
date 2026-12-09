"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import {
  LayoutDashboard,
  DoorOpen, CalendarClock, Users, MessageSquare, BarChart3, BellRing,
  PhoneCall, ShieldCheck, Stethoscope, CalendarCog, Plug, Gauge, CalendarRange,
  Languages, Sparkles, LineChart, Timer, TrendingUp, Crown, Megaphone, ShieldAlert, MessagesSquare, Target, PieChart, Headphones,
  Dumbbell, ClipboardList, History, CopyCheck, DatabaseBackup, Hourglass, Bot, AlertTriangle,
  HeartPulse, ClipboardCheck, Award, PhoneOutgoing, Wallet, Video,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { canWrite, isAdmin } from "@/lib/constants";
import { useMessagesLive } from "@/components/layout/messages-live";
import type { Role } from "@/lib/db/schema";
import styles from "./sidebar.module.css";

function UnreadBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span className="ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-500 px-1.5 text-[11px] font-bold text-white shadow-sm ring-2 ring-sidebar">
      {count > 99 ? "99+" : count}
    </span>
  );
}

type NavItem = {
  href: string; label: string; icon: typeof LayoutDashboard;
  exact?: boolean; adminOnly?: boolean; writerOnly?: boolean; superadminOnly?: boolean; superExclusive?: boolean; roomAccess?: boolean;
  /** Bot panelleri (Bot Kayıtları / İçerik Onayı): admin/superadmin + dil atanmış
   *  kullanıcılar (extraAllowedHrefs ile) görür. */
  botPanel?: boolean;
  /** Yalnız hemşire rolü (+ admin/superadmin görsün diye) — Hemşire İşlemleri gibi. */
  hemsireOnly?: boolean;
  /** Sadece extraAllowedHrefs ile (kullanıcı-bazlı) — rolle görünmez. */
  ownerOnly?: boolean;
  /** Online görüşme: admin/superadmin + doktor + yazabilen roller (hemşire hariç). */
  videoAccess?: boolean;
};

export const NAV: { group: string; items: NavItem[] }[] = [
  {
    group: "Genel",
    items: [
      { href: "/", label: "Dashboard", icon: LayoutDashboard, exact: true, adminOnly: true },
      { href: "/randevular", label: "Randevular", icon: CalendarClock },
      { href: "/hastalar", label: "Hastalar", icon: Users },
      { href: "/raporum", label: "Raporum", icon: Gauge, writerOnly: true },
      { href: "/sure-takibi", label: "Süre Takibi", icon: Timer, ownerOnly: true },
      { href: "/hemsire/islemler", label: "Hemşire İşlemleri", icon: HeartPulse, hemsireOnly: true },
      { href: "/online-gorusme", label: "Online Görüşme", icon: Video, videoAccess: true },
    ],
  },
  {
    group: "İletişim",
    items: [
      { href: "/arama-kuyrugu", label: "Arama Kuyruğu", icon: PhoneOutgoing, writerOnly: true },
      { href: "/ikinci-arama", label: "2. Arama", icon: PhoneCall, ownerOnly: true },
      { href: "/mesajlar", label: "Mesajlar", icon: MessageSquare, writerOnly: true },
      { href: "/hatirlatmalar", label: "Hatırlatmalar", icon: BellRing, writerOnly: true },
      { href: "/tekrar-ara", label: "Tekrar Ara", icon: PhoneCall, writerOnly: true },
      { href: "/bekleme", label: "Bekleme Listesi", icon: Hourglass, writerOnly: true },
    ],
  },
  {
    group: "Zekâ & Analitik",
    items: [
      { href: "/yonetim/klinik-zekasi", label: "Klinik Zekâsı", icon: Stethoscope, adminOnly: true },
      { href: "/yonetim/cagri-zekasi", label: "Çağrı Zekâsı", icon: Headphones, adminOnly: true },
      { href: "/yonetim/yonetim-zekasi", label: "Yönetim Zekâsı", icon: Crown, adminOnly: true },
      { href: "/yonetim/ai-asistan", label: "AI Asistan", icon: MessagesSquare, adminOnly: true },
      { href: "/raporlar", label: "Raporlar", icon: BarChart3, adminOnly: true },
      { href: "/bot-kayitlari", label: "Bot Kayıtları", icon: Bot, botPanel: true },
      { href: "/icerik-onay", label: "İçerik Onayı", icon: ClipboardList, botPanel: true },
      { href: "/yonetim/performans", label: "Performans KPI", icon: Gauge, adminOnly: true },
    ],
  },
  {
    group: "Koçluk & Denetim",
    items: [
      { href: "/yonetim/koclama-merkezi", label: "Koçluk Merkezi", icon: TrendingUp, superadminOnly: true },
      { href: "/yonetim/temsilci-degerlendirme", label: "Temsilci Değerlendirme", icon: Sparkles, adminOnly: true },
      { href: "/yonetim/suistimal-denetimi", label: "Suistimal Denetimi", icon: ShieldAlert, superadminOnly: true },
      { href: "/yonetim/antrenman", label: "Antrenman Salonu", icon: Dumbbell, superadminOnly: true },
      { href: "/yonetim/antrenman-kayitlari", label: "Antrenman Kayıtları", icon: ClipboardList, adminOnly: true },
      { href: "/yonetim/denetim-gunlugu", label: "Denetim Günlüğü", icon: History, superadminOnly: true },
      { href: "/yonetim/mukerrer-takip", label: "Mükerrer", icon: CopyCheck, superadminOnly: true },
      { href: "/yonetim/duyuru-takip", label: "Duyuru Takibi", icon: Megaphone, adminOnly: true },
    ],
  },
  {
    group: "Planlama",
    items: [
      { href: "/yonetim/nobet", label: "Nöbet Çizelgesi", icon: CalendarRange, adminOnly: true },
      { href: "/yonetim/nobet-loglari", label: "Vardiya Dışı Kayıtlar", icon: ShieldAlert, superadminOnly: true },
      { href: "/yonetim/istisna-gunleri", label: "İstisna Günleri", icon: AlertTriangle, adminOnly: true },
      { href: "/yonetim/gozlem-odasi", label: "Gözlem Odası", icon: DoorOpen, roomAccess: true },
      { href: "/yonetim/takvim", label: "Takvim Ayarları", icon: CalendarCog, adminOnly: true },
    ],
  },
  {
    group: "Klinik Kurallar",
    items: [
      { href: "/yonetim/tedavi-kurallari", label: "Tedavi Kuralları", icon: Stethoscope, adminOnly: true },
      { href: "/yonetim/fiyatlandirma", label: "Fiyatlandırma", icon: Wallet, adminOnly: true },
      { href: "/yonetim/talep-yonlendirme", label: "Talep Yönlendirme", icon: Languages, adminOnly: true },
    ],
  },
  {
    group: "Hemşire",
    items: [
      { href: "/yonetim/hemsire-notlari", label: "Hemşire Notları", icon: ClipboardCheck, writerOnly: true },
      { href: "/yonetim/hemsire-performans", label: "Hemşire Performansı", icon: Award, adminOnly: true },
    ],
  },
  {
    group: "Sistem",
    items: [
      { href: "/yonetim/kullanicilar", label: "Kullanıcılar", icon: ShieldCheck, adminOnly: true },
      { href: "/yonetim/entegrasyonlar", label: "Entegrasyonlar", icon: Plug, adminOnly: true },
      { href: "/yonetim/bildirimler", label: "Bildirimler", icon: BellRing, adminOnly: true },
      { href: "/yonetim/yedek", label: "Veritabanı Yedeği", icon: DatabaseBackup, superExclusive: true },
    ],
  },
];

export function navFor(role: Role, extraAllowedHrefs: string[] = []) {
  return NAV.map((s) => ({
    group: s.group,
    items: s.items.filter(
      (i) =>
        (!i.adminOnly || isAdmin(role)) &&
        (!i.writerOnly || canWrite(role)) &&
        (!i.superadminOnly || isAdmin(role) || extraAllowedHrefs.includes(i.href)) && (!i.superExclusive || role === "superadmin") &&
        (!i.roomAccess || role === "vezne" || isAdmin(role) || extraAllowedHrefs.includes(i.href)) &&
        (!i.botPanel || isAdmin(role) || extraAllowedHrefs.includes(i.href)) &&
        (!i.hemsireOnly || role === "hemsire" || isAdmin(role)) &&
        (!i.videoAccess || isAdmin(role) || role === "doktor" || canWrite(role)) &&
        (!i.ownerOnly || extraAllowedHrefs.includes(i.href)),
    ),
  })).filter((s) => s.items.length > 0);
}

/* Yuvarlatılmış dikdörtgenin normal haritası → feDisplacementMap ile arka planı büker (cam kırılması). */
function makeWarpMap(w: number, h: number, radius: number, feather: number, amp: number): string {
  // Sidebar mobilde `display:none` (lg: altı) — o durumda active linkin
  // getBoundingClientRect'i 0x0 döner. 0 boyutlu canvas'ta getImageData
  // çağırmak bazı mobil tarayıcılarda SAYFAYI ÇÖKERTİR (IndexSizeError).
  if (w <= 0 || h <= 0) return "";
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d");
  if (!g) return "";
  g.clearRect(0, 0, w, h);
  g.filter = `blur(${feather}px)`;
  g.fillStyle = "#fff";
  const r = Math.min(radius, w / 2, h / 2);
  const x0 = feather, y0 = feather, ww = w - 2 * feather, hh = h - 2 * feather;
  g.beginPath();
  g.moveTo(x0 + r, y0);
  g.arcTo(x0 + ww, y0, x0 + ww, y0 + hh, r);
  g.arcTo(x0 + ww, y0 + hh, x0, y0 + hh, r);
  g.arcTo(x0, y0 + hh, x0, y0, r);
  g.arcTo(x0, y0, x0 + ww, y0, r);
  g.closePath();
  g.fill();
  g.filter = "none";
  const src = g.getImageData(0, 0, w, h).data;
  const out = g.createImageData(w, h);
  const o = out.data;
  const I = (x: number, y: number) => {
    x = x < 0 ? 0 : x > w - 1 ? w - 1 : x;
    y = y < 0 ? 0 : y > h - 1 ? h - 1 : y;
    return src[(y * w + x) * 4]; // beyaz şeklin R kanalı = yoğunluk
  };
  const cl = (v: number) => (v < -127 ? -127 : v > 127 ? 127 : v);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const gx = (I(x + 1, y) - I(x - 1, y)) / 255;
      const gy = (I(x, y + 1) - I(x, y - 1)) / 255;
      const i = (y * w + x) * 4;
      o[i] = 128 + cl(gx * amp);      // R → yatay yer değiştirme
      o[i + 1] = 128 + cl(gy * amp);  // G → dikey yer değiştirme
      o[i + 2] = 128;
      o[i + 3] = 255;
    }
  }
  g.putImageData(out, 0, 0);
  return c.toDataURL();
}

export function Sidebar({ role, extraAllowedHrefs = [], hemsirePending = 0 }: { role: Role; extraAllowedHrefs?: string[]; hemsirePending?: number }) {
  const pathname = usePathname();
  const { unreadCount } = useMessagesLive();
  const navRef = useRef<HTMLElement>(null);
  const pillRef = useRef<HTMLDivElement>(null);
  const feImgRef = useRef<SVGFEImageElement>(null);
  const lastSize = useRef<string>("");

  const isActive = (href: string, exact?: boolean) =>
    exact ? pathname === href : pathname === href || pathname.startsWith(href + "/");

  useEffect(() => {
    const nav = navRef.current, pill = pillRef.current;
    if (!nav || !pill) return;
    const move = () => {
      const active = nav.querySelector('[data-active="true"]') as HTMLElement | null;
      if (!active) { pill.style.opacity = "0"; return; }
      const navRect = nav.getBoundingClientRect();
      const rect = active.getBoundingClientRect();
      const w = rect.width, h = rect.height;
      // Sidebar `hidden lg:flex` ile mobilde gizli — bu durumda rect 0x0 döner,
      // hem "hap" hem kırılma haritası anlamsız/tehlikeli olur; sessizce atla.
      if (w <= 0 || h <= 0) { pill.style.opacity = "0"; return; }
      const top = rect.top - navRect.top + nav.scrollTop;
      const left = rect.left - navRect.left + nav.scrollLeft;
      const firstShow = pill.style.opacity !== "1";
      pill.style.width = w + "px";
      pill.style.height = h + "px";
      pill.style.transform = `translate(${left}px, ${top}px)`;
      pill.style.opacity = "1";
      // esneme: kayarken hafif squash
      if (!firstShow) {
        pill.animate(
          [{ transform: `${pill.style.transform} scaleY(.86)` }, { transform: pill.style.transform }],
          { duration: 420, easing: "cubic-bezier(.34,1.4,.5,1)" },
        );
      }
      // kırılma haritası (boyut değişince yeniden üret)
      const key = `${w}x${h}`;
      const fe = feImgRef.current;
      if (fe && key !== lastSize.current) {
        lastSize.current = key;
        const url = makeWarpMap(w, h, 12, 7, 52);
        if (url) {
          fe.setAttribute("href", url);
          fe.setAttribute("width", String(w));
          fe.setAttribute("height", String(h));
          fe.setAttribute("x", "0");
          fe.setAttribute("y", "0");
        }
      }
    };
    move();
    const id = requestAnimationFrame(move);
    window.addEventListener("resize", move);
    return () => { cancelAnimationFrame(id); window.removeEventListener("resize", move); };
  }, [pathname, role]);

  return (
    <aside className={cn(styles.side, "fixed inset-y-0 left-0 z-30 hidden w-64 flex-col lg:flex")}>
      {/* SVG kırılma filtresi (Chrome) */}
      <svg width="0" height="0" aria-hidden style={{ position: "absolute" }}>
        <filter id="acGlassWarp" x="-30%" y="-30%" width="160%" height="160%" colorInterpolationFilters="sRGB">
          <feImage ref={feImgRef} result="warp" preserveAspectRatio="none" />
          <feDisplacementMap in="SourceGraphic" in2="warp" scale="16" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </svg>

      <div className="flex h-16 items-center gap-3 px-6">
        <div className={cn(styles.brandMark, "flex h-10 w-10 items-center justify-center rounded-xl")}>
          <span className="text-lg font-black italic">AC</span>
        </div>
        <div className="leading-tight">
          <p className={cn(styles.brandTitle, "text-sm font-semibold")}>Avrupa Cerrahi</p>
          <p className={cn(styles.brandSub, "text-[11px]")}>Randevu Sistemi</p>
        </div>
      </div>

      <nav ref={navRef} className="relative flex-1 space-y-6 overflow-y-auto px-3 py-4 no-scrollbar">
        {/* arkada renkli degrade — cam bunu büker */}
        <div className={styles.glassBg} aria-hidden />
        {/* kayan cam hap */}
        <div ref={pillRef} className={styles.glassPill} aria-hidden />

        {NAV.map((section) => {
          const items = section.items.filter(
            (i) =>
              (!i.adminOnly || isAdmin(role)) &&
              (!i.writerOnly || canWrite(role)) &&
              (!i.superadminOnly || isAdmin(role) || extraAllowedHrefs.includes(i.href)) && (!i.superExclusive || role === "superadmin") &&
              (!i.roomAccess || role === "vezne" || isAdmin(role) || extraAllowedHrefs.includes(i.href)) &&
              (!i.botPanel || isAdmin(role) || extraAllowedHrefs.includes(i.href)) &&
              (!i.hemsireOnly || role === "hemsire" || isAdmin(role)) &&
              (!i.videoAccess || isAdmin(role) || role === "doktor" || canWrite(role)) &&
              (!i.ownerOnly || extraAllowedHrefs.includes(i.href)),
          );
          if (items.length === 0) return null;
          return (
            <div key={section.group} className="relative z-[2]">
              <p className={cn(styles.groupLabel, "px-3 pb-2 text-[11px] font-semibold uppercase tracking-wider")}>
                {section.group}
              </p>
              <ul className="space-y-1">
                {items.map((item) => {
                  const active = isActive(item.href, item.exact);
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        data-active={active ? "true" : undefined}
                        className={cn(
                          "group relative z-[2] flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium",
                          active ? styles.navItemGlassActive : styles.navItem,
                        )}
                      >
                        <item.icon className="h-[18px] w-[18px] shrink-0" />
                        {item.label}
                        {item.href === "/mesajlar" && <UnreadBadge count={unreadCount} />}
                        {item.href === "/yonetim/hemsire-notlari" && <UnreadBadge count={hemsirePending} />}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>

      <div className={cn(styles.footer, "px-6 py-4 text-[11px]")}>© 2026 Avrupa Cerrahi</div>
    </aside>
  );
}
