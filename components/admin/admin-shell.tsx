"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ExternalLink,
  LayoutDashboard,
  LogOut,
  Mail,
  ReceiptText,
  ShieldCheck,
  Store,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useAdmin } from "@/components/admin/admin-context";
import { BrandLogo } from "@/components/brand-logo";

const adminNavigation = [
  {
    href: "/admin",
    label: "الملخص",
    Icon: LayoutDashboard,
    badgeKey: null,
  },
  {
    href: "/admin/deposits",
    label: "طلبات الإيداع",
    Icon: ReceiptText,
    badgeKey: "pendingDeposits" as const,
  },
  {
    href: "/admin/stores",
    label: "المتاجر",
    Icon: Store,
    badgeKey: null,
  },
  {
    href: "/admin/messages",
    label: "رسائل التواصل",
    Icon: Mail,
    badgeKey: "newMessages" as const,
  },
] as const;

export function AdminShell({
  children,
  active,
}: {
  children: React.ReactNode;
  active: string;
}) {
  const router = useRouter();
  const { admin, badges } = useAdmin();

  const initials = (admin.fullName || admin.email || "م").trim().charAt(0).toUpperCase();

  const handleLogout = async () => {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.replace("/login");
  };

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900" dir="rtl">
      <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-slate-200 bg-white px-4 md:px-8">
        <Link href="/admin" aria-label="إدارة سلتك">
          <BrandLogo
            size="sm"
            variant="admin"
            title="إدارة سلتك"
            subtitle="لوحة مدير النظام"
          />
        </Link>

        <div className="flex items-center gap-2 sm:gap-3 text-xs font-bold">
          <Link
            href="/"
            target="_blank"
            className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-slate-600 hover:bg-slate-100 transition"
          >
            <ExternalLink size={14} />
            <span className="hidden sm:inline">الموقع العام</span>
          </Link>

          <div className="hidden items-center gap-2 rounded-xl border border-slate-100 bg-slate-50 px-2.5 py-1 md:flex">
            <div className="text-left">
              <p className="max-w-36 truncate text-xs font-black text-slate-800">
                {admin.fullName || "مدير النظام"}
              </p>
              <p className="max-w-36 truncate text-[10px] text-slate-400" dir="ltr">
                {admin.email}
              </p>
            </div>
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-slate-900 text-xs font-black text-emerald-400">
              {initials}
            </span>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            className="flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-slate-500 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 transition cursor-pointer"
            title="تسجيل الخروج"
          >
            <LogOut size={15} />
            <span className="hidden sm:inline">خروج</span>
          </button>
        </div>
      </header>

      <div className="flex min-h-[calc(100vh-64px)]">
        <aside className="hidden w-64 shrink-0 flex-col justify-between bg-slate-900 p-4 text-slate-200 lg:flex">
          <div>
            <p className="px-3 pb-2 text-[11px] font-bold tracking-wide text-slate-400">
              القائمة الرئيسية
            </p>
            <nav className="space-y-1.5">
              {adminNavigation.map(({ href, label, Icon, badgeKey }) => {
                const count = badgeKey ? badges[badgeKey] : 0;
                const isActive = active === href;

                return (
                  <Link
                    key={href}
                    href={href}
                    className={`flex items-center justify-between rounded-xl px-3.5 py-3 text-sm font-bold transition ${
                      isActive
                        ? "bg-emerald-600 text-white shadow-sm shadow-emerald-950/30"
                        : "text-slate-300 hover:bg-slate-800 hover:text-white"
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon size={18} />
                      {label}
                    </span>
                    {count > 0 && (
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-black ${
                          badgeKey === "pendingDeposits"
                            ? isActive
                              ? "bg-white text-emerald-700"
                              : "bg-rose-500 text-white"
                            : isActive
                            ? "bg-white text-emerald-700"
                            : "bg-amber-500 text-slate-950"
                        }`}
                      >
                        {count}
                      </span>
                    )}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-800/60 p-4 text-xs">
            <div className="flex items-center gap-2 font-black text-emerald-400">
              <ShieldCheck size={16} />
              صلاحية الإدارة العليا
            </div>
            <p className="mt-2 leading-5 text-slate-400">
              جميع إجراءات اعتماد السندات وتعديل المتاجر والاشتراكات تُوثَّق تلقائياً في سجل التدقيق.
            </p>
          </div>
        </aside>

        <section className="min-w-0 flex-1 pb-20 lg:pb-8">{children}</section>
      </div>

      {/* تنقل سفلي للشاشات الصغيرة */}
      <nav className="fixed bottom-0 right-0 left-0 z-20 flex justify-around border-t border-slate-200 bg-slate-900 p-2 text-slate-300 lg:hidden">
        {adminNavigation.map(({ href, label, Icon, badgeKey }) => {
          const count = badgeKey ? badges[badgeKey] : 0;
          const isActive = active === href;

          return (
            <Link
              key={href}
              href={href}
              className={`relative grid place-items-center gap-1 rounded-lg px-2.5 py-1 text-[10px] font-bold transition ${
                isActive ? "text-emerald-400" : "text-slate-400"
              }`}
            >
              <Icon size={18} />
              <span>{label}</span>
              {count > 0 && (
                <span className="absolute -top-0.5 left-1 grid h-4 min-w-4 place-items-center rounded-full bg-rose-500 px-1 text-[9px] font-black text-white">
                  {count}
                </span>
              )}
            </Link>
          );
        })}
      </nav>
    </main>
  );
}
