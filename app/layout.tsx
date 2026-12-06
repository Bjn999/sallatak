import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ماركتلي | أنشئ متجرك الإلكتروني وأدر تجارتك بسهولة",
  description:
    "منصة متكاملة لإنشاء المتاجر الإلكترونية وإدارة المنتجات والمخزون والطلبات والعملاء في مكان واحد.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ar" dir="rtl">
      <body>{children}</body>
    </html>
  );
}
