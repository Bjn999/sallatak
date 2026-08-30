"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Store } from "lucide-react";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";
import { buildTenantDashboardUrl } from "@/lib/host-utils";

export default function Register() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  // Redirect to dashboard if user is already logged in
  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getUser().then(async ({ data: { user } }) => {
      if (user) {
        const { data: store } = await supabase.from("stores").select("slug").eq("owner_id", user.id).single();
        if (store) {
          window.location.href = buildTenantDashboardUrl(store.slug);
        } else {
          router.replace("/onboarding");
        }
      }
    });
  }, [router]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setMessage("");

    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: { full_name: name },
          emailRedirectTo: `${window.location.origin}/onboarding`
        }
      });
      if (error) throw error;
      setMessage("تحقق من بريدك الإلكتروني لتأكيد الحساب، ثم أكمل إنشاء المتجر.");
    } catch (e: any) {
      setMessage(e.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-slate-50 p-5" dir="rtl">
      <form onSubmit={submit} className="w-full max-w-md rounded-3xl border bg-white p-7 shadow-sm">
        <div className="flex items-center gap-2 text-xl font-black">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-600 text-white">
            <Store size={20} />
          </span>
          دكاني
        </div>
        
        <h1 className="mt-8 text-2xl font-black">ابدأ متجرك اليوم</h1>
        <p className="mt-2 text-sm text-slate-500">أنشئ حساب صاحب متجر ثم جهّز متجرك.</p>

        <label className="mt-6 block text-sm font-bold">
          الاسم
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="mt-2 h-11 w-full rounded-xl border px-3 outline-emerald-500"
          />
        </label>

        <label className="mt-4 block text-sm font-bold">
          البريد الإلكتروني
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-2 h-11 w-full rounded-xl border px-3 text-left outline-emerald-500"
            dir="ltr"
          />
        </label>

        <label className="mt-4 block text-sm font-bold">
          كلمة المرور
          <input
            type="password"
            required
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-2 h-11 w-full rounded-xl border px-3 text-left outline-emerald-500"
            dir="ltr"
          />
        </label>

        {message && (
          <p className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-700">
            {message}
          </p>
        )}

        <Button disabled={loading} className="mt-6 w-full" size="lg">
          {loading ? "جارٍ المعالجة…" : "إنشاء الحساب"}
        </Button>

        <p className="mt-5 text-center text-sm text-slate-500">
          لديك حساب بالفعل؟{" "}
          <Link href="/login" className="font-bold text-emerald-600 hover:underline">
            سجّل الدخول
          </Link>
        </p>
      </form>
    </main>
  );
}
