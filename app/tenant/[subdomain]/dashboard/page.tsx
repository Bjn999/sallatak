"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ClipboardList, Package, TrendingUp, Users, Plus, Store } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

type Order = {
  id: string;
  customer: string;
  total: number;
  status: string;
  created_at: string;
};

export default function Dashboard() {
  const [storeName, setStoreName] = useState("متجرك");
  const [totalSales, setTotalSales] = useState<number | null>(null);
  const [newOrders, setNewOrders] = useState<number | null>(null);
  const [totalProducts, setTotalProducts] = useState<number | null>(null);
  const [lowStock, setLowStock] = useState<number>(0);
  const [recentOrders, setRecentOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function load() {
      try {
        const db = createClient();
        const { data: { user } } = await db.auth.getUser();
        if (!user) return;

        // جلب بيانات المتجر
        const { data: store } = await db
          .from("stores")
          .select("id, name")
          .eq("owner_id", user.id)
          .single();

        if (!store) return;
        setStoreName(store.name);
        const storeId = store.id;

        // إجمالي المبيعات (مجموع الطلبات المكتملة)
        const { data: completedOrders } = await db
          .from("orders")
          .select("total")
          .eq("store_id", storeId)
          .eq("status", "مكتمل");
        const sales = (completedOrders || []).reduce((sum, o) => sum + (o.total || 0), 0);
        setTotalSales(sales);

        // الطلبات الجديدة
        const { count: newCount } = await db
          .from("orders")
          .select("id", { count: "exact", head: true })
          .eq("store_id", storeId)
          .eq("status", "جديد");
        setNewOrders(newCount || 0);

        // إجمالي المنتجات
        const { count: prodCount } = await db
          .from("products")
          .select("id", { count: "exact", head: true })
          .eq("store_id", storeId);
        setTotalProducts(prodCount || 0);

        // منتجات قاربت على النفاد
        const { count: lowCount } = await db
          .from("products")
          .select("id", { count: "exact", head: true })
          .eq("store_id", storeId)
          .lt("stock", 5)
          .gt("stock", 0);
        setLowStock(lowCount || 0);

        // أحدث الطلبات
        const { data: orders } = await db
          .from("orders")
          .select("id, customer, total, status, created_at")
          .eq("store_id", storeId)
          .order("created_at", { ascending: false })
          .limit(5);
        setRecentOrders(orders || []);
      } catch (e) {
        console.error(e);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  const statusColor: Record<string, string> = {
    "جديد": "bg-blue-50 text-blue-700",
    "قيد التجهيز": "bg-amber-50 text-amber-700",
    "مكتمل": "bg-emerald-50 text-emerald-700",
    "ملغي": "bg-rose-50 text-rose-700",
  };

  const stats = [
    {
      label: "إجمالي المبيعات",
      value: totalSales === null ? "—" : `${totalSales.toLocaleString("ar-SA")} ر.س`,
      Icon: TrendingUp,
      sub: "من الطلبات المكتملة",
    },
    {
      label: "طلبات جديدة",
      value: newOrders === null ? "—" : String(newOrders),
      Icon: ClipboardList,
      sub: "تحتاج مراجعة",
    },
    {
      label: "إجمالي المنتجات",
      value: totalProducts === null ? "—" : String(totalProducts),
      Icon: Package,
      sub: lowStock > 0 ? `${lowStock} قاربت على النفاد` : "المخزون جيد",
    },
    {
      label: "عملاء أرسلوا طلبات",
      value: loading ? "—" : String(recentOrders.length),
      Icon: Users,
      sub: "من آخر الطلبات",
    },
  ];

  return (
    <AppShell active="/dashboard">
      <div className="p-5 pb-24 md:p-9">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm text-slate-500">ملخص متجرك اليوم</p>
            {loading ? (
              <div className="mt-1 h-9 w-48 animate-pulse rounded-xl bg-slate-100" />
            ) : (
              <h1 className="mt-1 text-3xl font-black">أهلاً، {storeName} 👋</h1>
            )}
          </div>
          <Button asChild>
            <Link href="/dashboard/products">
              <Plus size={18} />إضافة منتج
            </Link>
          </Button>
        </div>

        {/* بطاقات الإحصائيات */}
        <div className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {stats.map(({ label, value, Icon, sub }) => (
            <Card className="p-5" key={label}>
              <div className="flex justify-between">
                <div>
                  <p className="text-sm font-bold text-slate-500">{label}</p>
                  {loading ? (
                    <div className="mt-3 h-8 w-24 animate-pulse rounded-lg bg-slate-100" />
                  ) : (
                    <p className="mt-3 text-2xl font-black">{value}</p>
                  )}
                </div>
                <span className="self-start rounded-xl bg-emerald-50 p-3 text-emerald-600">
                  <Icon size={20} />
                </span>
              </div>
              <p className="mt-4 text-xs text-slate-400">{sub}</p>
            </Card>
          ))}
        </div>

        {/* أحدث الطلبات */}
        <Card className="mt-7 overflow-hidden">
          <div className="flex items-center justify-between border-b p-5">
            <div>
              <h2 className="font-black">أحدث الطلبات</h2>
              <p className="mt-1 text-xs text-slate-400">طلبات وصلت من واتساب</p>
            </div>
            <Link href="/dashboard/orders" className="text-sm font-bold text-emerald-600">
              عرض الكل
            </Link>
          </div>

          {loading ? (
            <div className="space-y-1 p-4">
              {[1, 2, 3].map(i => (
                <div key={i} className="h-14 animate-pulse rounded-xl bg-slate-50" />
              ))}
            </div>
          ) : recentOrders.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-14 text-center text-slate-400">
              <Store size={36} className="text-slate-200" />
              <p className="text-sm font-bold">لا توجد طلبات بعد</p>
              <p className="text-xs">شارك رابط متجرك ليبدأ العملاء بالطلب!</p>
            </div>
          ) : (
            recentOrders.map((o, i) => (
              <div
                key={o.id}
                className="flex items-center justify-between border-b border-slate-50 p-4 text-sm last:border-0"
              >
                <b className="text-xs text-slate-500">#{String(i + 1).padStart(4, "0")}</b>
                <span className="flex-1 px-4 font-bold">{o.customer}</span>
                <b className="ml-4">{o.total.toLocaleString("ar-SA")} ر.س</b>
                <span
                  className={`mr-4 rounded-full px-2 py-1 text-xs font-bold ${
                    statusColor[o.status] ?? "bg-slate-50 text-slate-600"
                  }`}
                >
                  {o.status}
                </span>
              </div>
            ))
          )}
        </Card>
      </div>
    </AppShell>
  );
}
