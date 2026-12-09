import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Что приготовить? — умный кулинарный помощник",
  description:
    "Фото холодильника или ценника — и 3 рецепта готово. Режим «Я дома» готовит из того, что есть, режим «Я в магазине» подскажет, что докупить.",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Что приготовить?",
  },
  formatDetection: { telephone: false },
  icons: {
    icon: "/images/app-icon.png",
    apple: "/images/app-icon.png",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#FFF7EA",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ru">
      <body className="bg-[#EFE7D8] text-[#211a12] antialiased">{children}</body>
    </html>
  );
}
