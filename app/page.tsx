"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { User } from "@supabase/supabase-js";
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
  CheckCircle2,
  ClipboardList,
  Coins,
  Mail,
  MapPin,
  Package,
  Send,
  ShoppingBag,
  Sparkles,
  Star,
  Users,
} from "lucide-react";

type FeaturedStore = {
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

const CONTACT_SUBJECTS = [
  "استفسار عام",
  "دعم فني",
  "اقتراح أو ملاحظة",
  "طلب اشتراك أو شراكة",
];

export default function Home() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [userRole, setUserRole] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const supabase = createClient();
    supabase.auth.getUser().then(async ({ data: { user } }) => {
      if (!active) return;
      setUser(user);
      if (user) {
        const { data: profile } = await supabase
          .from("profiles")
          .select("role")
          .eq("id", user.id)
          .maybeSingle();
        if (active) {
          setUserRole(profile?.role ?? "merchant");
        }
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const dashboardHref = userRole === "admin" ? "/admin" : "/dashboard";
  const dashboardLabel = userRole === "admin" ? "لوحة الإدارة" : "لوحة التحكم";

  const handleLandingAction = (mode: "login" | "signup" = "signup") => {
    if (user) {
      router.push(dashboardHref);
    } else {
      router.push(mode === "login" ? "/login" : "/register");
    }
  };

  return (
    <Landing
      enter={handleLandingAction}
      isLoggedIn={!!user}
      dashboardHref={dashboardHref}
      dashboardLabel={dashboardLabel}
    />
  );
}

function Landing({
  enter,
  isLoggedIn,
  dashboardHref,
  dashboardLabel,
}: {
  enter: (mode?: "login" | "signup") => void;
  isLoggedIn: boolean;
  dashboardHref: string;
  dashboardLabel: string;
}) {
  const toast = useToast();
  const [featuredStores, setFeaturedStores] = useState<FeaturedStore[]>([]);
  const [planLimits, setPlanLimits] = useState({
    freeMax: 10,
    proName: "الباقة الاحترافية (سنوية)",
    proPriceSar: 100,
    proMax: 50,
    extraSlotSize: 10,
    extraSlotPriceSar: 5,
  });

  // حالة نموذج التواصل
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactSubject, setContactSubject] = useState(CONTACT_SUBJECTS[0]);
  const [contactMessage, setContactMessage] = useState("");
  const [contactLoading, setContactLoading] = useState(false);
  const [contactSuccess, setContactSuccess] = useState(false);

  useEffect(() => {
    async function loadLandingData() {
      const db = createClient();
      const [{ data }, { data: plansData }] = await Promise.all([
        db.rpc("get_public_featured_stores"),
        db
          .from("plans")
          .select(
            "code, name, max_products, price_sar, extra_slot_size, extra_slot_price_sar"
          )
          .in("code", ["free", "pro_annual"]),
      ]);

      if (Array.isArray(data) && data.length > 0) {
        setFeaturedStores(
          (data as Array<Partial<FeaturedStore>>).map((s) => ({
            id: s.id || s.slug || "",
            name: s.name || "",
            category: s.category || "",
            slug: s.slug || "",
            city: s.city ?? null,
            description: s.description ?? null,
            logo_url: s.logo_url ?? null,
            theme_color: s.theme_color ?? null,
            cover_image_url: s.cover_image_url ?? null,
            products_count: Number(s.products_count ?? 0),
          }))
        );
      } else {
        setFeaturedStores([]);
      }

      if (Array.isArray(plansData)) {
        type PublicPlanRow = {
          code: string;
          name?: string | null;
          max_products?: number | null;
          price_sar?: number | null;
          extra_slot_size?: number | null;
          extra_slot_price_sar?: number | null;
        };
        const rows = plansData as PublicPlanRow[];
        const freeRow = rows.find((p) => p.code === "free");
        const proRow = rows.find((p) => p.code === "pro_annual");
        setPlanLimits((prev) => ({
          freeMax:
            freeRow && Number(freeRow.max_products) > 0
              ? Number(freeRow.max_products)
              : prev.freeMax,
          proName: proRow?.name?.trim()
            ? proRow.name.replace("المدفوعة", "الاحترافية")
            : prev.proName,
          proPriceSar:
            proRow && Number(proRow.price_sar) > 0
              ? Number(proRow.price_sar)
              : prev.proPriceSar,
          proMax:
            proRow && Number(proRow.max_products) > 0
              ? Number(proRow.max_products)
              : prev.proMax,
          extraSlotSize:
            proRow && Number(proRow.extra_slot_size) > 0
              ? Number(proRow.extra_slot_size)
              : prev.extraSlotSize,
          extraSlotPriceSar:
            proRow && Number(proRow.extra_slot_price_sar) > 0
              ? Number(proRow.extra_slot_price_sar)
              : prev.extraSlotPriceSar,
        }));
      }
    }
    loadLandingData();
  }, []);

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
      const { data: msgResult, error } = await db.rpc("submit_contact_message", {
        p_name: contactName.trim(),
        p_email: contactEmail.trim() || null,
        p_phone: contactPhone.trim() || null,
        p_subject: contactSubject,
        p_message: contactMessage.trim(),
      });

      if (error) throw error;

      if (msgResult && typeof msgResult === "object" && "id" in msgResult && msgResult.id) {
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
                أنشئ متجرك الآن <ArrowLeft size={17} />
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
          <PromoExplainerPlayer defaultAspect="16:9" allowAspectToggle autoPlayOnView />
        </div>
      </section>

      <section id="pricing" className="bg-slate-50 py-20">
        <div className="mx-auto max-w-5xl px-5 text-center md:px-8">
          <span className="text-sm font-bold text-emerald-600">
            باقات بسيطة وواضحة
          </span>
          <h2 className="mt-2 text-3xl font-black">
            ابدأ مجاناً، واشترك سنوياً بسعر رمزي
          </h2>
          <p className="mt-3 text-sm text-slate-500">
            يمكنك الترقية في أي وقت مباشرة من إعدادات متجرك.
          </p>
          <div className="mx-auto mt-10 grid max-w-3xl gap-5 md:grid-cols-2">
            <div className="rounded-3xl border border-slate-200 bg-white p-7 text-right shadow-xs">
              <h3 className="text-xl font-black">الباقة المجانية</h3>
              <p className="mt-4 text-3xl font-black text-emerald-600">مجاناً</p>
              <p className="mt-1 text-xs font-bold text-slate-400">
                للبداية وتجربة متجرك
              </p>
              <ul className="mt-6 space-y-2.5 border-t border-slate-100 pt-5 text-sm text-slate-600">
                <li className="flex items-center gap-2">
                  <CheckCircle2
                    size={16}
                    className="shrink-0 text-emerald-500"
                  />
                  <span>حتى {planLimits.freeMax} منتجاً فقط</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2
                    size={16}
                    className="shrink-0 text-emerald-500"
                  />
                  <span>رابط متجر مباشر ومجاني</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2
                    size={16}
                    className="shrink-0 text-emerald-500"
                  />
                  <span>إدارة الطلبات والمخزون وسجل العملاء</span>
                </li>
              </ul>
            </div>

            <div className="rounded-3xl border-2 border-emerald-500 bg-white p-7 text-right shadow-sm ring-1 ring-emerald-200">
              <div className="flex items-center justify-between">
                <h3 className="text-xl font-black">{planLimits.proName}</h3>
                <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">
                  الأكثر مرونة
                </span>
              </div>
              <p className="mt-4 text-3xl font-black text-emerald-600">
                {planLimits.proPriceSar} ر.س
                <small className="mr-1 text-xs text-slate-400">/ سنوياً</small>
              </p>
              <p className="mt-1 text-xs font-bold text-slate-500">
                أو ما يعادله بالعملة المحلية
              </p>
              <ul className="mt-6 space-y-2.5 border-t border-slate-100 pt-5 text-sm text-slate-600">
                <li className="flex items-center gap-2">
                  <CheckCircle2
                    size={16}
                    className="shrink-0 text-emerald-500"
                  />
                  <span>حتى {planLimits.proMax} منتجاً أساسياً</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2
                    size={16}
                    className="shrink-0 text-emerald-500"
                  />
                  <span>
                    إمكانية زيادة {planLimits.extraSlotSize} منتجات إضافية بـ{" "}
                    {planLimits.extraSlotPriceSar} ر.س لمرة واحدة (أو ما يعادله بالعملة
                    المحلية)
                  </span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2
                    size={16}
                    className="shrink-0 text-emerald-500"
                  />
                  <span>إدارة كاملة للمخزون والطلبات والمرتجعات والعملاء</span>
                </li>
              </ul>
            </div>
          </div>
          <Button className="mt-8" size="lg" onClick={() => enter("signup")}>
            {isLoggedIn ? `الذهاب إلى ${dashboardLabel}` : "اشترك وابدأ مجاناً"}{" "}
            <ArrowLeft size={17} />
          </Button>
        </div>
      </section>

      {featuredStores.length > 0 && (() => {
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
                    <span className={`rounded-lg px-2 py-0.5 ${stTheme.avatarSoftBg}`}>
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

                <span className={`mt-3 inline-flex items-center gap-1 text-xs font-black ${stTheme.categoryText}`}>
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
                يسعدنا سماع رأيك ومساعدتك في أي وقت. اكتب بياناتك وملاحظتك وسيتواصل
                معك فريق سلتك في أقرب فرصة.
              </p>

              <div className="mt-7 space-y-3 text-sm text-slate-600">
                <div className="flex items-center gap-2.5">
                  <CheckCircle2 size={17} className="shrink-0 text-emerald-600" />
                  <span>دعم فني سريع لأصحاب المتاجر</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <CheckCircle2 size={17} className="shrink-0 text-emerald-600" />
                  <span>نرحب بمقترحات التطوير والملاحظات</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <CheckCircle2 size={17} className="shrink-0 text-emerald-600" />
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
