"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Store } from "lucide-react";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";

const categories = [
  "أزياء وملابس",
  "أطعمة ومشروبات",
  "تجميل وعناية",
  "هدايا ومنوعات",
  "إلكترونيات",
  "مجال آخر",
];

export default function Onboarding() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [category, setCategory] = useState(categories[0]);
  const [msg, setMsg] = useState("");
  const [loading, setLoading] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setMsg("");
    try {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        router.push("/login");
        return;
      }

      const { data: freePlan, error: planError } = await supabase
        .from("plans")
        .select("id")
        .eq("monthly_price", 0)
        .single();
      if (planError) throw planError;

      // لا يتم إنشاء slug — يُترك فارغاً حتى يتم تفعيله من الإدارة لاحقاً
      const { error } = await supabase.from("stores").insert({
        owner_id: user.id,
        name,
        slug: null, // فارغ — لا نطاق فرعي بشكل افتراضي
        whatsapp,
        category,
        plan_id: freePlan.id,
        subscription_status: "active",
        custom_domain_enabled: false, // معطّل افتراضياً
      });
      if (error) throw error;

      router.push("/dashboard");
    } catch (e: any) {
      setMsg(e.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main
      className="min-h-screen bg-gradient-to-br from-emerald-50 via-white to-slate-50 p-5 relative overflow-hidden"
      dir="rtl"
    >
      {/* Decorative */}
      <div className="absolute top-[-10%] right-[-5%] w-96 h-96 bg-emerald-200/40 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-[-10%] left-[-5%] w-96 h-96 bg-teal-200/30 rounded-full blur-3xl pointer-events-none" />

      <form
        onSubmit={save}
        className="mx-auto mt-10 max-w-2xl rounded-3xl bg-white/70 backdrop-blur-xl p-8 shadow-2xl shadow-emerald-900/5 ring-1 ring-slate-900/5 relative z-10 md:p-10"
      >
        {/* Logo */}
        <div className="flex items-center gap-2 text-xl font-black">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-600 text-white">
            <Store size={20} />
          </span>
          دكاني
        </div>

        <span className="mt-8 block text-sm font-bold text-emerald-600">
          الخطوة الأخيرة
        </span>
        <h1 className="mt-3 text-3xl font-black">أنشئ متجرك</h1>
        <p className="mt-2 text-sm text-slate-500">
          سيتم تفعيل الباقة المجانية تلقائياً، ثم تنتقل إلى لوحة التحكم.
        </p>

        <div className="mt-7 grid gap-4 md:grid-cols-2">
          <label className="text-sm font-bold">
            اسم المتجر
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="متجر وردة"
              className="mt-2 h-11 w-full rounded-xl border px-3 outline-emerald-500"
            />
          </label>

          <label className="text-sm font-bold">
            رقم واتساب
            <input
              required
              value={whatsapp}
              onChange={(e) => setWhatsapp(e.target.value)}
              placeholder="9677…"
              dir="ltr"
              className="mt-2 h-11 w-full rounded-xl border px-3 outline-emerald-500"
            />
          </label>

          <label className="text-sm font-bold md:col-span-2">
            مجال المتجر
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="mt-2 h-11 w-full rounded-xl border px-3 outline-emerald-500"
            >
              {categories.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
        </div>

        {msg && <p className="mt-4 text-sm text-rose-600">{msg}</p>}

        <Button disabled={loading} className="mt-7 w-full" size="lg">
          {loading ? "جارٍ الإنشاء…" : "دخول لوحة التحكم"}
        </Button>
      </form>
    </main>
  );
}
