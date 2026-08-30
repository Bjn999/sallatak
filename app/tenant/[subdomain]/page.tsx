"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { MessageCircle, Minus, Plus, ShoppingBag, Store, X, Settings } from "lucide-react";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";

type Product = { id: string; name: string; price: number; description?: string | null };

export default function TenantStorePage() {
  const { subdomain } = useParams<{ subdomain: string }>();
  
  const [store, setStore] = useState<{ name: string; whatsapp: string; description: string | null } | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [open, setOpen] = useState(false);
  const [isOwner, setIsOwner] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadData() {
      try {
        const db = createClient();
        
        // 1. جلب بيانات المتجر
        const { data: storeData } = await db
          .from("stores")
          .select("id, name, whatsapp, description, owner_id")
          .eq("slug", subdomain)
          .single();

        if (!storeData) {
          setLoading(false);
          return;
        }
        
        setStore(storeData);

        // 2. جلب المنتجات
        const { data: list } = await db
          .from("products")
          .select("id, name, price, description")
          .eq("store_id", storeData.id)
          .eq("is_active", true);

        if (list?.length) {
          setProducts(list);
        }

        // 3. التحقق مما إذا كان الزائر هو صاحب المتجر
        const { data: { session } } = await db.auth.getSession();
        if (session && session.user.id === storeData.owner_id) {
          setIsOwner(true);
        }

      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    }
    
    if (subdomain) loadData();
  }, [subdomain]);

  const change = (id: string, amount: number) => setCart(c => ({ ...c, [id]: Math.max(0, (c[id] || 0) + amount) }));
  const count = Object.values(cart).reduce((a, b) => a + b, 0);
  const total = useMemo(() => products.reduce((sum, p) => sum + p.price * (cart[p.id] || 0), 0), [cart, products]);
  
  if (loading) {
    return <div className="min-h-screen flex items-center justify-center">جاري التحميل...</div>;
  }

  if (!store) {
    return <div className="min-h-screen flex items-center justify-center text-xl font-bold">المتجر غير موجود</div>;
  }

  const lines = products.filter(p => cart[p.id]).map(p => `• ${p.name} × ${cart[p.id]} = ${p.price * cart[p.id]} ر.س`).join("\n");
  const whatsapp = `https://wa.me/${store.whatsapp.replace(/\D/g, "")}?text=${encodeURIComponent(`مرحباً، أريد طلب المنتجات التالية:\n${lines}\n\nالإجمالي: ${total} ر.س`)}`;
  
  return (
    <main className="min-h-screen bg-[#fffdfb]" dir="rtl">
      <header className="sticky top-0 z-10 flex items-center justify-between border-b bg-white/95 px-5 py-4 backdrop-blur md:px-12">
        <Link href="/" className="flex items-center gap-2 font-black">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-emerald-600 text-white">
            <Store size={18}/>
          </span>
          {store.name}
        </Link>
        
        <div className="flex items-center gap-4">
          {isOwner ? (
            <Link href="/dashboard" className="flex items-center gap-1.5 text-sm font-bold text-emerald-600 bg-emerald-50 px-3 py-2 rounded-xl">
              <Settings size={16} />
              <span className="hidden sm:inline">إدارة المتجر</span>
            </Link>
          ) : (
            <Link href="/login" className="text-sm font-bold text-slate-500 hover:text-emerald-600">
              دخول التاجر
            </Link>
          )}
          
          <button onClick={() => setOpen(true)} className="relative rounded-xl bg-slate-900 p-2.5 text-white">
            <ShoppingBag size={19}/>
            {count > 0 && (
              <span className="absolute -left-2 -top-2 grid h-5 w-5 place-items-center rounded-full bg-emerald-500 text-[10px] font-bold">
                {count}
              </span>
            )}
          </button>
        </div>
      </header>
      
      <section className="mx-auto max-w-6xl px-5 py-14 md:px-10">
        <div className="rounded-3xl bg-rose-50 p-8 md:p-14">
          <span className="text-5xl">🌷</span>
          <p className="mt-6 text-sm font-bold text-rose-500">أهلاً بك في</p>
          <h1 className="mt-2 text-4xl font-black">{store.name}</h1>
          {store.description && <p className="mt-3 text-slate-500">{store.description}</p>}
        </div>
        
        <div className="mt-10">
          <h2 className="text-2xl font-black">منتجاتنا</h2>
          <p className="mt-2 text-sm text-slate-500">اختر ما تريد، ثم أرسل طلبك مباشرة إلى صاحب المتجر عبر واتساب.</p>
        </div>
        
        <div className="mt-7 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {products.length > 0 ? (
            products.map((p, index) => (
              <div className="rounded-2xl border border-slate-100 bg-white p-4 shadow-sm" key={p.id}>
                <div className="grid h-36 place-items-center rounded-xl bg-rose-50 text-6xl">
                  {["🧥", "👜", "🧣"][index % 3]}
                </div>
                <h3 className="mt-4 font-black">{p.name}</h3>
                <p className="mt-1 text-xs text-slate-500">{p.description || "منتج مميز من المتجر"}</p>
                <div className="mt-4 flex items-center justify-between">
                  <b className="text-emerald-600">{p.price} ر.س</b>
                  <Button size="sm" onClick={() => change(p.id, 1)}>
                    <Plus size={15}/>أضف
                  </Button>
                </div>
              </div>
            ))
          ) : (
            <div className="col-span-full py-10 text-center text-slate-400">
              لا توجد منتجات معروضة حالياً
            </div>
          )}
        </div>
      </section>
      
      {open && (
        <div className="fixed inset-0 z-20 bg-slate-900/30" onClick={() => setOpen(false)}>
          <aside onClick={e => e.stopPropagation()} className="absolute left-0 top-0 h-full w-full max-w-md bg-white p-6 shadow-2xl overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-black">سلة الطلب</h2>
              <button onClick={() => setOpen(false)}>
                <X/>
              </button>
            </div>
            {!count ? (
              <p className="mt-12 text-center text-slate-400">السلة فارغة حالياً</p>
            ) : (
              <>
                <div className="mt-7 space-y-4 pb-32">
                  {products.filter(p => cart[p.id]).map(p => (
                    <div className="flex items-center justify-between" key={p.id}>
                      <div>
                        <b>{p.name}</b>
                        <p className="mt-1 text-xs text-emerald-600">{p.price} ر.س</p>
                      </div>
                      <div className="flex items-center gap-3 rounded-lg bg-slate-100 p-1">
                        <button onClick={() => change(p.id, -1)}>
                          <Minus size={15}/>
                        </button>
                        <b className="text-sm">{cart[p.id]}</b>
                        <button onClick={() => change(p.id, 1)}>
                          <Plus size={15}/>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="absolute bottom-0 left-0 right-0 border-t bg-white p-6">
                  <div className="mb-4 flex justify-between font-black">
                    <span>الإجمالي</span>
                    <span>{total} ر.س</span>
                  </div>
                  <a href={whatsapp} target="_blank">
                    <Button className="w-full" size="lg">
                      <MessageCircle size={18}/>إرسال الطلب عبر واتساب
                    </Button>
                  </a>
                </div>
              </>
            )}
          </aside>
        </div>
      )}
    </main>
  );
}
