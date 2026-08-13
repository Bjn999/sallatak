"use client";
import { useState } from "react";
import { Check, Landmark, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";
const plans = [
    {
        name: "الأساسية",
        price: 0,
        features: [
            "حتى 20 منتجاً", "رابط متجر", "طلبات واتساب"
        ]
    },
    {
        name: "النمو",
        price: 49,
        features: [
            "منتجات غير محدودة", "تقارير المبيعات", "دعم أسرع"
        ]
    },
    {
        name: "الأعمال",
        price: 99,
        features: [
            "كل مزايا النمو", "أولوية الدعم", "فريق المتجر قريباً"
        ]
    }
];
export default function Pricing() {
    const [selected, setSelected] = useState(1),
        [file, setFile] = useState<File | null>(null),
        [msg, setMsg] = useState("");

    async function send() {
        if (!file) {
            setMsg("اختر سند الإيداع أولاً.");
            return
        } 
        try {
            const s = createClient();
            const { data: { user } } = await s.auth.getUser();

            if (!user) throw new Error("سجّل الدخول أولاً.");

            const { data: store } = await s.from("stores").select("id").eq("owner_id", user.id).single(); 
            
            if (!store) throw new Error("أنشئ متجرك أولاً."); 

            const path = `${user.id}/${Date.now()}-${file.name}`; 
            
            const { error: upload } = await s.storage.from("bank-receipts").upload(path, file); 
            
            if (upload) throw upload; 
            
            const { data: plan } = await s.from("plans").select("id").eq("name", plans[selected].name).single(); 
            
            const { error } = await s.from("deposit_requests").insert({ store_id: store.id, plan_id: plan?.id, amount: plans[selected].price, receipt_path: path }); 
            
            if (error) throw error; 
            
            setMsg("تم إرسال السند للمراجعة. سنفعّل الباقة بعد اعتماده.");
            
        } catch (e: any) { 
            setMsg(e.message) 
        }
    }
    return (
        <main className="min-h-screen bg-slate-50 p-5" dir="rtl">
            <header className="mx-auto flex max-w-6xl justify-between py-4">
                <a href="/" className="text-xl font-black text-emerald-600">دكاني</a>
                <a href="/dashboard" className="text-sm font-bold text-slate-500">لوحة التحكم</a>
            </header>
            <section className="mx-auto max-w-6xl py-10 text-center">
                <h1 className="text-4xl font-black">باقات تناسب نمو متجرك</h1>
                <p className="mt-3 text-slate-500">الدفع عبر الإيداع البنكي فقط، ثم مراجعة السند من الإدارة.</p>
                <div className="mt-10 grid gap-5 md:grid-cols-3">
                    {plans.map((p, i) => <button onClick={() => setSelected(i)} key={p.name} className={`rounded-3xl border bg-white p-7 text-right ${selected === i ? "border-emerald-500 ring-1 ring-emerald-500" : "border-slate-100"}`}>
                        <h2 className="text-xl font-black">{p.name}</h2>
                        <p className="mt-4 text-3xl font-black">{p.price === 0 ? "مجاناً" : `${p.price} ر.س`}</p>
                        <small className="text-sm text-slate-400"> / شهرياً</small>
                        <div className="mt-6 space-y-3 text-sm">
                            {p.features.map(x => (
                                <p className="flex gap-2" key={x}>
                                    <Check size={17} className="text-emerald-600" />{x}
                                </p>
                            ))}
                        </div>
                    </button>)}
                </div>
                <div className="mx-auto mt-10 max-w-xl rounded-3xl bg-white p-7 text-right shadow-sm">
                    <div className="flex items-center gap-3">
                        <span className="rounded-xl bg-emerald-50 p-3 text-emerald-600"><Landmark /></span>
                        <div>
                            <h2 className="font-black">إيداع بنكي</h2>
                            <p className="text-xs text-slate-500">البنك: بنك اليمن الدولي · الحساب: 123456789</p>
                        </div>
                    </div>
                    <label className="mt-6 flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed p-5 text-sm font-bold text-slate-500">
                        <Upload size={18} />{file ? file.name : "ارفع صورة أو PDF لسند الإيداع"}
                        <input type="file" accept="image/*,.pdf" className="hidden" onChange={e => setFile(e.target.files?.[0] || null)} />
                    </label>
                    {msg && <p className="mt-4 text-sm text-emerald-700">{msg}</p>}
                    <Button onClick={send} className="mt-5 w-full">إرسال للمراجعة</Button>
                </div>
            </section>
        </main>
    )
}
