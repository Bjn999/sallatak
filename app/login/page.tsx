"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { AlertCircle, Home } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { createClient } from "@/lib/supabase/client";
import { getErrorMessage } from "@/lib/utils";

export default function Login() {
  const toast = useToast();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState(false);

  async function resolveUserDestination(userId: string) {
    const supabase = createClient();
    const { data: profile } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", userId)
      .maybeSingle();

    if (profile?.role === "admin") {
      return "/admin";
    }

    const { data: store } = await supabase
      .from("stores")
      .select("id")
      .eq("owner_id", userId)
      .maybeSingle();

    return store ? "/dashboard" : "/onboarding";
  }

  // Redirect directly to admin/dashboard/onboarding if already logged in (zero flash)
  useEffect(() => {
    let active = true;
    const supabase = createClient();

    supabase.auth.getUser().then(async ({ data: { user } }) => {
      if (!active) return;
      if (user) {
        const { data: profile } = await supabase
          .from("profiles")
          .select("role")
          .eq("id", user.id)
          .maybeSingle();

        if (!active) return;
        if (profile?.role === "admin") {
          window.location.replace("/admin");
          return;
        }

        const { data: store } = await supabase
          .from("stores")
          .select("id")
          .eq("owner_id", user.id)
          .maybeSingle();

        if (!active) return;
        window.location.replace(store ? "/dashboard" : "/onboarding");
        return;
      }
      if (!active) return;
      if (typeof window !== "undefined") {
        const params = new URLSearchParams(window.location.search);
        if (params.get("reason") === "session_expired") {
          setSessionExpiredNotice(true);
        }
      }
      setCheckingSession(false);
    });

    return () => {
      active = false;
    };
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);

    try {
      const supabase = createClient();
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password
      });
      if (error) throw error;
      
      if (data.user) {
        const destination = await resolveUserDestination(data.user.id);
        // انتقال كامل لضمان قراءة الخادم لجلسة الحساب الجديد بدون كاش الحساب السابق
        window.location.replace(destination);
        return;
      }
      setLoading(false);
    } catch (e: unknown) {
      toast.error(getErrorMessage(e));
      setLoading(false);
    }
  }

  if (checkingSession) {
    return (
      <main
        className="grid min-h-screen place-items-center bg-gradient-to-br from-emerald-50 via-white to-slate-50 p-5"
        dir="rtl"
      >
        <div className="flex flex-col items-center gap-3">
          <div className="h-9 w-9 animate-spin rounded-full border-4 border-slate-200 border-t-emerald-600" />
          <p className="text-sm font-bold text-slate-500">جارٍ التحقق من الجلسة...</p>
        </div>
      </main>
    );
  }

  return (
    <main className="grid min-h-screen place-items-center bg-gradient-to-br from-emerald-50 via-white to-slate-50 p-5 relative overflow-hidden" dir="rtl">
      {/* Decorative background elements */}
      <div className="absolute top-[-10%] right-[-5%] w-96 h-96 bg-emerald-200/40 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-[-10%] left-[-5%] w-96 h-96 bg-teal-200/30 rounded-full blur-3xl pointer-events-none" />

      <form onSubmit={submit} className="w-full max-w-md rounded-3xl bg-white/70 backdrop-blur-xl p-8 shadow-2xl shadow-emerald-900/5 ring-1 ring-slate-900/5 relative z-10 transition-all duration-300 hover:shadow-emerald-900/10">
        <div className="flex items-center justify-between gap-3">
          <Link href="/" tabIndex={-1} className="inline-block" aria-label="سلتك - الرئيسية">
            <BrandLogo size="md" />
          </Link>
          <Link
            href="/"
            tabIndex={-1}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white/80 px-3 py-1.5 text-xs font-bold text-slate-600 hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-700 transition"
          >
            <Home size={14} />
            الرئيسية
          </Link>
        </div>
        
        <h1 className="mt-8 text-2xl font-black">مرحباً بعودتك</h1>
        <p className="mt-2 text-sm text-slate-500">سجّل دخولك لمتابعة إدارة متجرك.</p>

        {sessionExpiredNotice && (
          <div className="mt-4 flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs font-bold leading-5 text-amber-900">
            <AlertCircle size={16} className="mt-0.5 shrink-0 text-amber-600" />
            <span>
              انتهت صلاحية جلستك لأسباب أمنية. يرجى تسجيل الدخول مجدداً للمتابعة.
            </span>
          </div>
        )}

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

        <div className="mt-4 block text-sm font-bold relative">
          <div className="flex items-center justify-between">
            <label htmlFor="login-password">كلمة المرور</label>
            <Link
              href="/forgot-password"
              tabIndex={-1}
              className="text-xs font-normal text-emerald-600 hover:underline"
            >
              نسيت كلمة المرور؟
            </Link>
          </div>
          <input
            id="login-password"
            type="password"
            required
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-2 h-11 w-full rounded-xl border px-3 text-left outline-emerald-500"
            dir="ltr"
          />
        </div>

        <Button disabled={loading} className="mt-6 w-full" size="lg">
          {loading ? "جارٍ المعالجة…" : "تسجيل الدخول"}
        </Button>

        <p className="mt-5 text-center text-sm text-slate-500">
          ليس لديك حساب؟{" "}
          <Link
            href="/register"
            tabIndex={-1}
            className="font-bold text-emerald-600 hover:underline"
          >
            أنشئ حساباً جديداً
          </Link>
        </p>
      </form>
    </main>
  );
}
