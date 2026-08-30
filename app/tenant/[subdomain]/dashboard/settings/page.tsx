"use client";

import { useEffect, useState } from "react";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Check, CreditCard, User } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export default function Settings() {
  const [tab, setTab] = useState<"profile" | "subscription">("profile");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [plan, setPlan] = useState("الأساسية");
  const [products, setProducts] = useState(0);

  useEffect(() => {
    try {
      const db = createClient();
      db.auth.getUser().then(async ({ data: { user } }) => {
        if (!user) return;
        setEmail(user.email || "");
        const { data: profile } = await db.from("profiles").select("full_name").eq("id", user.id).single();
        setName(profile?.full_name || "");
        const { data: store } = await db.from("stores").select("id,plans(name)").eq("owner_id", user.id).single();
        if (store) {
          setPlan((store.plans as unknown as { name: string } | null)?.name || "الأساسية");
          const { count } = await db.from("products").select("id", { count: "exact", head: true }).eq("store_id", store.id);
          setProducts(count || 0);
        }
      });
    } catch {}
  }, []);

  async function save() {
    try {
      const db = createClient();
      const { data: { user } } = await db.auth.getUser();
      if (!user) return setMessage("سجّل الدخول أولاً.");
      const { error } = await db.from("profiles").update({ full_name: name }).eq("id", user.id);
      if (error) throw error;
      setMessage("تم حفظ بياناتك بنجاح.");
    } catch (e: any) {
      setMessage(e.message);
    }
  }

  return (
    <AppShell active="/dashboard/settings">
      <div className="p-5 pb-24 md:p-9">
        <h1 className="text-3xl font-black">الإعدادات</h1>
        <p className="mt-2 text-sm text-slate-500">أدر حسابك واشتراك متجرك.</p>
        <div className="mt-7 flex gap-2 border-b">
          <button
            onClick={() => setTab("profile")}
            className={`flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-bold ${
              tab === "profile" ? "border-emerald-600 text-emerald-700" : "border-transparent text-slate-400"
            }`}
          >
            <User size={17} />الملف الشخصي
          </button>
          <button
            onClick={() => setTab("subscription")}
            className={`flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-bold ${
              tab === "subscription" ? "border-emerald-600 text-emerald-700" : "border-transparent text-slate-400"
            }`}
          >
            <CreditCard size={17} />الاشتراك
          </button>
        </div>
        {tab === "profile" ? (
          <Card className="mt-6 max-w-2xl p-6">
            <h2 className="font-black">بيانات الحساب</h2>
            <label className="mt-6 block text-sm font-bold">
              الاسم
              <input
                value={name}
                onChange={e => setName(e.target.value)}
                className="mt-2 h-11 w-full rounded-xl border px-3 outline-emerald-500"
              />
            </label>
            <label className="mt-4 block text-sm font-bold">
              البريد الإلكتروني
              <input
                disabled
                value={email}
                dir="ltr"
                className="mt-2 h-11 w-full rounded-xl border bg-slate-50 px-3 text-left text-slate-400"
              />
            </label>
            <p className="mt-2 text-xs text-slate-400">لا يمكن تعديل البريد الإلكتروني من هنا.</p>
            {message && <p className="mt-4 text-sm text-emerald-700">{message}</p>}
            <Button onClick={save} className="mt-6">
              حفظ التعديلات
            </Button>
          </Card>
        ) : (
          <div className="mt-6 max-w-3xl">
            <Card className="p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-sm text-slate-500">اشتراكك الحالي</p>
                  <h2 className="mt-1 text-2xl font-black">باقة {plan}</h2>
                  <span className="mt-3 inline-block rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">
                    نشطة
                  </span>
                </div>
                <Button asChild variant="outline">
                  <a href="/pricing">ترقية الباقة</a>
                </Button>
              </div>
            </Card>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <Card className="p-5">
                <p className="font-black">المنتجات</p>
                <p className="mt-3 text-2xl font-black text-emerald-600">
                  {products} <span className="text-sm text-slate-400">/ 20</span>
                </p>
                <div className="mt-3 h-2 rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-emerald-500"
                    style={{ width: `${Math.min(products * 5, 100)}%` }}
                  />
                </div>
              </Card>
              <Card className="p-5">
                <p className="font-black">الطلبات عبر واتساب</p>
                <p className="mt-3 text-2xl font-black text-emerald-600">غير محدودة</p>
                <p className="mt-3 text-xs text-slate-400">جميع الباقات تدعم استقبال الطلبات.</p>
              </Card>
            </div>
            <p className="mt-5 flex items-center gap-2 text-sm text-slate-500">
              <Check size={17} className="text-emerald-600" />
              لترقية اشتراكك، اختر باقة وارفع سند الإيداع البنكي.
            </p>
          </div>
        )}
      </div>
    </AppShell>
  );
}
