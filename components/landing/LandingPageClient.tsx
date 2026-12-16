"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { BrandLogo } from "@/components/brand-logo";
import { PromoExplainerPlayer } from "@/components/landing/PromoExplainerPlayer";
import { useToast } from "@/components/ui/toast";
import { createClient } from "@/lib/supabase/client";
import { getStoreTheme } from "@/lib/store-theme";
import { triggerPushNotification } from "@/lib/push-client";
import { getErrorMessage } from "@/lib/utils";
import {
  ArrowLeft,
  BadgeCheck,
  BarChart3,
  Boxes,
  Check,
  CheckCircle2,
  ClipboardList,
  Coins,
  Crown,
  Mail,
  MapPin,
  Minus,
  Package,
  Send,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Star,
  Users,
} from "lucide-react";

export type FeaturedStore = {
  id: string;
  name: string;
  category: string;
  slug: string;
  city: string | null;
  description: string | null;
  logo_url: string | null;
  theme_color: string | null;
  cover_image_url: string | null;
  products_count: number;
};

export type LandingPlan = {
  id: string;
  code: string;
  name: string;
  priceSar: number;
  billingPeriod: string;
  maxProducts: number;
  allowsExtraSlots: boolean;
  extraSlotSize: number | null;
  extraSlotPriceSar: number | null;
  features: string[];
};

export type LandingInitialAuth = {
  isLoggedIn: boolean;
  role: "admin" | "store_owner" | null;
};

const CONTACT_SUBJECTS = [
  "استفسار عام",
  "دعم فني",
  "اقتراح أو ملاحظة",
  "طلب اشتراك أو شراكة",
];

function getBillingPeriodSuffix(period: string): string {
  if (period === "monthly") return "/ شهرياً";
  if (period === "yearly" || period === "annual") return "/ سنوياً";
  return "";
}

