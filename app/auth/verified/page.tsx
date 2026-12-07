import Link from "next/link";
import { CheckCircle2, Home, LogIn } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";

export default function EmailVerifiedPage() {
  return (
    <main
      className="grid min-h-screen place-items-center bg-gradient-to-br from-emerald-50 via-white to-slate-50 p-5 relative overflow-hidden"
      dir="rtl"
    >
      <div className="absolute top-[-10%] right-[-5%] w-96 h-96 bg-emerald-200/40 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-[-10%] left-[-5%] w-96 h-96 bg-teal-200/30 rounded-full blur-3xl pointer-events-none" />

      <div className="relative z-10 w-full max-w-md rounded-3xl bg-white/85 backdrop-blur-xl p-8 text-center shadow-2xl shadow-emerald-900/5 ring-1 ring-slate-900/5">
        <div className="flex justify-center">
          <Link href="/" aria-label="سلتك - الرئيسية">
            <BrandLogo size="md" />
          </Link>
        </div>

        <div className="mx-auto mt-7 grid h-16 w-16 place-items-center rounded-2xl bg-emerald-50 text-emerald-600 ring-1 ring-emerald-100">
          <CheckCircle2 size={34} />
        </div>

        <h1 className="mt-5 text-2xl font-black text-slate-900">
          تم توثيق حسابك بنجاح!
        </h1>
        <p className="mt-2.5 text-sm leading-6 text-slate-500">
          أصبح بريدك الإلكتروني مؤكّداً وحسابك في <b>سلتك</b> جاهزاً الآن. سجّل دخولك للبدء في إنشاء متجرك الإلكتروني.
        </p>

        <div className="mt-7 flex flex-col gap-3">
          <Button asChild size="lg" className="w-full">
            <Link href="/login">
              <LogIn size={17} />
              تسجيل الدخول الآن
            </Link>
          </Button>
          <Button asChild variant="outline" className="w-full">
            <Link href="/">
              <Home size={16} />
              العودة للصفحة الرئيسية
            </Link>
          </Button>
        </div>
      </div>
    </main>
  );
}
