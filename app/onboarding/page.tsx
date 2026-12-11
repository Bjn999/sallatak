"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { BrandLogo } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";
import { PhoneInput } from "@/components/ui/PhoneInput";
import { useToast } from "@/components/ui/toast";
import { createClient } from "@/lib/supabase/client";
import { CURRENCIES, DEFAULT_CURRENCY, type CurrencyCode } from "@/lib/currency";
import {
  COUNTRIES_SELECT_FIELDS,
  FALLBACK_COUNTRIES,
  normalizePhoneNumber,
  validateLocalPhone,
  type CountryPhoneOption,
} from "@/lib/phone";
import { generateStoreCode } from "@/lib/slug";
import { triggerPushNotification } from "@/lib/push-client";
import { getErrorMessage } from "@/lib/utils";

const categories = [
  "أزياء وملابس",
  "أطعمة ومشروبات",
  "تجميل وعناية",
  "هدايا ومنوعات",
  "إلكترونيات",
  "مجال آخر",
];

export default function Onboarding() {
  const router = useRouter();
  const toast = useToast();
  const [name, setName] = useState("");
  const [whatsappDialCode, setWhatsappDialCode] = useState("967");
  const [whatsappLocal, setWhatsappLocal] = useState("");
  const [category, setCategory] = useState(categories[0]);
  const [countries, setCountries] = useState<CountryPhoneOption[]>(FALLBACK_COUNTRIES);
  const [freeMaxProducts, setFreeMaxProducts] = useState<number>(10);
  const [currency, setCurrency] = useState<CurrencyCode>(DEFAULT_CURRENCY);
  const [loading, setLoading] = useState(false);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let active = true;
    const supabase = createClient();

    async function init() {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!active) return;

      if (!user) {
        router.replace("/login");
        return;
      }

      const [{ data: profile }, { data: existingStore }] = await Promise.all([
        supabase
          .from("profiles")
          .select("role")
          .eq("id", user.id)
          .maybeSingle(),
        supabase
          .from("stores")
          .select("id")
          .eq("owner_id", user.id)
          .maybeSingle(),
      ]);

      if (!active) return;

      // مدير النظام لا ينشئ متجراً بل يتوجه مباشرة للوحة الإدارة بدون أي وميض
      if (profile?.role === "admin") {
        router.replace("/admin");
        return;
      }

      // إذا كان لديه متجر بالفعل، وجّهه مباشرة للوحة التحكم
      if (existingStore) {
        router.replace("/dashboard");
        return;
      }

      const [{ data: countriesData }, { data: freePlanData }] = await Promise.all([
        supabase
          .from("countries")
          .select(COUNTRIES_SELECT_FIELDS)
          .eq("is_active", true)
          .order("sort_order", { ascending: true }),
        supabase
          .from("plans")
          .select("max_products")
          .eq("code", "free")
          .maybeSingle(),
      ]);

      if (active && freePlanData && Number(freePlanData.max_products) > 0) {
        setFreeMaxProducts(Number(freePlanData.max_products));
      }

      if (!active) return;

      if (countriesData && countriesData.length > 0) {
        setCountries(countriesData as CountryPhoneOption[]);
      }

      setChecking(false);
    }

    init();
    return () => {
      active = false;
    };
  }, [router]);

  async function save(e: React.FormEvent) {
    e.preventDefault();

    const phoneCheck = validateLocalPhone(
      whatsappLocal,
      whatsappDialCode,
      countries
    );
    if (!phoneCheck.valid) {
      toast.warning(
        phoneCheck.error || "يرجى إدخال رقم واتساب صحيح بدون مفتاح الدولة."
      );
      return;
    }

    const fullWhatsapp = normalizePhoneNumber(whatsappLocal, whatsappDialCode);
    setLoading(true);

    try {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        router.push("/login");
        return;
      }

      // توليد كود عشوائي فريد من 10 منازل للـ slug مع إعادة محاولة في حال التصادم النادر
      // الاشتراك المجاني يُنشأ تلقائياً في جدول store_subscriptions عبر Trigger قاعدة البيانات
      let lastError: unknown = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        const slug = generateStoreCode(10);
        const { data: createdStore, error } = await supabase
          .from("stores")
          .insert({
            owner_id: user.id,
            name: name.trim(),
            slug,
            whatsapp: fullWhatsapp,
            category,
            country_code: "YE",
            currency,
          })
          .select("id")
          .single();

        if (!error) {
          if (createdStore?.id) {
            triggerPushNotification({
              event: "new_store",
              storeId: String(createdStore.id),
            });
          }
          router.push("/dashboard");
          return;
        }

        lastError = error;
        // 23505 = unique violation (أعد المحاولة فقط إذا كان التصادم على الـ slug)
        if (error.code !== "23505") {
          break;
        }
      }

      throw lastError || new Error("تعذر إنشاء المتجر، حاول مرة أخرى.");
    } catch (e: unknown) {
      toast.error(getErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }

  if (checking) {
    return (
      <main
        className="grid min-h-screen place-items-center bg-gradient-to-br from-emerald-50 via-white to-slate-50 p-5"
        dir="rtl"
      >
        <div className="flex flex-col items-center gap-3">
          <div className="h-9 w-9 animate-spin rounded-full border-4 border-slate-200 border-t-emerald-600" />
          <p className="text-sm font-bold text-slate-500">جارٍ التحقق...</p>
        </div>
      </main>
    );
  }

  return (
    <main
      className="min-h-screen bg-gradient-to-br from-emerald-50 via-white to-slate-50 p-5 relative overflow-hidden"
      dir="rtl"
    >
      <div className="absolute top-[-10%] right-[-5%] w-96 h-96 bg-emerald-200/40 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-[-10%] left-[-5%] w-96 h-96 bg-teal-200/30 rounded-full blur-3xl pointer-events-none" />

      <form
        onSubmit={save}
        className="mx-auto mt-10 max-w-2xl rounded-3xl bg-white/80 backdrop-blur-xl p-8 shadow-2xl shadow-emerald-900/5 ring-1 ring-slate-900/5 relative z-10 md:p-10"
      >
        <BrandLogo size="md" />

        <span className="mt-8 block text-sm font-bold text-emerald-600">
          الخطوة الأخيرة
        </span>
        <h1 className="mt-2 text-3xl font-black">أنشئ متجرك</h1>
        <p className="mt-2 text-sm leading-6 text-slate-500">
          تبدأ تلقائياً بـ{" "}
          <b className="text-emerald-700">
            تجربة مجانية للباقة الاحترافية لمدة 30 يوماً
          </b>{" "}
          (كامل المزايا)، وبعدها يعود متجرك تلقائياً للباقة المجانية (حتى{" "}
          {freeMaxProducts} منتجات ظاهرة) بدون حذف أي بيانات.
        </p>

        <div className="mt-7 grid gap-4 md:grid-cols-2">
          <label className="text-sm font-bold">
            اسم المتجر
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="متجر وردة"
              className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 outline-emerald-500"
            />
          </label>

          <label className="text-sm font-bold">
            الدولة / السوق المستهدف
            <select
              value="YE"
              disabled
              className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-slate-100 px-3 text-slate-600 cursor-not-allowed"
            >
              {countries.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name_ar} (+{c.dial_code})
                </option>
              ))}
            </select>
            <span className="mt-1 block text-[11px] font-normal text-slate-400">
              مبدئياً، الخدمة متاحة حالياً للسوق اليمني فقط.
            </span>
          </label>

          <div className="text-sm font-bold md:col-span-2">
            <span className="mb-2 block">رقم واتساب المتجر</span>
            <PhoneInput
              dialCode={whatsappDialCode}
              localNumber={whatsappLocal}
              onDialCodeChange={setWhatsappDialCode}
              onLocalNumberChange={setWhatsappLocal}
              countries={countries}
              required
            />
          </div>

          <label className="text-sm font-bold">
            العملة الافتراضية
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
              className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 outline-emerald-500"
            >
              {CURRENCIES.map((cur) => (
                <option key={cur.code} value={cur.code}>
                  {cur.label}
                </option>
              ))}
            </select>
          </label>

          <label className="text-sm font-bold">
            مجال المتجر
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 outline-emerald-500"
            >
              {categories.map((x) => (
                <option key={x} value={x}>
                  {x}
                </option>
              ))}
            </select>
          </label>
        </div>

        <Button disabled={loading} className="mt-7 w-full" size="lg">
          {loading ? "جارٍ الإنشاء…" : "إنشاء المتجر والدخول للوحة التحكم"}
        </Button>
      </form>
    </main>
  );
}
