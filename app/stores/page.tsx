"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Store } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

type Shop = { id: string; name: string; slug: string; category: string; description?: string }; 

const demo: Shop[] = [
    { id: "1", name: "متجر وردة", slug: "warda", category: "أزياء وملابس", description: "اختيارات ناعمة لكل يوم" },
    { id: "2", name: "بيت الحلوى", slug: "sweet-home", category: "أطعمة ومشروبات", description: "حلويات مصنوعة بحب" },
    { id: "3", name: "لمعة", slug: "lama", category: "تجميل وعناية", description: "عناية وجمال" }
];

export default function Stores() {
    const [shops, setShops] = useState(demo);
    useEffect(() => {
        try {
            createClient().from("stores").select("id,name,slug,category,description").order("is_featured", { ascending: false }).then(({ data }) => {
                if (data?.length) setShops(data)
            })
        } catch { }
    }, []); 

    return <main className="min-h-screen bg-slate-50" dir="rtl">
        <header className="mx-auto flex max-w-6xl items-center justify-between p-5">
            <Link href="/" className="flex items-center gap-2 text-xl font-black text-emerald-600"><Store />دكاني</Link>
            <Link href="/auth" className="text-sm font-bold text-slate-600">أنشئ متجرك</Link>
        </header>
        
        <section className="mx-auto max-w-6xl px-5 py-12">
            <span className="text-sm font-bold text-emerald-600">اكتشف المتاجر</span>
            <h1 className="mt-3 text-4xl font-black">كل المتاجر على دكاني</h1>
            <p className="mt-3 text-slate-500">تسوّق من المتاجر المحلية واطلب مباشرة عبر واتساب.</p>
            
            <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {shops.map((s, i) => (
                    <Link href={`/s/${s.slug}`} key={s.id} className="rounded-3xl border bg-white p-6 transition hover:-translate-y-1 hover:shadow-lg">
                        <div className={`grid h-16 w-16 place-items-center rounded-2xl text-3xl ${["bg-rose-50", "bg-amber-50", "bg-violet-50"][i % 3]}`}>
                            {["🌷", "🍰", "✨"][i % 3]}
                        </div>
                        <p className="mt-6 text-xs font-bold text-emerald-600">{s.category}</p>
                        <h2 className="mt-2 text-xl font-black">{s.name}</h2>
                        <p className="mt-2 text-sm text-slate-500">{s.description || "تسوّق أحدث المنتجات"}</p>
                        <span className="mt-6 inline-block text-sm font-bold text-emerald-600">زيارة المتجر ←</span>
                    </Link>
                ))}
            </div>
        </section>
    </main>
}