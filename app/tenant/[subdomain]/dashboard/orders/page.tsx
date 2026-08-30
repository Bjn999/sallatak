"use client";

import { useState } from "react";
import { AppShell } from "@/components/app-shell";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { MessageCircle } from "lucide-react";

const rows = [
  { id: "#1048", name: "سارة أحمد", phone: "967777000111", total: "230 ر.س", status: "جديد" },
  { id: "#1047", name: "نورة علي", phone: "967777000222", total: "145 ر.س", status: "قيد التجهيز" },
  { id: "#1046", name: "أمل محمد", phone: "967777000333", total: "310 ر.س", status: "مكتمل" }
];

export default function Orders() {
  const [orders, setOrders] = useState(rows);
  const update = (id: string, status: string) =>
    setOrders(orders.map(o => (o.id === id ? { ...o, status } : o)));

  return (
    <AppShell active="/dashboard/orders">
      <div className="p-5 pb-24 md:p-9">
        <h1 className="text-3xl font-black">الطلبات</h1>
        <p className="mt-2 text-sm text-slate-500">طلبات عملائك الواردة من رابط المتجر وواتساب.</p>
        <Card className="mt-7 overflow-hidden">
          <div className="hidden grid-cols-[.8fr_1.2fr_1fr_1fr_1.5fr] gap-3 bg-slate-50 p-4 text-xs font-bold text-slate-400 md:grid">
            <span>رقم الطلب</span>
            <span>العميل</span>
            <span>الإجمالي</span>
            <span>الحالة</span>
            <span>إجراءات</span>
          </div>
          {orders.map(o => (
            <div
              key={o.id}
              className="grid gap-3 border-t border-slate-100 p-4 md:grid-cols-[.8fr_1.2fr_1fr_1fr_1.5fr] md:items-center"
            >
              <b>{o.id}</b>
              <div>
                <b className="block text-sm">{o.name}</b>
                <span className="text-xs text-slate-400">{o.phone}</span>
              </div>
              <b>{o.total}</b>
              <select
                value={o.status}
                onChange={e => update(o.id, e.target.value)}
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
                  <MessageCircle size={15} />
                  مراسلة العميل
                </a>
              </Button>
            </div>
          ))}
        </Card>
      </div>
    </AppShell>
  );
}
