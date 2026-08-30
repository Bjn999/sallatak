"use client";
import { useState } from "react";
import { AppShell } from "@/components/app-shell";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Plus, Search } from "lucide-react";

const initial = [
  { name: "عباية حرير", price: "230 ر.س", stock: 12, icon: "🧥" },
  { name: "حقيبة أنيقة", price: "150 ر.س", stock: 7, icon: "👜" },
  { name: "وشاح ناعم", price: "75 ر.س", stock: 3, icon: "🧣" },
  { name: "طقم إكسسوارات", price: "90 ر.س", stock: 0, icon: "✨" }
];

export default function Products() {
  const [items, setItems] = useState(initial);
  const [search, setSearch] = useState("");

  return (
    <AppShell active="/dashboard/products">
      <div className="p-5 pb-24 md:p-9">
        <div className="flex flex-wrap justify-between gap-4">
          <div>
            <h1 className="text-3xl font-black">المنتجات</h1>
            <p className="mt-2 text-sm text-slate-500">أدر كتالوج متجرك الذي يراه عملاؤك.</p>
          </div>
          <Button onClick={() => setItems([...items, { name: "منتج جديد", price: "0 ر.س", stock: 0, icon: "📦" }])}>
            <Plus size={18} /> إضافة منتج
          </Button>
        </div>
        <div className="mt-7 flex max-w-md items-center gap-2 rounded-xl border bg-white px-3">
          <Search size={18} className="text-slate-400" />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="ابحث عن منتج"
            className="h-11 w-full outline-none"
          />
        </div>
        <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {items
            .filter(i => i.name.includes(search))
            .map((p, i) => (
              <Card key={i} className="p-5">
                <div className="flex justify-between">
                  <span className="grid h-14 w-14 place-items-center rounded-xl bg-rose-50 text-3xl">{p.icon}</span>
                  <button onClick={() => setItems(items.filter((_, n) => n !== i))} className="text-xs font-bold text-rose-500">
                    حذف
                  </button>
                </div>
                <h2 className="mt-5 font-black">{p.name}</h2>
                <p className="mt-1 font-bold text-emerald-600">{p.price}</p>
                <div className="mt-4 border-t pt-3 text-xs text-slate-500">
                  المخزون: <b className={p.stock < 4 ? "text-amber-600" : "text-slate-700"}>{p.stock} قطعة</b>
                </div>
              </Card>
            ))}
        </div>
      </div>
    </AppShell>
  );
}
