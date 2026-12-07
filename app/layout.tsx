import type { Metadata } from "next";
import { ToastProvider } from "@/components/ui/toast";
import "./globals.css";

export const metadata: Metadata = {
  title: "سلتك (Sallatak) | أنشئ متجرك الإلكتروني وأدر تجارتك بسهولة",
  description:
    "سلتك (Sallatak) — منصة متكاملة لإنشاء المتاجر الإلكترونية وإدارة المنتجات والمخزون والطلبات والعملاء في مكان واحد.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ar" dir="rtl">
      <body>
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
