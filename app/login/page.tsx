"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Store } from "lucide-react";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";
import { getErrorMessage } from "@/lib/utils";

export default function Login() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  // Redirect to dashboard if user is already logged in
  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getUser().then(async ({ data: { user } }) => {
      if (user) {
        const { data: store } = await supabase.from("stores").select("id").eq("owner_id", user.id).maybeSingle();
        if (store) {
          router.replace("/dashboard");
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
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password
      });
      if (error) throw error;
      
      if (data.user) {
        const { data: store } = await supabase.from("stores").select("id").eq("owner_id", data.user.id).maybeSingle();
        if (store) {
          router.push("/dashboard");
        } else {
          router.push("/onboarding");
        }
      }
    } catch (e: unknown) {
      setMessage(getErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-gradient-to-br from-emerald-50 via-white to-slate-50 p-5 relative overflow-hidden" dir="rtl">
      {/* Decorative background elements */}
      <div className="absolute top-[-10%] right-[-5%] w-96 h-96 bg-emerald-200/40 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-[-10%] left-[-5%] w-96 h-96 bg-teal-200/30 rounded-full blur-3xl pointer-events-none" />

      <form onSubmit={submit} className="w-full max-w-md rounded-3xl bg-white/70 backdrop-blur-xl p-8 shadow-2xl shadow-emerald-900/5 ring-1 ring-slate-900/5 relative z-10 transition-all duration-300 hover:shadow-emerald-900/10">
        <div className="flex items-center gap-2 text-xl font-black">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-600 text-white">
            <Store size={20} />
          </span>
          ماركتلي
        </div>
        
        <h1 className="mt-8 text-2xl font-black">مرحباً بعودتك</h1>
        <p className="mt-2 text-sm text-slate-500">سجّل دخولك لمتابعة إدارة متجرك.</p>

        <label className="mt-6 block text-sm font-bold">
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

        <label className="mt-4 block text-sm font-bold relative">
          <div className="flex items-center justify-between">
            <span>كلمة المرور</span>
            <Link href="/forgot-password" className="text-xs font-normal text-emerald-600 hover:underline">
              نسيت كلمة المرور؟
            </Link>
          </div>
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
          {loading ? "جارٍ المعالجة…" : "تسجيل الدخول"}
        </Button>

        <p className="mt-5 text-center text-sm text-slate-500">
          ليس لديك حساب؟{" "}
          <Link href="/register" className="font-bold text-emerald-600 hover:underline">
            أنشئ حساباً جديداً
          </Link>
        </p>
      </form>
    </main>
  );
}
