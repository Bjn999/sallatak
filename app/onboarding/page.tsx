"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Store } from "lucide-react";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";
import { CURRENCIES, DEFAULT_CURRENCY, type CurrencyCode } from "@/lib/currency";
import { generateStoreCode } from "@/lib/slug";
import { getErrorMessage } from "@/lib/utils";

const categories = [
  "أزياء وملابس",
  "أطعمة ومشروبات",
  "تجميل وعناية",
  "هدايا ومنوعات",
  "إلكترونيات",
  "مجال آخر",
];

type Country = {
  code: string;
  name_ar: string;
  dial_code: string;
  timezone: string;
  default_currency: CurrencyCode;
};

const FALLBACK_COUNTRIES: Country[] = [
  { code: "YE", name_ar: "اليمن", dial_code: "967", timezone: "Asia/Aden", default_currency: "YER" },
  { code: "SA", name_ar: "السعودية", dial_code: "966", timezone: "Asia/Riyadh", default_currency: "SAR" },
];

export default function Onboarding() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [category, setCategory] = useState(categories[0]);
  const [countries, setCountries] = useState<Country[]>(FALLBACK_COUNTRIES);
  const [countryCode, setCountryCode] = useState("YE");
  const [currency, setCurrency] = useState<CurrencyCode>(DEFAULT_CURRENCY);
  const [msg, setMsg] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const supabase = createClient();

    async function init() {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        router.replace("/login");
        return;
      }

      // إذا كان لديه متجر بالفعل، وجّهه مباشرة للوحة التحكم
      const { data: existingStore } = await supabase
        .from("stores")
        .select("id")
        .eq("owner_id", user.id)
        .maybeSingle();

      if (existingStore) {
        router.replace("/dashboard");
        return;
      }

      const { data: countriesData } = await supabase
        .from("countries")
        .select("code, name_ar, dial_code, timezone, default_currency")
        .eq("is_active", true)
        .order("sort_order", { ascending: true });

      if (countriesData && countriesData.length > 0) {
        setCountries(countriesData as Country[]);
      }
    }

    init();
  }, [router]);

  const selectedCountry =
    countries.find((c) => c.code === countryCode) || countries[0];

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setMsg("");

    try {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        router.push("/login");
        return;
      }

      const { data: freePlan } = await supabase
        .from("plans")
        .select("id")
        .eq("code", "free")
        .maybeSingle();

      // توليد كود عشوائي فريد من 10 منازل للـ slug مع إعادة محاولة في حال التصادم النادر
      let lastError: unknown = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        const slug = generateStoreCode(10);
        const { error } = await supabase.from("stores").insert({
          owner_id: user.id,
          name: name.trim(),
          slug,
          whatsapp: whatsapp.trim(),
          category,
          country_code: countryCode,
          currency,
          plan_id: freePlan?.id ?? null,
          subscription_status: "active",
        });

        if (!error) {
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
      setMsg(getErrorMessage(e));
    } finally {
      setLoading(false);
    }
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
        <div className="flex items-center gap-2 text-xl font-black">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-600 text-white">
            <Store size={20} />
          </span>
          دكاني
        </div>

        <span className="mt-8 block text-sm font-bold text-emerald-600">
          الخطوة الأخيرة
        </span>
        <h1 className="mt-2 text-3xl font-black">أنشئ متجرك</h1>
        <p className="mt-2 text-sm text-slate-500">
          تبدأ تلقائياً بالباقة المجانية (حتى 10 منتجات) مع رابط متجر مباشر وجاهز للمشاركة.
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
              value={countryCode}
              onChange={(e) => setCountryCode(e.target.value)}
              className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 outline-emerald-500"
            >
              {countries.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name_ar} (+{c.dial_code})
                </option>
              ))}
            </select>
          </label>

          <label className="text-sm font-bold">
            رقم واتساب المتجر
            <input
              required
              value={whatsapp}
              onChange={(e) => setWhatsapp(e.target.value)}
              placeholder={`${selectedCountry?.dial_code || "967"}777000000`}
              dir="ltr"
              className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-left outline-emerald-500"
            />
          </label>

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

          <label className="text-sm font-bold md:col-span-2">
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

        {msg && (
          <p className="mt-4 rounded-xl bg-rose-50 p-3 text-sm font-bold text-rose-600">
            {msg}
          </p>
        )}

        <Button disabled={loading} className="mt-7 w-full" size="lg">
          {loading ? "جارٍ الإنشاء…" : "إنشاء المتجر والدخول للوحة التحكم"}
        </Button>
      </form>
    </main>
  );
}
