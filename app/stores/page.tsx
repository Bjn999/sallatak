"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { BrandLogo } from "@/components/brand-logo";
import { createClient } from "@/lib/supabase/client";

type Shop = { id: string; name: string; slug: string; category: string; description?: string }; 

export default function Stores() {
    const [shops, setShops] = useState<Shop[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        async function fetchStores() {
            try {
                const { data } = await createClient()
                    .from("stores")
                    .select("id,name,slug,category,description")
                    .eq("status", "active")
                    .not("slug", "is", null)
                    .order("is_featured", { ascending: false });
                    
                if (data) {
                    setShops(data);
                }
            } catch (err) {
                console.error(err);
            } finally {
                setLoading(false);
            }
        }
        fetchStores();
    }, []); 

    return <main className="min-h-screen bg-slate-50" dir="rtl">
        <header className="mx-auto flex max-w-6xl items-center justify-between p-5">
            <Link href="/" aria-label="سلتك - الرئيسية"><BrandLogo size="sm" /></Link>
            <Link href="/register" className="text-sm font-bold text-slate-600">أنشئ متجرك</Link>
        </header>
        
        <section className="mx-auto max-w-6xl px-5 py-12">
            <span className="text-sm font-bold text-emerald-600">اكتشف المتاجر</span>
            <h1 className="mt-3 text-4xl font-black">كل المتاجر على سلتك</h1>
            <p className="mt-3 text-slate-500">تسوّق من المتاجر المحلية واطلب منتجاتك بكل سهولة وسرعة.</p>
            
            {loading ? (
                <div className="mt-10 text-center text-slate-500">جاري التحميل...</div>
            ) : shops.length > 0 ? (
                <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                    {shops.map((s, i) => (
                        <Link href={`/store/${s.slug}`} key={s.id} className="rounded-3xl border bg-white p-6 transition hover:-translate-y-1 hover:shadow-lg">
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
            ) : (
                <div className="mt-10 text-center text-slate-500">لا توجد متاجر حالياً.</div>
            )}
        </section>
    </main>
}