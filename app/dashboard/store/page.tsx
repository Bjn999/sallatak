"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { MessageCircle, Minus, Plus, ShoppingBag, Store as StoreIcon, X } from "lucide-react";

const products = [
  { id: 1, name: "عباية حرير", price: 230, emoji: "🧥", desc: "عباية أنيقة بخامة ناعمة" },
  { id: 2, name: "حقيبة أنيقة", price: 150, emoji: "👜", desc: "حقيبة عملية لكل يوم" },
  { id: 3, name: "وشاح ناعم", price: 75, emoji: "🧣", desc: "لون يناسب كل إطلالة" },
  { id: 4, name: "طقم إكسسوارات", price: 90, emoji: "✨", desc: "تفاصيل تكمل أناقتك" }
];

export default function Store() {
  const [cart, setCart] = useState<Record<number, number>>({});
  const [open, setOpen] = useState(false);
  const total = useMemo(() => products.reduce((s, p) => s + p.price * (cart[p.id] || 0), 0), [cart]);
  const count = Object.values(cart).reduce((a, b) => a + b, 0);
  const change = (id: number, n: number) =>
    setCart(c => ({ ...c, [id]: Math.max(0, (c[id] || 0) + n) }));
  const message = products
    .filter(p => cart[p.id])
    .map(p => `- ${p.name} × ${cart[p.id]} = ${p.price * cart[p.id]} ر.س`)
    .join("%0A");

  return (
    <main className="min-h-screen bg-[#fffdfb]" dir="rtl">
      <header className="sticky top-0 z-10 flex items-center justify-between border-b bg-white/95 px-5 py-4 backdrop-blur md:px-12">
        <Link href="/dashboard" className="flex items-center gap-2 font-black">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-emerald-600 text-white">
            <StoreIcon size={18} />
          </span>
          متجر وردة
        </Link>
        <button onClick={() => setOpen(true)} className="relative rounded-xl bg-slate-900 p-2.5 text-white">
          <ShoppingBag size={19} />
          {count > 0 && (
            <span className="absolute -left-2 -top-2 grid h-5 w-5 place-items-center rounded-full bg-emerald-500 text-[10px] font-bold">
              {count}
            </span>
          )}
        </button>
      </header>
      <section className="mx-auto max-w-6xl px-5 py-14 md:px-10">
        <div className="rounded-3xl bg-rose-50 p-8 md:p-14">
          <span className="text-5xl">🌷</span>
          <p className="mt-6 text-sm font-bold text-rose-500">أهلاً بك في</p>
          <h1 className="mt-2 text-4xl font-black">متجر وردة</h1>
          <p className="mt-3 text-slate-500">اختيارات ناعمة صُممت لتُشبهك.</p>
        </div>
        <div className="mt-10 flex items-end justify-between">
          <div>
            <h2 className="text-2xl font-black">منتجاتنا</h2>
            <p className="mt-2 text-sm text-slate-500">أضف ما يعجبك إلى السلة ثم أرسل طلبك عبر واتساب.</p>
          </div>
          <span className="text-sm font-bold text-emerald-600">الدفع عند الاتفاق</span>
        </div>
        <div className="mt-7 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {products.map(p => (
            <div className="rounded-2xl border border-slate-100 bg-white p-4 shadow-sm" key={p.id}>
              <div className="grid h-36 place-items-center rounded-xl bg-rose-50 text-6xl">{p.emoji}</div>
              <h3 className="mt-4 font-black">{p.name}</h3>
              <p className="mt-1 text-xs text-slate-500">{p.desc}</p>
              <div className="mt-4 flex items-center justify-between">
                <b className="text-emerald-600">{p.price} ر.س</b>
                <Button size="sm" onClick={() => change(p.id, 1)}>
                  <Plus size={15} />أضف
                </Button>
              </div>
            </div>
          ))}
        </div>
      </section>
      {open && (
        <div className="fixed inset-0 z-20 bg-slate-900/30" onClick={() => setOpen(false)}>
          <aside onClick={e => e.stopPropagation()} className="absolute left-0 top-0 h-full w-full max-w-md bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-black">سلة الطلب</h2>
              <button onClick={() => setOpen(false)}>
                <X />
              </button>
            </div>
            {count === 0 ? (
              <p className="mt-12 text-center text-slate-400">السلة فارغة حالياً</p>
            ) : (
              <>
                <div className="mt-7 space-y-4">
                  {products
                    .filter(p => cart[p.id])
                    .map(p => (
                      <div className="flex items-center justify-between" key={p.id}>
                        <div>
                          <b>{p.name}</b>
                          <p className="mt-1 text-xs text-emerald-600">{p.price} ر.س</p>
                        </div>
                        <div className="flex items-center gap-3 rounded-lg bg-slate-100 p-1">
                          <button onClick={() => change(p.id, -1)}>
                            <Minus size={15} />
                          </button>
                          <b className="text-sm">{cart[p.id]}</b>
                          <button onClick={() => change(p.id, 1)}>
                            <Plus size={15} />
                          </button>
                        </div>
                      </div>
                    ))}
                </div>
                <div className="absolute bottom-6 left-6 right-6 border-t pt-5">
                  <div className="mb-4 flex justify-between font-black">
                    <span>الإجمالي</span>
                    <span>{total} ر.س</span>
                  </div>
                  <a
                    href={`https://wa.me/967777000000?text=${encodeURIComponent(
                      `مرحباً، أريد طلب المنتجات التالية:\n${message}\n\nالإجمالي: ${total} ر.س`
                    )}`}
                    target="_blank"
                  >
                    <Button className="w-full" size="lg">
                      <MessageCircle size={18} />إرسال الطلب عبر واتساب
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
