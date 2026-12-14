import type { Metadata } from "next";
import Link from "next/link";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import {
  ArrowRight,
  CheckCircle2,
  Download,
  ShieldCheck,
  Smartphone,
  Store,
  Zap,
} from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import {
  DEFAULT_MOBILE_APP_RELEASE,
  parseMobileAppReleaseConfig,
  type MobileAppReleaseConfig,
} from "@/lib/mobile-app";

export const metadata: Metadata = {
  title: "تحميل تطبيق سلتك للأندرويد | سلتك (Sallatak)",
  description:
    "حمّل تطبيق سلتك الرسمي لهواتف أندرويد مجاناً — أنشئ وأدر متجرك الإلكتروني بالكامل من جوالك بسهولة وسرعة.",
};

export const revalidate = 300;

async function getMobileRelease(): Promise<MobileAppReleaseConfig> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !key) return DEFAULT_MOBILE_APP_RELEASE;

  try {
    const db = createSupabaseClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data } = await db
      .from("platform_settings")
      .select("value")
      .eq("key", "mobile_app_release")
      .maybeSingle();

    return parseMobileAppReleaseConfig(data?.value);
  } catch {
    return DEFAULT_MOBILE_APP_RELEASE;
  }
}

export default async function DownloadAppPage() {
  const release = await getMobileRelease();

  return (
    <main
      className="min-h-screen bg-gradient-to-b from-emerald-50/60 via-white to-slate-50 text-slate-900"
      dir="rtl"
    >
      {/* الشريط العلوي */}
      <header className="mx-auto flex max-w-4xl items-center justify-between px-5 py-5 md:px-8">
        <Link href="/" aria-label="سلتك - الرئيسية">
          <BrandLogo size="md" />
        </Link>
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-600 transition hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-700"
        >
          <ArrowRight size={15} />
          الرئيسية
        </Link>
      </header>

      <section className="mx-auto max-w-4xl px-5 pb-20 pt-4 md:px-8 md:pt-8">
        {/* بطاقة التحميل الرئيسية */}
        <div className="relative overflow-hidden rounded-3xl border border-emerald-100 bg-white p-7 text-center shadow-xl shadow-emerald-950/5 md:p-12">
          <div className="pointer-events-none absolute -left-24 -top-24 h-60 w-60 rounded-full bg-emerald-100/60 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-24 -right-24 h-60 w-60 rounded-full bg-teal-100/50 blur-3xl" />

          <div className="relative mx-auto flex max-w-xl flex-col items-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/brand-logos/icon-png/sallatak-icon-192x192.png"
              alt="تطبيق سلتك"
              className="h-20 w-20 rounded-2xl bg-emerald-50 p-1.5 shadow-md ring-1 ring-emerald-100"
            />

            <h1 className="mt-5 text-3xl font-black leading-tight text-slate-900 md:text-4xl">
              حمّل تطبيق <span className="text-emerald-600">سلتك</span> للأندرويد
            </h1>

            <p className="mt-3 text-sm leading-7 text-slate-600 md:text-base">
              {release.release_notes}
            </p>

            {/* زر تحميل واحد شامل لكل الأجهزة */}
            <a
              href={release.universal_url}
              download={`sallatak-v${release.version}.apk`}
              className="mt-7 inline-flex w-full max-w-xs items-center justify-center gap-2.5 rounded-2xl bg-emerald-600 px-7 py-4 text-base font-black text-white shadow-lg shadow-emerald-600/20 transition hover:bg-emerald-700"
            >
              <Download size={20} />
              تحميل التطبيق الآن
            </a>

            <div className="mt-5 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs font-bold text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck size={15} className="text-emerald-600" />
                آمن ومجاني
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 size={15} className="text-emerald-600" />
                متوافق مع جميع هواتف أندرويد
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Smartphone size={15} className="text-emerald-600" />
                الإصدار v{release.version}
              </span>
            </div>
          </div>
        </div>

        {/* خطوات التثبيت المبسطة */}
        <div className="mt-6 rounded-3xl border border-slate-200/80 bg-white p-6 md:p-7">
          <h2 className="text-base font-black text-slate-900">
            خطوات التثبيت السريعة
          </h2>

          <ol className="mt-4 grid gap-3 md:grid-cols-3">
            {[
              { num: "1", text: "اضغط «تحميل التطبيق الآن» وافتح الملف بعد اكتمال التنزيل." },
              { num: "2", text: "فعّل خيار «السماح بالتثبيت من هذا المصدر» عند الطلب." },
              { num: "3", text: "اضغط «تثبيت» وافتح تطبيق سلتك للبدء فوراً." },
            ].map((step) => (
              <li
                key={step.num}
                className="flex items-start gap-3 rounded-2xl bg-slate-50/90 p-3.5"
              >
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-emerald-600 text-xs font-black text-white">
                  {step.num}
                </span>
                <p className="text-xs font-bold leading-6 text-slate-700">
                  {step.text}
                </p>
              </li>
            ))}
          </ol>
        </div>

        {/* مميزات سريعة */}
        <div className="mt-6 grid gap-3.5 md:grid-cols-3">
          {[
            {
              icon: Store,
              title: "متجرك من جوالك",
              desc: "إضافة المنتجات والصور والأسعار والمخزون في ثوانٍ.",
            },
            {
              icon: Zap,
              title: "طلبات فورية",
              desc: "متابعة وتجهيز الطلبات والتواصل المباشر عبر واتساب.",
            },
            {
              icon: Smartphone,
              title: "تقارير وعملاء منظمون",
              desc: "متابعة صافي المبيعات وسجل العملاء والباقات بسهولة.",
            },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="flex items-start gap-3 rounded-2xl border border-slate-200/80 bg-white p-4"
              >
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-600">
                  <Icon size={18} />
                </span>
                <div>
                  <h3 className="text-sm font-black text-slate-900">
                    {item.title}
                  </h3>
                  <p className="mt-1 text-xs leading-5 text-slate-500">
                    {item.desc}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </main>
  );
}
