"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { User } from "@supabase/supabase-js";
import type { LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/client";
import {
  ArrowLeft,
  BarChart3,
  CheckCircle2,
  ClipboardList,
  MessageCircle,
  Package,
  ShieldCheck,
  ShoppingBag,
  Star,
  Store,
  Sparkles,
  Zap
} from "lucide-react";

type FeaturedStore = {
  name: string;
  category: string;
  slug: string;
};

export default function Home() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);

  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getUser().then(({ data: { user } }) => {
      setUser(user);
    });
  }, []);

  const handleLandingAction = (mode: "login" | "signup" = "signup") => {
    if (user) {
      router.push("/dashboard");
    } else {
      router.push(mode === "login" ? "/login" : "/register");
    }
  };

  return <Landing enter={handleLandingAction} isLoggedIn={!!user} />;
}

function Landing({ enter, isLoggedIn }: { enter: (mode?: "login" | "signup") => void; isLoggedIn: boolean }) {
  const [featuredStores, setFeaturedStores] = useState<FeaturedStore[]>([]);

  useEffect(() => {
    async function loadFeaturedStores() {
      const db = createClient();
      const { data } = await db
        .from("stores")
        .select("name, category, slug")
        .not("slug", "is", null)
        .limit(20);
      
      if (data && data.length > 0) {
        const shuffled = [...data].sort(() => 0.5 - Math.random());
        setFeaturedStores(shuffled.slice(0, 3));
      } else {
        setFeaturedStores([
          // { name: "متجر وردة", category: "أزياء وملابس", slug: "warda" },
          // { name: "بيت الحلوى", category: "أطعمة ومشروبات", slug: "sweet-home" },
          // { name: "لمعة", category: "تجميل وعناية", slug: "lama" }
        ]);
      }
    }
    loadFeaturedStores();
  }, []);

  const features: Array<[LucideIcon, string, string]> = [
    [Package, "كتالوج مرتب وجذاب", "أضف منتجاتك وصورها وأسعارها في دقائق، وشارك رابطاً واحداً مع عملائك."],
    [MessageCircle, "طلبات من واتساب", "يحصل العميل على رسالة طلب جاهزة في واتساب، دون الحاجة لتطبيقات معقدة."],
    [ClipboardList, "إدارة كل الطلبات", "تابع حالات الطلبات من جديد إلى مكتمل، ولا تفقد أي محادثة بعد اليوم."],
    [BarChart3, "أرقام تساعدك تنمو", "شاهد مبيعاتك ومنتجاتك الأكثر طلباً بوضوح، في لوحة واحدة."],
    [Zap, "خفيف وسريع", "تجربة مصممة للتاجر المشغول؛ بلا خطوات زائدة ولا إعدادات مربكة."],
    [ShieldCheck, "مخصص لتجارتك", "اختر مجال متجرك عند البداية ليجهّز دكاني التجربة المناسبة لك."]
  ];

  return (
    <main className="min-h-screen overflow-hidden bg-[#fcfdfc] text-slate-900" dir="rtl">
      <header className="mx-auto flex max-w-7xl items-center justify-between px-5 py-5 md:px-8">
        <div className="flex items-center gap-2.5 text-xl font-black">
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-600 text-white shadow-lg shadow-emerald-200">
            <Store size={21} />
          </div>
          دكاني
        </div>
        <nav className="hidden items-center gap-7 text-sm font-bold text-slate-500 md:flex">
          <a href="#features" className="hover:text-emerald-600">المميزات</a>
          <a href="#how" className="hover:text-emerald-600">كيف يعمل</a>
          <a href="#about" className="hover:text-emerald-600">عن دكاني</a>
        </nav>
        {isLoggedIn ? (
          <Button variant="outline" asChild>
            <Link href="/dashboard">لوحة التحكم</Link>
          </Button>
        ) : (
          <Button variant="outline" onClick={() => enter("login")}>
            تسجيل الدخول
          </Button>
        )}
      </header>

      <section className="relative mx-auto max-w-7xl px-5 pb-22 pt-14 md:px-8 md:pb-32 md:pt-24">
        {/* <div className="absolute right-[8%] top-5 -z-0 h-72 w-72 rounded-full bg-emerald-100/70 blur-3xl" />
        <div className="absolute bottom-5 left-[8%] -z-0 h-56 w-56 rounded-full bg-amber-100/50 blur-3xl" /> */}
        <div className="absolute right-[8%] top-5 z-0 h-72 w-72 rounded-full bg-emerald-100/70 blur-3xl" />
        <div className="absolute bottom-5 left-[8%] z-0 h-56 w-56 rounded-full bg-amber-100/50 blur-3xl" />
        
        <div className="relative grid items-center gap-14 lg:grid-cols-[1.05fr_.95fr]">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-100 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700">
              <Sparkles size={14} /> تجارتك تبدأ من واتساب
            </div>
            <h1 className="mt-6 max-w-2xl text-4xl font-black leading-[1.23] tracking-tight md:text-6xl">
              حوّل واتساب إلى <span className="text-emerald-600">متجر متكامل</span> في دقائق.
            </h1>
            <p className="mt-6 max-w-xl text-base leading-8 text-slate-500 md:text-lg">
              دكاني يساعدك على عرض منتجاتك، استقبال طلباتك، وإدارة تجارتك — كل ذلك بتجربة بسيطة أنت وعملاؤك تحبونها.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              {isLoggedIn ? (
                <Button size="lg" asChild>
                  <Link href="/dashboard">
                    لوحة التحكم <ArrowLeft size={18} />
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
                    شاهد لوحة التحكم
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
                إعداد خلال دقائق
              </span>
            </div>
          </div>

          <div className="relative mx-auto w-full max-w-lg">
            <div className="absolute -right-8 top-16 rounded-2xl bg-white p-3 shadow-xl shadow-slate-200/80">
              <p className="text-[10px] text-slate-400">طلبات اليوم</p>
              <p className="mt-1 text-lg font-black">+ ٨ طلبات</p>
              <div className="mt-1 h-1.5 w-20 rounded bg-emerald-100">
                <div className="h-full w-3/4 rounded bg-emerald-500" />
              </div>
            </div>
            {/* <div className="rounded-[2rem] border-[7px] border-slate-900 bg-white p-3 shadow-2xl shadow-slate-300"> */}
            <div className="rounded-4xl border-[7px] border-slate-900 bg-white p-3 shadow-2xl shadow-slate-300">
              <div className="flex items-center justify-between border-b border-slate-100 px-2 pb-3">
                <span className="font-black">متجر وردة</span>
                <ShoppingBag className="text-emerald-600" size={19} />
              </div>
              <div className="mt-4 rounded-2xl bg-rose-50 p-5">
                <span className="text-4xl">🌷</span>
                <h3 className="mt-2 text-xl font-black">تشكيلة الربيع</h3>
                <p className="mt-1 text-xs text-slate-500">تفاصيل صغيرة تصنع فرقاً كبيراً</p>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3">
                {[
                  ["عباية حرير", "٢٣٠ ر.س", "🧥"],
                  ["حقيبة أنيقة", "١٥٠ ر.س", "👜"]
                ].map(x => (
                  <div key={x[0]} className="rounded-xl border border-slate-100 p-3">
                    <span className="text-2xl">{x[2]}</span>
                    <p className="mt-2 text-xs font-bold">{x[0]}</p>
                    <p className="mt-1 text-xs font-black text-emerald-600">{x[1]}</p>
                  </div>
                ))}
              </div>
              <button className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-bold text-white">
                <MessageCircle size={17} /> اطلب عبر واتساب
              </button>
            </div>
            <div className="absolute -bottom-5 -left-7 flex items-center gap-2 rounded-2xl bg-white p-3 shadow-xl shadow-slate-200/80">
              <div className="grid h-9 w-9 place-items-center rounded-full bg-amber-100 text-amber-600">
                <Star size={17} fill="currentColor" />
              </div>
              <div>
                <p className="text-xs font-black">كل ما تحتاجه</p>
                <p className="text-[10px] text-slate-400">في مكان واحد</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="features" className="border-y border-slate-100 bg-white py-20">
        <div className="mx-auto max-w-7xl px-5 md:px-8">
          <div className="max-w-2xl">
            <span className="text-sm font-bold text-emerald-600">مصمم لتجار واتساب</span>
            <h2 className="mt-3 text-3xl font-black md:text-4xl">أدوات بسيطة، ونتائج كبيرة.</h2>
            <p className="mt-4 leading-7 text-slate-500">
              لا تحتاج إلى خبرة تقنية أو موقع معقد. دكاني يرتب عملك اليومي ليمنحك وقتاً أكبر لما يهم.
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
              <span className="text-sm font-bold text-emerald-400">ابدأ بثلاث خطوات</span>
              <h2 className="mt-3 text-3xl font-black leading-tight">متجرك جاهز قبل أن تبرد قهوتك.</h2>
              <p className="mt-4 leading-7 text-slate-300">كل ما تحتاجه هو اسم متجرك ورقم واتسابك.</p>
              <Button className="mt-7" onClick={() => enter("signup")}>
                أنشئ متجرك الآن <ArrowLeft size={17} />
              </Button>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              {[
                ["١", "اختر مجالك", "نخصص البداية بما يناسب تجارتك"],
                ["٢", "أضف منتجاتك", "أدخل الصور والسعر والتفاصيل"],
                ["٣", "شارك الرابط", "واترك الطلبات تصل إليك"]
              ].map(x => (
                <div key={x[0]} className="rounded-2xl border border-white/10 bg-white/5 p-5">
                  <span className="text-3xl font-black text-emerald-400">{x[0]}</span>
                  <h3 className="mt-8 font-black">{x[1]}</h3>
                  <p className="mt-2 text-xs leading-5 text-slate-300">{x[2]}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="bg-slate-50 py-18">
        <div className="mx-auto max-w-5xl px-5 text-center md:px-8">
          <span className="text-sm font-bold text-emerald-600">باقات بسيطة وواضحة</span>
          <h2 className="mt-2 text-3xl font-black">ابدأ مجاناً، واشترك سنوياً بسعر رمزي</h2>
          <div className="mx-auto mt-9 grid max-w-3xl gap-5 md:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-white p-6 text-right">
              <h3 className="text-lg font-black">الباقة المجانية</h3>
              <p className="mt-4 text-3xl font-black text-emerald-600">مجاناً</p>
              <p className="mt-3 text-sm text-slate-500">
                حتى ١٠ منتجات مع رابط متجر مباشر وطلبات عبر واتساب.
              </p>
            </div>
            <div className="rounded-2xl border border-emerald-400 bg-white p-6 text-right ring-1 ring-emerald-300">
              <h3 className="text-lg font-black">الباقة المدفوعة (سنوية)</h3>
              <p className="mt-4 text-3xl font-black text-emerald-600">
                ٣٠ ر.س
                <small className="text-xs text-slate-400"> / سنوياً</small>
              </p>
              <p className="mt-1 text-xs font-bold text-slate-500">
                أو ما يعادله بالعملة المحلية
              </p>
              <p className="mt-3 text-sm text-slate-500">
                حتى ٥٠ منتجاً أساسياً، مع إمكانية إضافة ١٠ منتجات إضافية بـ ٥ ر.س (أو ما يعادله بالعملة المحلية).
              </p>
            </div>
          </div>
          <Button className="mt-7" size="lg" onClick={() => enter("signup")}>
            اشترك وابدأ مجاناً <ArrowLeft size={17} />
          </Button>
        </div>
      </section>

      <section className="bg-emerald-50 py-16">
        <div className="mx-auto max-w-7xl px-5 md:px-8">
          <div className="flex items-end justify-between">
            <div>
              <span className="text-sm font-bold text-emerald-600">اكتشف دكاني</span>
              <h2 className="mt-2 text-3xl font-black">أشهر المتاجر</h2>
            </div>
            <a href="/stores" className="text-sm font-bold text-emerald-700">عرض كل المتاجر ←</a>
          </div>
          <div className="mt-7 grid gap-4 sm:grid-cols-3">
            {featuredStores && featuredStores.length > 0 ? featuredStores.map((x, i) => (
              <Link href={`/store/${x.slug}`} key={x.slug} className="rounded-2xl bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
                <span className="text-4xl">{["🌷", "🍰", "✨"][i % 3]}</span>
                <h3 className="mt-4 font-black">{x.name}</h3>
                <p className="mt-1 text-xs text-slate-500">{x.category}</p>
              </Link>
            )) : 
            (
              <div className="col-span-12">
                <p>لا توجد متاجر</p>
              </div>
            )}
          </div>
        </div>
      </section>

      <footer id="about" className="border-t border-slate-100 bg-white py-8">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3 px-5 text-xs text-slate-400 md:flex-row md:px-8">
          <div className="flex items-center gap-2 font-black text-slate-700">
            <Store size={17} className="text-emerald-600" />
            دكاني
          </div>
          <p>صُنع بحب للتجار الذين يبدأون من واتساب.</p>
          <p>© ٢٠٢٦ دكاني</p>
        </div>
      </footer>
    </main>
  );
}
