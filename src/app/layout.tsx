import type { Metadata } from "next";
import { Space_Grotesk, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/sonner";

export const metadata: Metadata = {
  title: "AC Randevu | Avrupa Cerrahi",
  description: "Avrupa Cerrahi randevu ve hasta yönetim sistemi",
};

// Yalnız süperadmin "Komuta Merkezi" temalı sayfalarının (dashboard/tahmin/
// antrenman-kayıtları/sidebar) kendi CSS module'lerinde kullanılır - diğer
// sayfaların yazı tipini DEĞİŞTİRMEZ, yalnız CSS değişkeni olarak sunulur.
const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-display",
  display: "swap",
});
const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "700"],
  variable: "--font-mono-vitals",
  display: "swap",
});

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="tr" className={`h-full antialiased ${spaceGrotesk.variable} ${jetbrainsMono.variable}`}>
      <body className="min-h-full">
        {children}
        <Toaster />
      </body>
    </html>
  );
}
