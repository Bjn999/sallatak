"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Clock, MailCheck } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { createClient } from "@/lib/supabase/client";
import { getErrorMessage } from "@/lib/utils";

const RESEND_COOLDOWN_SECONDS = 60;

function formatCooldown(seconds: number): string {
  const mins = String(Math.floor(seconds / 60)).padStart(2, "0");
  const secs = String(seconds % 60).padStart(2, "0");
  return `${mins}:${secs}`;
}

export default function ForgotPassword() {
  const toast = useToast();
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [sentEmail, setSentEmail] = useState<string | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSeconds]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (loading || cooldownSeconds > 0) return;

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes("@")) {
      toast.warning("يرجى إدخال بريد إلكتروني صحيح.");
      return;
    }

    setLoading(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
        redirectTo: `${window.location.origin}/auth/callback?next=/reset-password`,
      });

      if (error) throw error;

      setSentEmail(cleanEmail);
      setCooldownSeconds(RESEND_COOLDOWN_SECONDS);
      toast.success("تم إرسال رابط استعادة كلمة المرور إلى بريدك الإلكتروني.", {
        durationMs: 6000,
      });
    } catch (e: unknown) {
      toast.error(getErrorMessage(e, "حدث خطأ ما."));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main
      className="grid min-h-screen place-items-center bg-gradient-to-br from-emerald-50 via-white to-slate-50 p-5 relative overflow-hidden"
      dir="rtl"
    >
      {/* Decorative background elements */}
      <div className="absolute top-[-10%] right-[-5%] w-96 h-96 bg-emerald-200/40 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-[-10%] left-[-5%] w-96 h-96 bg-teal-200/30 rounded-full blur-3xl pointer-events-none" />

      <form
        onSubmit={submit}
        className="w-full max-w-md rounded-3xl bg-white/75 backdrop-blur-xl p-8 shadow-2xl shadow-emerald-900/5 ring-1 ring-slate-900/5 relative z-10 transition-all duration-300 hover:shadow-emerald-900/10"
      >
        <Link href="/" className="inline-block" aria-label="سلتك - الرئيسية">
          <BrandLogo size="md" />
        </Link>

        <h1 className="mt-8 text-2xl font-black">نسيت كلمة المرور؟</h1>
        <p className="mt-2 text-sm text-slate-500">
          أدخل بريدك الإلكتروني وسنرسل لك رابطاً لإعادة تعيين كلمة المرور.
        </p>

        {sentEmail && (
          <div className="mt-5 flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/80 p-4 text-right">
            <MailCheck size={20} className="mt-0.5 shrink-0 text-emerald-600" />
            <div className="text-xs leading-6 text-slate-700">
              <p className="font-black text-emerald-900">
                تم إرسال رابط الاستعادة بنجاح
              </p>
              <p className="mt-0.5">
                تحقق من صندوق الوارد (أو الرسائل غير المرغوب فيها) في{" "}
                <span className="font-bold text-slate-900" dir="ltr">
                  {sentEmail}
                </span>
                .
              </p>
            </div>
          </div>
        )}

        <label className="mt-6 block text-sm font-bold">
          البريد الإلكتروني
          <input
            type="email"
            required
            disabled={loading}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-left outline-emerald-500 disabled:opacity-60"
            dir="ltr"
          />
        </label>

        <Button
          disabled={loading || cooldownSeconds > 0}
          className="mt-6 w-full"
          size="lg"
        >
          {loading ? (
            "جارٍ الإرسال…"
          ) : cooldownSeconds > 0 ? (
            <span className="inline-flex items-center gap-2">
              <Clock size={16} />
              <span>إعادة الإرسال خلال {formatCooldown(cooldownSeconds)}</span>
            </span>
          ) : sentEmail ? (
            "إعادة إرسال الرابط"
          ) : (
            "إرسال رابط الاستعادة"
          )}
        </Button>

        <div className="mt-6 text-center">
          <Link
            href="/login"
            className="inline-flex items-center gap-2 text-sm font-bold text-slate-500 hover:text-emerald-600"
          >
            <ArrowRight size={16} />
            العودة لتسجيل الدخول
          </Link>
        </div>
      </form>
    </main>
  );
}