export function LandingPageClient({
  initialAuth,
  initialFeaturedStores,
  initialPlans,
}: {
  initialAuth: LandingInitialAuth;
  initialFeaturedStores: FeaturedStore[];
  initialPlans: LandingPlan[];
}) {
  const router = useRouter();
  const toast = useToast();

  // حالة الجلسة تأتي جاهزة من الخادم منذ أول إطار رسم — بدون أي وميض أو تبدّل أزرار
  const [auth, setAuth] = useState<LandingInitialAuth>(initialAuth);

  // حالة نموذج التواصل
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactSubject, setContactSubject] = useState(CONTACT_SUBJECTS[0]);
  const [contactMessage, setContactMessage] = useState("");
  const [contactLoading, setContactLoading] = useState(false);
  const [contactSuccess, setContactSuccess] = useState(false);

  // متابعة تغيّر الجلسة الحية فقط (مثل تسجيل الخروج في تبويب آخر) بتحديث ذرّي واحد
  useEffect(() => {
    let active = true;
    const supabase = createClient();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (!active) return;
      if (event === "SIGNED_OUT" || !session?.user) {
        setAuth({ isLoggedIn: false, role: null });
        return;
      }
      if (event === "SIGNED_IN") {
        const { data: profile } = await supabase
          .from("profiles")
          .select("role")
          .eq("id", session.user.id)
          .maybeSingle();
        if (!active) return;
        setAuth({
          isLoggedIn: true,
          role: profile?.role === "admin" ? "admin" : "store_owner",
        });
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  const isLoggedIn = auth.isLoggedIn;
  const dashboardHref = auth.role === "admin" ? "/admin" : "/dashboard";
  const dashboardLabel = auth.role === "admin" ? "لوحة الإدارة" : "لوحة التحكم";

  const enter = (mode: "login" | "signup" = "signup") => {
    if (isLoggedIn) {
      router.push(dashboardHref);
    } else {
      router.push(mode === "login" ? "/login" : "/register");
    }
  };

  async function handleContactSubmit(e: React.FormEvent) {
    e.preventDefault();
    setContactSuccess(false);

    if (contactName.trim().length < 2) {
      toast.warning("يرجى إدخال اسمك الكامل.");
      return;
    }

    if (!contactPhone.trim() && !contactEmail.trim()) {
      toast.warning(
        "يرجى إدخال رقم الهاتف أو البريد الإلكتروني لنتمكن من الرد عليك."
      );
      return;
    }

    if (contactMessage.trim().length < 5) {
      toast.warning("يرجى كتابة رسالتك أو ملاحظتك بشكل واضح.");
      return;
    }

    setContactLoading(true);
    try {
      const db = createClient();
      const { data: msgResult, error } = await db.rpc(
        "submit_contact_message",
        {
          p_name: contactName.trim(),
          p_email: contactEmail.trim() || null,
          p_phone: contactPhone.trim() || null,
          p_subject: contactSubject,
          p_message: contactMessage.trim(),
        }
      );

      if (error) throw error;

      if (
        msgResult &&
        typeof msgResult === "object" &&
        "id" in msgResult &&
        msgResult.id
      ) {
        triggerPushNotification({
          event: "new_contact_message",
          messageId: String(msgResult.id),
        });
      }

      setContactSuccess(true);
      toast.success("تم إرسال رسالتك بنجاح.");
      setContactName("");
      setContactPhone("");
      setContactEmail("");
      setContactSubject(CONTACT_SUBJECTS[0]);
      setContactMessage("");
    } catch (err: unknown) {
      toast.error(
        getErrorMessage(err, "تعذر إرسال رسالتك حالياً. يرجى المحاولة لاحقاً.")
      );
    } finally {
      setContactLoading(false);
    }
  }

  const features: Array<[LucideIcon, string, string]> = [
    [
      Package,
      "كتالوج منتجات احترافي",
      "أضف منتجاتك بصورها وأسعارها ووصفها في دقائق، وشارك رابط متجرك المباشر مع عملائك.",
    ],
    [
      Boxes,
      "إدارة ذكية للمخزون",
      "خصم تلقائي عند تجهيز الطلبات، إرجاع فوري عند الإلغاء، ووسم تلقائي للمنتجات المنتهية.",
    ],
    [
      ClipboardList,
      "تحكم كامل بالطلبات والمرتجعات",
      "تابع كل طلب على حدة، عدّل الأصناف والكميات بمرونة، وسجّل المرتجعات الجزئية أو الكلية بدقة.",
    ],
    [
      Users,
      "سجل منظم لعملائك",
      "تعرّف على عملائك تلقائياً مع كل طلب، وتابع عدد طلبات كل عميل وإجمالي مشترياته.",
    ],
    [
      BarChart3,
      "أرقام تساعدك على النمو",
      "شاهد صافي مبيعاتك والطلبات الجديدة وحالة المخزون بوضوح في لوحة تحكم واحدة.",
    ],
    [
      Coins,
      "مرونة تعدد العملات",
      "سعّر متجرك بعملة واحدة أو حدّد عملة مستقلة لكل منتج (ر.ي، ر.س، دولار) بكل سلاسة.",
    ],
  ];

  const featuredStores = initialFeaturedStores;
  const plans = initialPlans;

  return (
    <main
      className="min-h-screen overflow-hidden bg-[#fcfdfc] text-slate-900"
      dir="rtl"
    >
      <header className="mx-auto flex max-w-7xl items-center justify-between px-5 py-5 md:px-8">
        <Link href="/" aria-label="سلتك - الرئيسية">
          <BrandLogo size="md" />
        </Link>
        <nav className="hidden items-center gap-7 text-sm font-bold text-slate-500 md:flex">
          <a href="#features" className="hover:text-emerald-600">
            المميزات
          </a>
          <a href="#how" className="hover:text-emerald-600">
            كيف يعمل
          </a>
          <a href="#pricing" className="hover:text-emerald-600">
            الباقات
          </a>
          <Link
            href="/download"
            className="inline-flex items-center gap-1.5 text-emerald-700 hover:text-emerald-600"
          >
            <Smartphone size={15} />
            تحميل التطبيق
          </Link>
          <a href="#contact" className="hover:text-emerald-600">
            تواصل معنا
          </a>
        </nav>
        {isLoggedIn ? (
          <Button variant="outline" asChild>
            <Link href={dashboardHref}>{dashboardLabel}</Link>
          </Button>
        ) : (
          <Button variant="outline" onClick={() => enter("login")}>
            تسجيل الدخول
          </Button>
        )}
      </header>

      <section className="relative mx-auto max-w-7xl px-5 pb-22 pt-14 md:px-8 md:pb-32 md:pt-24">
        <div className="absolute right-[8%] top-5 z-0 h-72 w-72 rounded-full bg-emerald-100/70 blur-3xl" />
        <div className="absolute bottom-5 left-[8%] z-0 h-56 w-56 rounded-full bg-amber-100/50 blur-3xl" />

        <div className="relative grid items-center gap-14 lg:grid-cols-[1.05fr_.95fr]">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-100 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700">
              <Sparkles size={14} /> منصتك المتكاملة للتجارة الإلكترونية
            </div>
            <h1 className="mt-6 max-w-2xl text-4xl font-black leading-[1.23] tracking-tight md:text-6xl">
              أنشئ <span className="text-emerald-600">متجرك الإلكتروني</span>{" "}
              المتكامل في دقائق.
            </h1>
            <p className="mt-6 max-w-xl text-base leading-8 text-slate-500 md:text-lg">
              سلتك تمنحك واجهة متجر احترافية، إدارة ذكية للمنتجات والمخزون،
              ومتابعة دقيقة للطلبات والعملاء — كل ذلك بتجربة بسيطة وسريعة لك
              ولعملائك.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              {isLoggedIn ? (
                <Button size="lg" asChild>
                  <Link href={dashboardHref}>
                    {dashboardLabel} <ArrowLeft size={18} />
                  </Link>
                </Button>
              ) : (
                <>
                  <Button size="lg" onClick={() => enter("signup")}>
                    ابدأ متجرك مجاناً <ArrowLeft size={18} />
                  </Button>
                  <button
                    onClick={() => enter("login")}
                    className="rounded-xl px-5 text-sm font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                  >
                    تسجيل الدخول
                  </button>
                </>
              )}
              <Link
                href="/download"
                className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/80 px-4 py-2.5 text-sm font-extrabold text-emerald-800 transition hover:bg-emerald-100"
              >
                <Smartphone size={17} />
                تطبيق الأندرويد
              </Link>
            </div>
            <div className="mt-8 flex items-center gap-5 text-xs font-bold text-slate-500">
              <span className="flex items-center gap-1.5">
                <CheckCircle2 size={16} className="text-emerald-500" />
                بدون بطاقة ائتمانية
              </span>
              <span className="flex items-center gap-1.5">
                <CheckCircle2 size={16} className="text-emerald-500" />
                إعداد متجرك خلال دقائق
              </span>
            </div>
          </div>

          <div className="relative mx-auto w-full max-w-lg">
            <div className="absolute -right-8 top-16 rounded-2xl bg-white p-3 shadow-xl shadow-slate-200/80">
              <p className="text-[10px] text-slate-400">طلبات اليوم</p>
              <p className="mt-1 text-lg font-black">+ ١٢ طلب</p>
              <div className="mt-1 h-1.5 w-20 rounded bg-emerald-100">
                <div className="h-full w-3/4 rounded bg-emerald-500" />
              </div>
            </div>
            <div className="rounded-4xl border-[7px] border-slate-900 bg-white p-3 shadow-2xl shadow-slate-300">
              <div className="flex items-center justify-between border-b border-slate-100 px-2 pb-3">
                <span className="font-black">متجر وردة</span>
                <ShoppingBag className="text-emerald-600" size={19} />
              </div>
              <div className="mt-4 rounded-2xl bg-rose-50 p-5">
                <span className="text-4xl">🌷</span>
                <h3 className="mt-2 text-xl font-black">تشكيلة الموسم</h3>
                <p className="mt-1 text-xs text-slate-500">
                  منتجات مختارة بعناية وتوصيل سريع
                </p>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3">
                {[
                  ["عباية حرير", "٢٣٠ ر.س", "🧥"],
                  ["حقيبة أنيقة", "١٥٠ ر.س", "👜"],
                ].map((x) => (
                  <div
                    key={x[0]}
                    className="rounded-xl border border-slate-100 p-3"
                  >
                    <span className="text-2xl">{x[2]}</span>
                    <p className="mt-2 text-xs font-bold">{x[0]}</p>
                    <p className="mt-1 text-xs font-black text-emerald-600">
                      {x[1]}
                    </p>
                  </div>
                ))}
              </div>
              <div className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-bold text-white">
                <ShoppingBag size={17} /> إتمام الطلب الآن
              </div>
            </div>
            <div className="absolute -bottom-5 -left-7 flex items-center gap-2 rounded-2xl bg-white p-3 shadow-xl shadow-slate-200/80">
              <div className="grid h-9 w-9 place-items-center rounded-full bg-amber-100 text-amber-600">
                <Star size={17} fill="currentColor" />
              </div>
              <div>
                <p className="text-xs font-black">إدارة شاملة</p>
                <p className="text-[10px] text-slate-400">في مكان واحد</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="features" className="border-y border-slate-100 bg-white py-20">
        <div className="mx-auto max-w-7xl px-5 md:px-8">
          <div className="max-w-2xl">
            <span className="text-sm font-bold text-emerald-600">
              مصمم لنمو تجارتك
            </span>
            <h2 className="mt-3 text-3xl font-black md:text-4xl">
              أدوات متجر احترافية، ببساطة متناهية.
            </h2>
            <p className="mt-4 leading-7 text-slate-500">
              لا تحتاج إلى خبرة تقنية أو برمجة معقدة. سلتك ترتّب منتجاتك
              ومخزونك وطلباتك وعملاءك لتتفرغ لتنمية مبيعاتك.
            </p>
          </div>
          <div className="mt-11 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {features.map(([Icon, title, desc]) => (
              <Card
                key={title}
                className="group p-6 transition hover:-translate-y-1 hover:border-emerald-100 hover:shadow-lg hover:shadow-emerald-50"
              >
                <div className="grid h-11 w-11 place-items-center rounded-xl bg-emerald-50 text-emerald-600 transition group-hover:bg-emerald-600 group-hover:text-white">
                  <Icon size={21} />
                </div>
                <h3 className="mt-5 font-black">{title}</h3>
                <p className="mt-2 text-sm leading-6 text-slate-500">{desc}</p>
              </Card>
            ))}
          </div>
        </div>
      </section>

      <section id="how" className="mx-auto max-w-7xl px-5 py-20 md:px-8">
        <div className="rounded-3xl bg-slate-900 px-6 py-12 text-white md:px-12">
          <div className="grid gap-10 lg:grid-cols-[.8fr_1.2fr]">
            <div>
              <span className="text-sm font-bold text-emerald-400">
                ابدأ بثلاث خطوات
              </span>
              <h2 className="mt-3 text-3xl font-black leading-tight">
                متجرك جاهز للانطلاق خلال دقائق.
              </h2>
              <p className="mt-4 leading-7 text-slate-300">
                سجّل بيانات متجرك، أضف منتجاتك، وابدأ باستقبال الطلبات وإدارتها
                فوراً.
              </p>
              <Button className="mt-7" onClick={() => enter("signup")}>
                {isLoggedIn ? `الذهاب إلى ${dashboardLabel}` : "أنشئ متجرك الآن"}{" "}
                <ArrowLeft size={17} />
              </Button>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              {[
                ["١", "جهّز متجرك", "أدخل اسم المتجر ومجاله والعملة المناسبة"],
                ["٢", "أضف منتجاتك", "أدخل الصور والسعر والكمية المتوفرة"],
                ["٣", "شارك الرابط", "استقبل طلبات عملائك وأدرها من لوحة واحدة"],
              ].map((x) => (
                <div
                  key={x[0]}
                  className="rounded-2xl border border-white/10 bg-white/5 p-5"
                >
                  <span className="text-3xl font-black text-emerald-400">
                    {x[0]}
                  </span>
                  <h3 className="mt-8 font-black">{x[1]}</h3>
                  <p className="mt-2 text-xs leading-5 text-slate-300">
                    {x[2]}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* الفيديو التوضيحي التفاعلي لخطوات إنشاء المتجر */}
        <div className="mt-10">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
            <div>
              <span className="text-sm font-bold text-emerald-600">
                جولة مرئية سريعة
              </span>
              <h3 className="mt-1 text-2xl font-black text-slate-900 md:text-3xl">
                شاهد خطوات إنشاء متجرك في 32 ثانية
              </h3>
            </div>
            <p className="text-xs font-bold text-slate-500">
              من إنشاء الحساب وتخصيص الهوية حتى استلام أول طلب وفاتورته الرقمية
            </p>
          </div>
          <PromoExplainerPlayer
            defaultAspect="16:9"
            allowAspectToggle
            allowVideoSwitch
            autoPlayOnView
          />
        </div>
      </section>

      <section id="pricing" className="bg-slate-50 py-20">
        <div className="mx-auto max-w-6xl px-5 text-center md:px-8">
          <span className="text-sm font-bold text-emerald-600">
            باقات بسيطة وواضحة
          </span>
          <h2 className="mt-2 text-3xl font-black">
            ابدأ مجاناً، وتوسّع عندما يكبر متجرك
          </h2>
          <p className="mt-3 text-sm text-slate-500">
            كل متجر جديد يحصل تلقائياً على{" "}
            <b className="text-slate-700">30 يوماً تجربة مجانية للباقة الاحترافية</b>
            ، ويمكنك الترقية في أي وقت مباشرة من إعدادات متجرك.
          </p>

          {/* بطاقات الباقات (تتكيف تلقائياً لباقتين أو 3 باقات فأكثر) */}
          <div
            className={`mx-auto mt-10 grid gap-5 ${
              plans.length >= 4
                ? "max-w-7xl md:grid-cols-2 lg:grid-cols-4"
                : plans.length === 3
                ? "max-w-6xl md:grid-cols-2 lg:grid-cols-3"
                : "max-w-4xl md:grid-cols-2"
            }`}
          >
            {plans.map((plan) => {
              const isFree = plan.code === "free" || plan.priceSar <= 0;
              const isHighlighted = plan.code === "pro_annual";
              const isYearly =
                !isFree &&
                (plan.billingPeriod === "yearly" ||
                  plan.billingPeriod === "annual");
              const monthlyApprox = isYearly
                ? Math.max(1, Math.round(plan.priceSar / 12))
                : null;

              return (
                <div
                  key={plan.id}
                  className={`relative flex flex-col justify-between rounded-3xl bg-white p-6 text-right transition sm:p-7 ${
                    isHighlighted
                      ? "border-2 border-emerald-500 shadow-lg shadow-emerald-900/5 ring-1 ring-emerald-200"
                      : "border border-slate-200 shadow-xs hover:border-slate-300"
                  }`}
                >
                  <div>
                    {/* العنوان والشارة */}
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {isHighlighted && (
                          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-600">
                            <Crown size={15} />
                          </span>
                        )}
                        <h3 className="text-xl font-black text-slate-900">
                          {plan.name}
                        </h3>
                      </div>

                      {isFree ? (
                        <span className="rounded-full bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-sky-700 ring-1 ring-sky-200/70">
                          30 يوماً تجربة مجانية للباقة الاحترافية
                        </span>
                      ) : isHighlighted ? (
                        <span className="rounded-full bg-emerald-600 px-3 py-1 text-[11px] font-black text-white">
                          الأكثر طلباً
                        </span>
                      ) : plan.code === "basic_annual" ? (
                        <span className="rounded-full bg-sky-50 px-3 py-1 text-[11px] font-bold text-sky-700 ring-1 ring-sky-200/70">
                          اقتصادية
                        </span>
                      ) : (
                        <span className="rounded-full bg-slate-100 px-3 py-1 text-[11px] font-bold text-slate-700">
                          للنمو والتوسع
                        </span>
                      )}
                    </div>

                    {/* السعر */}
                    <div className="mt-5">
                      <div className="flex items-baseline gap-1.5">
                        <span className="text-4xl font-black tracking-tight text-emerald-600">
                          {isFree ? "مجاناً" : `${plan.priceSar} ر.س`}
                        </span>
                        {!isFree && (
                          <span className="text-xs font-bold text-slate-400">
                            {getBillingPeriodSuffix(plan.billingPeriod)}
                          </span>
                        )}
                      </div>
                      <p className="mt-1.5 min-h-[20px] text-xs font-bold text-slate-500">
                        {isFree
                          ? "تبدأ بشهر مجاني بكامل مزايا الاحترافية، ثم تستمر مجاناً"
                          : monthlyApprox
                          ? `ما يعادل ≈ ${monthlyApprox} ر.س شهرياً · الدفع بالريال السعودي`
                          : "الدفع بالريال السعودي"}
                      </p>
                    </div>

                    {/* شريط مؤشرات المقارنة السريعة داخل البطاقة */}
                    <div className="mt-5 grid grid-cols-2 gap-2.5 rounded-2xl border border-slate-100 bg-slate-50/80 p-3 text-xs">
                      <div>
                        <p className="text-[11px] text-slate-400">
                          المنتجات الأساسية
                        </p>
                        <p className="mt-0.5 font-black text-slate-900">
                          حتى {plan.maxProducts} منتجاً
                        </p>
                      </div>
                      <div className="border-r border-slate-200/70 pr-2.5">
                        <p className="text-[11px] text-slate-400">
                          حزم منتجات إضافية
                        </p>
                        <p
                          className={`mt-0.5 font-black ${
                            plan.allowsExtraSlots
                              ? "text-emerald-700"
                              : "text-slate-400"
                          }`}
                        >
                          {plan.allowsExtraSlots &&
                          plan.extraSlotSize &&
                          plan.extraSlotPriceSar
                            ? `+${plan.extraSlotSize} بـ ${plan.extraSlotPriceSar} ر.س`
                            : "غير متاحة"}
                        </p>
                      </div>
                    </div>

                    {/* قائمة الميزات من قاعدة البيانات */}
                    <ul className="mt-5 space-y-2.5 border-t border-slate-100 pt-5 text-sm text-slate-600">
                      {plan.features.map((feat, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <CheckCircle2
                            size={16}
                            className={`mt-0.5 shrink-0 ${
                              isHighlighted
                                ? "text-emerald-600"
                                : "text-emerald-500"
                            }`}
                          />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* زر الإجراء السفلي */}
                  <div className="mt-7 pt-2">
                    <Button
                      size="lg"
                      variant={isHighlighted ? "default" : "outline"}
                      className="w-full"
                      onClick={() => enter("signup")}
                    >
                      {isLoggedIn
                        ? `الذهاب إلى ${dashboardLabel}`
                        : isFree
                        ? "ابدأ متجرك مجاناً"
                        : "ابدأ التجربة ثم رقِّ لاحقاً"}
                      <ArrowLeft size={16} />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* جدول مقارنة سريعة جنباً إلى جنب (يدعم أي عدد من الباقات تلقائياً) */}
          {plans.length >= 2 && (
            <div className="mx-auto mt-10 max-w-5xl overflow-hidden rounded-3xl border border-slate-200/90 bg-white text-right shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-5 py-3.5">
                <h3 className="text-sm font-black text-slate-900">
                  مقارنة سريعة بين الباقات
                </h3>
                <span className="text-[11px] font-bold text-slate-400">
                  جميع الفروقات الأساسية في لمحة واحدة
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full min-w-[540px] text-sm">
                  <thead className="border-b border-slate-100 text-xs font-black text-slate-600">
                    <tr>
                      <th className="px-5 py-3.5 text-right">الميزة</th>
                      {plans.map((p) => (
                        <th
                          key={p.id}
                          className={`px-4 py-3.5 text-center ${
                            p.code === "pro_annual"
                              ? "bg-emerald-50/50 text-emerald-800"
                              : ""
                          }`}
                        >
                          <div>{p.name}</div>
                          <div className="mt-0.5 text-[11px] font-bold text-slate-400">
                            {p.priceSar <= 0
                              ? "مجاناً"
                              : `${p.priceSar} ر.س ${getBillingPeriodSuffix(
                                  p.billingPeriod
                                )}`}
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {(
                      [
                        {
                          label: "الحد الأساسي للمنتجات",
                          render: (p: LandingPlan) => (
                            <span className="font-black text-slate-900">
                              حتى {p.maxProducts} منتجاً
                            </span>
                          ),
                        },
                        {
                          label: "شعار المتجر وبيانات التواصل والسوشيال",
                          render: () => (
                            <Check
                              size={16}
                              className="mx-auto text-emerald-600"
                            />
                          ),
                        },
                        {
                          label: "إدارة الطلبات والمخزون والمرتجعات والعملاء",
                          render: () => (
                            <Check
                              size={16}
                              className="mx-auto text-emerald-600"
                            />
                          ),
                        },
                        {
                          label: "تخصيص ألوان المتجر الـ 6 وصورة الغلاف",
                          render: (p: LandingPlan) =>
                            p.code !== "free" && p.priceSar > 0 ? (
                              <Check
                                size={16}
                                className="mx-auto text-emerald-600"
                              />
                            ) : (
                              <Minus
                                size={15}
                                className="mx-auto text-slate-300"
                              />
                            ),
                        },
                        {
                          label: "خصومات المنتجات (السعر قبل التخفيض)",
                          render: (p: LandingPlan) =>
                            p.code !== "free" && p.priceSar > 0 ? (
                              <Check
                                size={16}
                                className="mx-auto text-emerald-600"
                              />
                            ) : (
                              <Minus
                                size={15}
                                className="mx-auto text-slate-300"
                              />
                            ),
                        },
                        {
                          label: "الشريط الإعلاني المجدول مع العدّاد التنازلي",
                          render: (p: LandingPlan) =>
                            p.code !== "free" &&
                            p.code !== "basic_annual" &&
                            p.priceSar > 0 ? (
                              <Check
                                size={16}
                                className="mx-auto text-emerald-600"
                              />
                            ) : (
                              <Minus
                                size={15}
                                className="mx-auto text-slate-300"
                              />
                            ),
                        },
                        {
                          label: "شراء حزم منتجات إضافية",
                          render: (p: LandingPlan) =>
                            p.allowsExtraSlots ? (
                              <span className="font-bold text-emerald-700">
                                {p.extraSlotSize && p.extraSlotPriceSar
                                  ? `+${p.extraSlotSize} (${p.extraSlotPriceSar} ر.س)`
                                  : "متاح"}
                              </span>
                            ) : (
                              <Minus
                                size={15}
                                className="mx-auto text-slate-300"
                              />
                            ),
                        },
                        {
                          label: "أهلية توثيق المتجر والظهور بالرئيسية",
                          render: (p: LandingPlan) =>
                            p.code !== "free" &&
                            p.code !== "basic_annual" &&
                            p.priceSar > 0 ? (
                              <Check
                                size={16}
                                className="mx-auto text-emerald-600"
                              />
                            ) : (
                              <Minus
                                size={15}
                                className="mx-auto text-slate-300"
                              />
                            ),
                        },
                      ] as Array<{
                        label: string;
                        render: (p: LandingPlan) => React.ReactNode;
                      }>
                    ).map((row) => (
                      <tr
                        key={row.label}
                        className="hover:bg-slate-50/70 transition-colors"
                      >
                        <td className="px-5 py-3 font-bold text-slate-700">
                          {row.label}
                        </td>
                        {plans.map((p) => (
                          <td
                            key={p.id}
                            className={`px-4 py-3 text-center ${
                              p.code === "pro_annual"
                                ? "bg-emerald-50/30"
                                : ""
                            }`}
                          >
                            {row.render(p)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </section>

      {featuredStores.length > 0 &&
        (() => {
          const shouldScroll = featuredStores.length > 4;
          const durationSec = Math.max(32, featuredStores.length * 7);

          const renderStoreCard = (
            st: FeaturedStore,
            key: string,
            isMarqueeCard: boolean
          ) => {
            const initial = st.name.trim().charAt(0) || "م";
            const stTheme = getStoreTheme(st.theme_color);
            return (
              <Link
                href={`/store/${st.slug}`}
                key={key}
                dir="rtl"
                className={`group/card flex flex-col overflow-hidden rounded-3xl border border-emerald-100/90 bg-white shadow-xs transition duration-300 hover:-translate-y-1 hover:shadow-lg ${stTheme.cardHoverBorder} ${
                  isMarqueeCard ? "w-72 shrink-0 sm:w-80" : "w-full"
                }`}
              >
                <div
                  className={`relative h-36 w-full overflow-hidden ${
                    st.cover_image_url ? "bg-slate-900" : stTheme.heroBg
                  }`}
                >
                  {st.cover_image_url ? (
                    <>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={st.cover_image_url}
                        alt={st.name}
                        className="h-full w-full object-cover transition duration-500 group-hover/card:scale-105"
                      />
                      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-slate-950/50 via-transparent to-transparent" />
                    </>
                  ) : (
                    <div className="grid h-full w-full place-items-center">
                      {st.logo_url ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={st.logo_url}
                          alt={st.name}
                          className="h-16 w-16 rounded-2xl object-cover bg-white/95 p-0.5 ring-2 ring-white/40 shadow-md"
                        />
                      ) : (
                        <span
                          className={`grid h-16 w-16 place-items-center rounded-2xl text-2xl font-black text-white ring-2 ring-white/25 shadow-md ${stTheme.avatarBg}`}
                        >
                          {initial}
                        </span>
                      )}
                    </div>
                  )}

                  {st.cover_image_url && st.logo_url && (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={st.logo_url}
                      alt={st.name}
                      className="absolute bottom-2.5 right-3 h-11 w-11 rounded-xl object-cover bg-white/95 p-0.5 ring-2 ring-white/80 shadow-md"
                    />
                  )}

                  <span className="absolute top-3 right-3 inline-flex items-center gap-1 rounded-full bg-sky-600/95 px-2.5 py-1 text-[10px] font-black text-white shadow-sm backdrop-blur-xs">
                    <BadgeCheck size={12} />
                    متجر موثّق
                  </span>

                  {st.products_count > 0 && (
                    <span className="absolute bottom-2.5 left-2.5 rounded-full bg-slate-900/70 px-2.5 py-0.5 text-[10px] font-bold text-white backdrop-blur-xs">
                      {st.products_count} منتج متوفر
                    </span>
                  )}
                </div>

                <div className="flex flex-1 flex-col justify-between p-4">
                  <div>
                    <h3 className="truncate text-base font-black text-slate-900 transition">
                      {st.name}
                    </h3>

                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] font-bold text-slate-500">
                      <span
                        className={`rounded-lg px-2 py-0.5 ${stTheme.avatarSoftBg}`}
                      >
                        {st.category}
                      </span>
                      {st.city && (
                        <span className="inline-flex items-center gap-1 text-slate-500">
                          <MapPin size={11} className="text-slate-400" />
                          {st.city}
                        </span>
                      )}
                    </div>

                    {st.description && (
                      <p className="mt-2 line-clamp-2 text-xs leading-5 text-slate-500">
                        {st.description}
                      </p>
                    )}
                  </div>

                  <span
                    className={`mt-3 inline-flex items-center gap-1 text-xs font-black ${stTheme.categoryText}`}
                  >
                    زيارة المتجر
                    <ArrowLeft size={13} />
                  </span>
                </div>
              </Link>
            );
          };

          return (
            <section className="overflow-hidden bg-emerald-50/80 py-16">
              <div className="mx-auto max-w-7xl px-5 md:px-8">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <h2 className="inline-flex items-center gap-2 text-2xl font-black text-slate-900 sm:text-3xl">
                      <BadgeCheck size={26} className="text-sky-600" />
                      المتاجر الموثّقة
                    </h2>
                    <p className="mt-2 text-sm text-slate-500">
                      تسوّق من متاجر مختارة ومعتمدة على سلتك بكل ثقة.
                    </p>
                  </div>
                  {shouldScroll && (
                    <p className="text-xs font-bold text-slate-500">
                      مرّر المؤشر على أي متجر لإيقاف الحركة
                    </p>
                  )}
                </div>
              </div>

              {shouldScroll ? (
                <div
                  dir="ltr"
                  className="featured-marquee-wrapper relative mt-8 overflow-hidden py-2"
                >
                  {/* تلاشي ناعم على الأطراف */}
                  <div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-10 bg-gradient-to-r from-emerald-50 to-transparent sm:w-20" />
                  <div className="pointer-events-none absolute inset-y-0 right-0 z-10 w-10 bg-gradient-to-l from-emerald-50 to-transparent sm:w-20" />

                  <div
                    className="flex w-max animate-featured-marquee"
                    style={{ animationDuration: `${durationSec}s` }}
                  >
                    <div className="flex shrink-0 items-stretch gap-5 pr-5">
                      {featuredStores.map((st) =>
                        renderStoreCard(st, `a-${st.id}`, true)
                      )}
                    </div>
                    <div
                      className="flex shrink-0 items-stretch gap-5 pr-5"
                      aria-hidden="true"
                    >
                      {featuredStores.map((st) =>
                        renderStoreCard(st, `b-${st.id}`, true)
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="mx-auto mt-8 grid max-w-7xl gap-5 px-5 sm:grid-cols-2 md:px-8 lg:grid-cols-4">
                  {featuredStores.map((st) =>
                    renderStoreCard(st, `static-${st.id}`, false)
                  )}
                </div>
              )}
            </section>
          );
        })()}

      {/* قسم تواصل معنا */}
      <section id="contact" className="border-t border-slate-100 bg-white py-20">
        <div className="mx-auto max-w-5xl px-5 md:px-8">
          <div className="grid gap-10 lg:grid-cols-[0.9fr_1.1fr] lg:items-start">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">
                <Mail size={14} /> تواصل معنا
              </span>
              <h2 className="mt-4 text-3xl font-black text-slate-900">
                عندك سؤال، ملاحظة، أو اقتراح؟
              </h2>
              <p className="mt-3 text-sm leading-7 text-slate-500">
                يسعدنا سماع رأيك ومساعدتك في أي وقت. اكتب بياناتك وملاحظتك
                وسيتواصل معك فريق سلتك في أقرب فرصة.
              </p>

              <div className="mt-7 space-y-3 text-sm text-slate-600">
                <div className="flex items-center gap-2.5">
                  <CheckCircle2
                    size={17}
                    className="shrink-0 text-emerald-600"
                  />
                  <span>دعم فني سريع لأصحاب المتاجر</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <CheckCircle2
                    size={17}
                    className="shrink-0 text-emerald-600"
                  />
                  <span>نرحب بمقترحات التطوير والملاحظات</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <CheckCircle2
                    size={17}
                    className="shrink-0 text-emerald-600"
                  />
                  <span>إجابة شاملة لاستفسارات الباقات والاشتراكات</span>
                </div>
              </div>
            </div>

            <Card className="p-6 md:p-7">
              {contactSuccess ? (
                <div className="py-8 text-center">
                  <CheckCircle2
                    size={44}
                    className="mx-auto text-emerald-600"
                  />
                  <h3 className="mt-4 text-xl font-black text-slate-900">
                    تم استلام رسالتك بنجاح
                  </h3>
                  <p className="mt-2 text-sm text-slate-500">
                    شكراً لتواصلك مع سلتك. سنراجع رسالتك ونرد عليك قريباً.
                  </p>
                  <Button
                    variant="outline"
                    className="mt-6"
                    onClick={() => setContactSuccess(false)}
                  >
                    إرسال رسالة أخرى
                  </Button>
                </div>
              ) : (
                <form onSubmit={handleContactSubmit} className="space-y-4">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="block text-xs font-bold text-slate-700">
                      الاسم الكامل
                      <input
                        type="text"
                        required
                        value={contactName}
                        onChange={(e) => setContactName(e.target.value)}
                        placeholder="أدخل اسمك"
                        className="mt-1.5 h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-none focus:bg-white focus:ring-2 focus:ring-emerald-500"
                      />
                    </label>

                    <label className="block text-xs font-bold text-slate-700">
                      رقم الهاتف
                      <input
                        type="tel"
                        dir="ltr"
                        value={contactPhone}
                        onChange={(e) => setContactPhone(e.target.value)}
                        placeholder="777000000"
                        className="mt-1.5 h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-left text-sm outline-none focus:bg-white focus:ring-2 focus:ring-emerald-500"
                      />
                    </label>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="block text-xs font-bold text-slate-700">
                      البريد الإلكتروني (اختياري)
                      <input
                        type="email"
                        dir="ltr"
                        value={contactEmail}
                        onChange={(e) => setContactEmail(e.target.value)}
                        placeholder="name@example.com"
                        className="mt-1.5 h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-left text-sm outline-none focus:bg-white focus:ring-2 focus:ring-emerald-500"
                      />
                    </label>

                    <label className="block text-xs font-bold text-slate-700">
                      نوع الرسالة
                      <select
                        value={contactSubject}
                        onChange={(e) => setContactSubject(e.target.value)}
                        className="mt-1.5 h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-none focus:bg-white focus:ring-2 focus:ring-emerald-500"
                      >
                        {CONTACT_SUBJECTS.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <label className="block text-xs font-bold text-slate-700">
                    الرسالة أو الملاحظة
                    <textarea
                      required
                      rows={4}
                      value={contactMessage}
                      onChange={(e) => setContactMessage(e.target.value)}
                      placeholder="اكتب استفسارك أو ملاحظتك هنا..."
                      className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm outline-none focus:bg-white focus:ring-2 focus:ring-emerald-500"
                    />
                  </label>

                  <Button
                    type="submit"
                    size="lg"
                    disabled={contactLoading}
                    className="w-full"
                  >
                    <Send size={16} />
                    {contactLoading ? "جارٍ الإرسال..." : "إرسال الرسالة"}
                  </Button>
                </form>
              )}
            </Card>
          </div>
        </div>
      </section>

      <footer id="about" className="border-t border-slate-100 bg-slate-50 py-8">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3 px-5 text-xs text-slate-400 md:flex-row md:px-8">
          <BrandLogo size="sm" />
          <p>سلتك (Sallatak) — منصتك المتكاملة لبناء وإدارة متجرك الإلكتروني.</p>
          <p>© ٢٠٢٦ سلتك</p>
        </div>
      </footer>
    </main>
  );
}
