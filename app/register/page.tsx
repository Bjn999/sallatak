"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Home, LogIn, MailCheck } from "lucide-react";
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
  const [verificationSentEmail, setVerificationSentEmail] = useState<
    string | null
  >(null);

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
    const cleanEmail = email.trim().toLowerCase();
    const cleanName = name.trim();

    if (cleanName.length < 2) {
      toast.warning("يرجى إدخال الاسم بشكل صحيح.");
      return;
    }

    setLoading(true);

    try {
      const supabase = createClient();
      const { data, error } = await supabase.auth.signUp({
        email: cleanEmail,
        password,
        options: {
          data: { full_name: cleanName },
          emailRedirectTo: `${window.location.origin}/auth/callback?next=/auth/verified`,
        },
      });

      if (error) {
        const lowerMsg = (error.message || "").toLowerCase();
        if (
          lowerMsg.includes("already registered") ||
          lowerMsg.includes("already exists") ||
          error.code === "user_already_exists"
        ) {
          toast.error(
            "هذا البريد الإلكتروني مسجّل بالفعل. يرجى تسجيل الدخول أو استخدام بريد آخر."
          );
          return;
        }
        throw error;
      }

      // في Supabase عند تفعيل تأكيد البريد: البريد الموجود مسبقاً يعيد identities فارغة
      if (
        data.user &&
        (!Array.isArray(data.user.identities) ||
          data.user.identities.length === 0)
      ) {
        toast.error(
          "هذا البريد الإلكتروني مسجّل بالفعل. يرجى تسجيل الدخول أو استخدام بريد آخر."
        );
        return;
      }

      // إذا كانت الجلسة فُعّلت مباشرة (في حال تعطيل تأكيد البريد)، توجّه فوراً لإنشاء المتجر
      if (data.session) {
        router.replace("/onboarding");
        return;
      }

      setVerificationSentEmail(cleanEmail);
      toast.success("تم إنشاء الحساب وإرسال رابط التفعيل إلى بريدك الإلكتروني.");
    } catch (e: unknown) {
      toast.error(getErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main
      className="grid min-h-screen place-items-center bg-gradient-to-br from-emerald-50 via-white to-slate-50 p-5 relative overflow-hidden"
      dir="rtl"
    >
      <div className="absolute top-[-10%] right-[-5%] w-96 h-96 bg-emerald-200/40 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-[-10%] left-[-5%] w-96 h-96 bg-teal-200/30 rounded-full blur-3xl pointer-events-none" />

      {verificationSentEmail ? (
        <div className="relative z-10 w-full max-w-md rounded-3xl bg-white/85 backdrop-blur-xl p-8 text-center shadow-2xl shadow-emerald-900/5 ring-1 ring-slate-900/5">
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

          <div className="mx-auto mt-7 grid h-16 w-16 place-items-center rounded-2xl bg-emerald-50 text-emerald-600 ring-1 ring-emerald-100">
            <MailCheck size={32} />
          </div>

          <h1 className="mt-5 text-2xl font-black text-slate-900">
            تحقق من بريدك الإلكتروني
          </h1>
          <p className="mt-2.5 text-sm leading-6 text-slate-500">
            أرسلنا رابط تفعيل الحساب إلى:
          </p>
          <p
            className="mt-1.5 inline-block rounded-xl bg-slate-100 px-3.5 py-1.5 text-sm font-black text-slate-800"
            dir="ltr"
          >
            {verificationSentEmail}
          </p>
          <p className="mt-3 text-xs leading-6 text-slate-500">
            افتح الرسالة واضغط على رابط التفعيل لتوثيق حسابك، وبعدها سجّل دخولك لإنشاء متجرك على سلتك.
          </p>

          <div className="mt-6 flex flex-col gap-2.5">
            <Button asChild size="lg" className="w-full">
              <Link href="/login">
                <LogIn size={16} />
                الذهاب إلى تسجيل الدخول
              </Link>
            </Button>
            <button
              type="button"
              onClick={() => setVerificationSentEmail(null)}
              className="rounded-xl py-2 text-xs font-bold text-slate-500 hover:text-emerald-700 transition cursor-pointer"
            >
              التسجيل ببريد إلكتروني آخر
            </button>
          </div>
        </div>
      ) : (
        <form
          onSubmit={submit}
          className="relative z-10 w-full max-w-md rounded-3xl bg-white/80 backdrop-blur-xl p-7 shadow-2xl shadow-emerald-900/5 ring-1 ring-slate-900/5"
        >
          <div className="flex items-center justify-between gap-3">
            <Link href="/" tabIndex={-1} className="inline-block" aria-label="سلتك - الرئيسية">
              <BrandLogo size="md" />
            </Link>
            <Link
              href="/"
              tabIndex={-1}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-600 hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-700 transition"
            >
              <Home size={14} />
              الرئيسية
            </Link>
          </div>

          <h1 className="mt-8 text-2xl font-black">ابدأ متجرك اليوم</h1>
          <p className="mt-2 text-sm text-slate-500">
            أنشئ حساب صاحب متجر ثم وثّق بريدك للبدء في تجهيز متجرك.
          </p>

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
            <Link
              href="/login"
              tabIndex={-1}
              className="font-bold text-emerald-600 hover:underline"
            >
              سجّل الدخول
            </Link>
          </p>
        </form>
      )}
    </main>
  );
}
