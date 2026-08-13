"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { 
  BarChart3, 
  ClipboardList, 
  MessageCircle, 
  Package, 
  Store, 
  Users, 
  Settings, 
  LogOut 
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";

const navigation = [
  ["/dashboard", "الرئيسية", BarChart3],
  ["/dashboard/products", "المنتجات", Package],
  ["/dashboard/orders", "الطلبات", ClipboardList],
  ["/dashboard/customers", "العملاء", Users],
  ["/dashboard/settings", "الإعدادات", Settings]
];

export function AppShell({ children, active }: { children: React.ReactNode; active: string }) {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [storeName, setStoreName] = useState("");
  const [initials, setInitials] = useState("؟");

  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getUser().then(async ({ data: { user } }) => {
      if (!user) {
        router.replace("/login");
        return;
      }
      // جلب اسم المتجر
      const { data: store } = await supabase
        .from("stores")
        .select("name")
        .eq("owner_id", user.id)
        .single();

      if (store?.name) {
        setStoreName(store.name);
        setInitials(store.name.charAt(0));
      }
      setLoading(false);
    });
  }, [router]);

  const handleLogout = async () => {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/");
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50" dir="rtl">
        <div className="flex flex-col items-center gap-3">
          <div className="h-10 w-10 animate-spin rounded-full border-4 border-slate-200 border-t-emerald-600" />
          <p className="text-sm font-bold text-slate-500">جاري التحقق من الهوية...</p>
        </div>
      </div>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50" dir="rtl">
      <header className="flex h-16 items-center justify-between border-b border-slate-100 bg-white px-5 md:px-9">
        <Link href="/" className="flex items-center gap-2 text-xl font-black">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-emerald-600 text-white">
            <Store size={19} />
          </span>
          دكاني
        </Link>
        <div className="flex items-center gap-4 text-sm font-bold text-slate-500">
          <div className="flex items-center gap-2">
            {storeName ? (
              <span className="hidden sm:inline">{storeName}</span>
            ) : (
              <div className="hidden h-4 w-24 animate-pulse rounded bg-slate-100 sm:block" />
            )}
            <span className="grid h-9 w-9 place-items-center rounded-full bg-emerald-100 text-emerald-700">
              {initials}
            </span>
          </div>
          <button
            onClick={handleLogout}
            className="flex items-center gap-1.5 rounded-lg border border-slate-100 px-3 py-1.5 text-xs text-slate-500 hover:border-rose-100 hover:bg-rose-50 hover:text-rose-600 transition cursor-pointer"
            title="تسجيل الخروج"
          >
            <LogOut size={16} />
            <span>تسجيل الخروج</span>
          </button>
        </div>
      </header>
      
      <div className="mx-auto flex max-w-7xl">
        <aside className="hidden min-h-[calc(100vh-64px)] w-60 shrink-0 border-l border-slate-100 bg-white p-4 lg:block">
          <nav className="space-y-1">
            {navigation.map(([href, label, Icon]: any) => (
              <Link
                key={href}
                href={href}
                className={`flex items-center gap-3 rounded-xl px-4 py-3 text-sm font-bold ${
                  active === href
                    ? "bg-emerald-50 text-emerald-700"
                    : "text-slate-500 hover:bg-slate-50"
                }`}
              >
                <Icon size={18} />
                {label}
              </Link>
            ))}
          </nav>
          <a
            href="https://wa.me/"
            className="mt-9 flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-bold text-white"
          >
            <MessageCircle size={17} /> دعم عبر واتساب
          </a>
        </aside>
        
        <section className="min-w-0 flex-1">
          {children}
        </section>
      </div>
      
      <nav className="fixed bottom-0 right-0 left-0 z-20 flex justify-around border-t border-slate-100 bg-white p-2 lg:hidden">
        {navigation.map(([href, label, Icon]: any) => (
          <Link
            key={href}
            href={href}
            className={`grid place-items-center gap-1 px-2 py-1 text-[10px] font-bold ${
              active === href ? "text-emerald-600" : "text-slate-400"
            }`}
          >
            <Icon size={18} />
            {label}
          </Link>
        ))}
      </nav>
    </main>
  );
}

