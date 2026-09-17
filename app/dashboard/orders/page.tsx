"use client";

import { useEffect, useState } from "react";
import { AppShell } from "@/components/app-shell";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { MessageCircle } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

type Order = {
  id: string;
  real_id: string;
  name: string;
  phone: string;
  total: number;
  status: string;
};

export default function Orders() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [storeId, setStoreId] = useState<string | null>(null);

  useEffect(() => {
    async function loadOrders() {
      try {
        const db = createClient();
        // جلب المتجر باستخدام owner_id بدلاً من slug
        const { data: { user } } = await db.auth.getUser();
        if (!user) return;

        const { data: store } = await db.from("stores").select("id").eq("owner_id", user.id).single();

        if (store) {
          setStoreId(store.id);
          const { data: ordersData } = await db
            .from("orders")
            .select("id, total, status, customers(name, phone)")
            .eq("store_id", store.id)
            .order("created_at", { ascending: false });

          if (ordersData) {
            setOrders(ordersData.map((o: any) => ({
              id: "#" + o.id.split('-')[0].slice(0, 5).toUpperCase(),
              real_id: o.id,
              name: o.customers?.name || "عميل مجهول",
              phone: o.customers?.phone || "",
              total: o.total,
              status: o.status === 'new' ? 'جديد' : o.status === 'processing' ? 'قيد التجهيز' : o.status === 'completed' ? 'مكتمل' : o.status === 'cancelled' ? 'ملغي' : o.status
            })));
          }
        }
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    }

    loadOrders();
  }, []);

  const update = async (id: string, real_id: string, newStatus: string) => {
    setOrders(orders.map(o => (o.id === id ? { ...o, status: newStatus } : o)));

    const dbStatus = newStatus === 'جديد' ? 'new' : newStatus === 'قيد التجهيز' ? 'processing' : newStatus === 'مكتمل' ? 'completed' : newStatus === 'ملغي' ? 'cancelled' : newStatus;

    const db = createClient();
    await db.from("orders").update({ status: dbStatus }).eq("id", real_id);
  };

  return (
    <AppShell active="/dashboard/orders">
      <div className="p-5 pb-24 md:p-9">
        <h1 className="text-3xl font-black">الطلبات</h1>
        <p className="mt-2 text-sm text-slate-500">طلبات عملائك الواردة من رابط المتجر وواتساب.</p>

        {loading ? (
          <div className="mt-7 text-center text-slate-500">جاري التحميل...</div>
        ) : (
          <Card className="mt-7 overflow-hidden">
            <div className="hidden grid-cols-[.8fr_1.2fr_1fr_1fr_1.5fr] gap-3 bg-slate-50 p-4 text-xs font-bold text-slate-400 md:grid">
              <span>رقم الطلب</span>
              <span>العميل</span>
              <span>الإجمالي</span>
              <span>الحالة</span>
              <span>إجراءات</span>
            </div>
            {orders.length > 0 ? (
              orders.map(o => (
                <div
                  key={o.id}
                  className="grid gap-3 border-t border-slate-100 p-4 md:grid-cols-[.8fr_1.2fr_1fr_1fr_1.5fr] md:items-center"
                >
                  <b>{o.id}</b>
                  <div>
                    <b className="block text-sm">{o.name}</b>
                    <span className="text-xs text-slate-400" dir="ltr">+{o.phone}</span>
                  </div>
                  <b>{o.total} ر.س</b>
                  <select
                    value={o.status}
                    onChange={e => update(o.id, o.real_id, e.target.value)}
                    className="rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs font-bold outline-emerald-500"
                  >
                    <option>جديد</option>
                    <option>قيد التجهيز</option>
                    <option>مكتمل</option>
                    <option>ملغي</option>
                  </select>
                  <Button variant="outline" size="sm" asChild>
                    <a
                      target="_blank"
                      href={`https://wa.me/${o.phone}?text=${encodeURIComponent(
                        `مرحباً ${o.name}، بخصوص طلبك ${o.id}`
                      )}`}
                    >
                      <MessageCircle size={15} className="ml-2" />
                      مراسلة العميل
                    </a>
                  </Button>
                </div>
              ))
            ) : (
              <div className="p-8 text-center text-slate-500">لا توجد طلبات بعد.</div>
            )}
          </Card>
        )}
      </div>
    </AppShell>
  );
}
