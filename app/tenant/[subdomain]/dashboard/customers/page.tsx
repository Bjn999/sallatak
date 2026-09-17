"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { Card } from "@/components/ui/card";
import { MessageCircle } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export default function Customers() {
  const { subdomain } = useParams<{ subdomain: string }>();
  const [customers, setCustomers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadCustomers() {
      try {
        const db = createClient();
        const { data: store } = await db.from("stores").select("id").eq("slug", subdomain).single();
        
        if (store) {
          const { data: customersData } = await db
            .from("customers")
            .select("id, name, phone, orders(id, total)")
            .eq("store_id", store.id)
            .order("created_at", { ascending: false });

          if (customersData) {
            setCustomers(customersData.map((c: any) => ({
              name: c.name,
              phone: c.phone,
              ordersCount: c.orders?.length || 0,
              totalSpent: c.orders?.reduce((sum: number, o: any) => sum + (o.total || 0), 0) || 0
            })));
          }
        }
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    }
    
    if (subdomain) loadCustomers();
  }, [subdomain]);

  return (
    <AppShell active="/dashboard/customers">
      <div className="p-5 pb-24 md:p-9">
        <h1 className="text-3xl font-black">العملاء</h1>
        <p className="mt-2 text-sm text-slate-500">سجل بسيط لعملائك وطلباتهم السابقة.</p>
        
        {loading ? (
          <div className="mt-7 text-center text-slate-500">جاري التحميل...</div>
        ) : customers.length > 0 ? (
          <div className="mt-7 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {customers.map(c => (
              <Card key={c.phone} className="p-5">
                <div className="flex items-start justify-between">
                  <span className="grid h-12 w-12 place-items-center rounded-full bg-emerald-100 font-black text-emerald-700">
                    {c.name.charAt(0)}
                  </span>
                  <a
                    href={`https://wa.me/${c.phone}`}
                    target="_blank"
                    className="rounded-lg bg-emerald-50 p-2 text-emerald-600"
                  >
                    <MessageCircle size={18} />
                  </a>
                </div>
                <h2 className="mt-4 font-black">{c.name}</h2>
                <p dir="ltr" className="mt-1 text-sm text-slate-400">
                  +{c.phone}
                </p>
                <div className="mt-5 flex justify-between border-t pt-4 text-xs">
                  <span className="text-slate-500">{c.ordersCount} طلبات</span>
                  <b className="text-emerald-600">{c.totalSpent} ر.س</b>
                </div>
              </Card>
            ))}
          </div>
        ) : (
          <div className="mt-7 text-center text-slate-500">لا يوجد عملاء حتى الآن.</div>
        )}
      </div>
    </AppShell>
  );
}
