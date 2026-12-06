"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  ClipboardList,
  Package,
  Plus,
  Store,
  TrendingUp,
  Users,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useMerchantStore } from "@/components/dashboard/store-context";
import { formatPrice } from "@/lib/currency";

type RecentOrder = {
  id: string;
  code: string;
  customerName: string;
  total: number;
  status: string;
  createdAt: string;
};

const STATUS_META: Record<string, { label: string; badge: string }> = {
  new: { label: "جديد", badge: "bg-blue-50 text-blue-700" },
  processing: { label: "قيد التجهيز", badge: "bg-amber-50 text-amber-700" },
  completed: { label: "مكتمل", badge: "bg-emerald-50 text-emerald-700" },
  cancelled: { label: "ملغي", badge: "bg-rose-50 text-rose-700" },
};

export default function DashboardOverviewPage() {
  const { store } = useMerchantStore();
  const [totalSales, setTotalSales] = useState<number>(0);
  const [newOrders, setNewOrders] = useState<number>(0);
  const [totalProducts, setTotalProducts] = useState<number>(0);
  const [lowStock, setLowStock] = useState<number>(0);
  const [totalCustomers, setTotalCustomers] = useState<number>(0);
  const [recentOrders, setRecentOrders] = useState<RecentOrder[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadStats() {
      try {
        const db = createClient();
        const storeId = store.id;

        const [
          completedRes,
          newOrdersRes,
          productsCountRes,
          lowStockRes,
          customersCountRes,
          recentOrdersRes,
        ] = await Promise.all([
          db
            .from("orders")
            .select("total")
            .eq("store_id", storeId)
            .eq("status", "completed"),
          db
            .from("orders")
            .select("id", { count: "exact", head: true })
            .eq("store_id", storeId)
            .eq("status", "new"),
          db
            .from("products")
            .select("id", { count: "exact", head: true })
            .eq("store_id", storeId),
          db
            .from("products")
            .select("id", { count: "exact", head: true })
            .eq("store_id", storeId)
            .lte("stock", 3),
          db
            .from("customers")
            .select("id", { count: "exact", head: true })
            .eq("store_id", storeId),
          db
            .from("orders")
            .select("id, total, status, created_at, customers(name)")
            .eq("store_id", storeId)
            .order("created_at", { ascending: false })
            .limit(5),
        ]);

        const salesSum = (
          (completedRes.data || []) as Array<{ total?: number | string | null }>
        ).reduce((sum, o) => sum + Number(o.total || 0), 0);
        setTotalSales(salesSum);
        setNewOrders(newOrdersRes.count || 0);
        setTotalProducts(productsCountRes.count || 0);
        setLowStock(lowStockRes.count || 0);
        setTotalCustomers(customersCountRes.count || 0);

        type RawRecentOrder = {
          id: string;
          total?: number | string | null;
          status?: string | null;
          created_at: string;
          customers?: { name?: string | null } | Array<{ name?: string | null }> | null;
        };

        setRecentOrders(
          ((recentOrdersRes.data || []) as RawRecentOrder[]).map((o) => {
            const customer = Array.isArray(o.customers)
              ? o.customers[0]
              : o.customers;
            return {
              id: o.id,
              code: "#" + String(o.id).replace(/-/g, "").slice(0, 6).toUpperCase(),
              customerName: customer?.name || "عميل",
              total: Number(o.total || 0),
              status: o.status || "new",
              createdAt: o.created_at,
            };
          })
        );
      } catch (e) {
        console.error(e);
      } finally {
        setLoading(false);
      }
    }

    loadStats();
  }, [store.id]);

  const stats = [
    {
      label: "إجمالي المبيعات",
      value: formatPrice(totalSales, store.currency),
      Icon: TrendingUp,
      sub: "من الطلبات المكتملة",
    },
    {
      label: "طلبات جديدة",
      value: String(newOrders),
      Icon: ClipboardList,
      sub: "بانتظار التجهيز",
    },
    {
      label: "المنتجات",
      value: `${totalProducts} / ${store.effectiveProductLimit}`,
      Icon: Package,
      sub: lowStock > 0 ? `${lowStock} مخزونها منخفض أو منتهٍ` : "المخزون بحالة جيدة",
    },
    {
      label: "إجمالي العملاء",
      value: String(totalCustomers),
      Icon: Users,
      sub: "عملاء مسجلون في متجرك",
    },
  ];

  return (
    <AppShell active="/dashboard">
      <div className="p-5 pb-24 md:p-9">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm text-slate-500">ملخص متجرك اليوم</p>
            <h1 className="mt-1 text-3xl font-black">أهلاً، {store.name} 👋</h1>
          </div>
          <Button asChild>
            <Link href="/dashboard/products">
              <Plus size={18} /> إدارة المنتجات
            </Link>
          </Button>
        </div>

        <div className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {stats.map(({ label, value, Icon, sub }) => (
            <Card className="p-5" key={label}>
              <div className="flex justify-between">
                <div>
                  <p className="text-sm font-bold text-slate-500">{label}</p>
                  {loading ? (
                    <div className="mt-3 h-8 w-24 animate-pulse rounded-lg bg-slate-100" />
                  ) : (
                    <p className="mt-3 text-2xl font-black text-slate-900">{value}</p>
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

        <Card className="mt-7 overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-100 p-5">
            <div>
              <h2 className="font-black">أحدث الطلبات</h2>
              <p className="mt-1 text-xs text-slate-400">
                آخر 5 طلبات وصلت عبر رابط المتجر
              </p>
            </div>
            <Link
              href="/dashboard/orders"
              className="text-sm font-bold text-emerald-600 hover:underline"
            >
              عرض الكل
            </Link>
          </div>

          {loading ? (
            <div className="space-y-2 p-4">
              {[1, 2, 3].map((i) => (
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
            recentOrders.map((o) => {
              const meta = STATUS_META[o.status] || {
                label: o.status,
                badge: "bg-slate-50 text-slate-600",
              };
              return (
                <div
                  key={o.id}
                  className="flex items-center justify-between gap-3 border-b border-slate-50 p-4 text-sm last:border-0"
                >
                  <b className="text-xs text-slate-500">{o.code}</b>
                  <span className="flex-1 truncate font-bold text-slate-800">
                    {o.customerName}
                  </span>
                  <b className="text-slate-900">
                    {formatPrice(o.total, store.currency)}
                  </b>
                  <span
                    className={`rounded-full px-2.5 py-1 text-xs font-bold ${meta.badge}`}
                  >
                    {meta.label}
                  </span>
                </div>
              );
            })
          )}
        </Card>
      </div>
    </AppShell>
  );
}
