import type { Metadata, Viewport } from "next";
import { ToastProvider } from "@/components/ui/toast";
import { PwaProvider } from "@/components/pwa/PwaProvider";
import "./globals.css";

export const viewport: Viewport = {
  themeColor: "#059669",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export const metadata: Metadata = {
  applicationName: "سلتك",
  title: "سلتك (Sallatak) | أنشئ متجرك الإلكتروني وأدر تجارتك بسهولة",
  description:
    "سلتك (Sallatak) — منصة متكاملة لإنشاء المتاجر الإلكترونية وإدارة المنتجات والمخزون والطلبات والعملاء في مكان واحد.",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "سلتك",
  },
  formatDetection: {
    telephone: false,
  },
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      {
        url: "/brand-logos/icon-png/sallatak-icon-192x192.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        url: "/brand-logos/icon-png/sallatak-icon-512x512.png",
        sizes: "512x512",
        type: "image/png",
      },
    ],
    apple: [
      {
        url: "/brand-logos/icon-png/sallatak-icon-180x180.png",
        sizes: "180x180",
        type: "image/png",
      },
    ],
  },
  openGraph: {
    title: "سلتك (Sallatak) | أنشئ متجرك الإلكتروني وأدر تجارتك بسهولة",
    description:
      "منصة متكاملة لإنشاء المتاجر الإلكترونية وإدارة المخزون والطلبات والعملاء في مكان واحد.",
    images: ["/brand-logos/social/sallatak-og-cover-1200x630.png"],
  },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ar" dir="rtl">
      <body>
        <ToastProvider>
          <PwaProvider>{children}</PwaProvider>
        </ToastProvider>
      </body>
    </html>
  );
}
