"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Home } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { createClient } from "@/lib/supabase/client";
import { getErrorMessage } from "@/lib/utils";

export default function Register() {
  const router = useRouter();
  const toast = useToast();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  // Redirect to admin/dashboard/onboarding if user is already logged in
  useEffect(() => {
    let active = true;
    const supabase = createClient();
    supabase.auth.getUser().then(async ({ data: { user } }) => {
      if (!active || !user) return;
      const { data: profile } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", user.id)
        .maybeSingle();

      if (!active) return;
      if (profile?.role === "admin") {
        router.replace("/admin");
        return;
      }

      const { data: store } = await supabase
        .from("stores")
        .select("id")
        .eq("owner_id", user.id)
        .maybeSingle();

      if (!active) return;
      router.replace(store ? "/dashboard" : "/onboarding");
    });

    return () => {
      active = false;
    };
  }, [router]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);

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
      toast.success("تحقق من بريدك الإلكتروني لتأكيد الحساب، ثم أكمل إنشاء المتجر.", {
        durationMs: 6500,
      });
    } catch (e: unknown) {
      toast.error(getErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-slate-50 p-5" dir="rtl">
      <form onSubmit={submit} className="w-full max-w-md rounded-3xl border bg-white p-7 shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <Link href="/" className="inline-block" aria-label="سلتك - الرئيسية">
            <BrandLogo size="md" />
          </Link>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-600 hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-700 transition"
          >
            <Home size={14} />
            الرئيسية
          </Link>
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
