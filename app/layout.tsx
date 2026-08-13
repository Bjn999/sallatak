import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = { title: "دكاني | إدارة تجارتك عبر واتساب", description: "منصة خفيفة لإدارة المنتجات والطلبات" };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="ar" dir="rtl"><body>{children}</body></html>; }
