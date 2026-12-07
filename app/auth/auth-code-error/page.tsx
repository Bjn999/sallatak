import Link from "next/link";
import { AlertTriangle, Home } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";

export default function AuthCodeErrorPage() {
  return (
    <main
      className="grid min-h-screen place-items-center bg-slate-50 p-5"
      dir="rtl"
    >
      <div className="w-full max-w-md rounded-3xl border border-slate-100 bg-white p-8 text-center shadow-sm">
        <div className="mb-5 flex justify-center">
          <Link href="/" aria-label="سلتك - الرئيسية">
            <BrandLogo size="sm" />
          </Link>
        </div>
        <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-rose-50 text-rose-600">
          <AlertTriangle size={28} />
        </div>
        <h1 className="mt-5 text-2xl font-black text-slate-900">
          رابط التحقق غير صالح أو منتهي
        </h1>
        <p className="mt-2 text-sm leading-6 text-slate-500">
          تعذر إتمام عملية التحقق. قد يكون الرابط قد استُخدم مسبقاً أو انتهت صلاحيته. يرجى المحاولة مرة أخرى.
        </p>
        <div className="mt-6 flex flex-col gap-3">
          <Button asChild size="lg">
            <Link href="/login">العودة لتسجيل الدخول</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/" className="flex items-center justify-center gap-2">
              <Home size={16} /> الصفحة الرئيسية
            </Link>
          </Button>
        </div>
      </div>
    </main>
  );
}
