import { unstable_cache } from "next/cache";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import {
  LandingPageClient,
  type FeaturedStore,
  type LandingInitialAuth,
  type LandingPlan,
} from "@/components/landing/LandingPageClient";

const DEFAULT_FREE_FEATURES = [
  "حتى 10 منتجات ظاهرة في متجرك",
  "شعار المتجر وبيانات التواصل وروابط السوشيال",
  "إدارة كاملة للطلبات والمخزون والمرتجعات والعملاء",
  "المظهر الافتراضي للمتجر (بدون غلاف أو إعلان مجدول)",
];

const DEFAULT_PRO_FEATURES = [
  "تجربة مجانية 30 يوماً للمتاجر الجديدة",
  "حتى 50 منتجاً أساسياً مع إمكانية شراء حزم إضافية",
  "خصومات المنتجات والسعر قبل التخفيض",
  "تخصيص ألوان المتجر الـ 6 وإضافة صورة الغلاف",
  "الشريط الإعلاني المجدول مع العدّاد التنازلي",
  "أهلية توثيق المتجر والظهور في الصفحة الرئيسية",
];

const DEFAULT_LANDING_PLANS: LandingPlan[] = [
  {
    id: "default-free",
    code: "free",
    name: "الباقة المجانية",
    priceSar: 0,
    billingPeriod: "free",
    maxProducts: 10,
    allowsExtraSlots: false,
    extraSlotSize: null,
    extraSlotPriceSar: null,
    features: DEFAULT_FREE_FEATURES,
  },
  {
    id: "default-pro-annual",
    code: "pro_annual",
    name: "الباقة الاحترافية (سنوية)",
    priceSar: 200,
    billingPeriod: "yearly",
    maxProducts: 50,
    allowsExtraSlots: true,
    extraSlotSize: 10,
    extraSlotPriceSar: 5,
    features: DEFAULT_PRO_FEATURES,
  },
];

const getCachedLandingPublicData = unstable_cache(
  async (): Promise<{
    featuredStores: FeaturedStore[];
    plans: LandingPlan[];
  }> => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key =
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    if (!url || !key) {
      return {
        featuredStores: [],
        plans: DEFAULT_LANDING_PLANS,
      };
    }

    // عميل عام بدون كوكيز مخصص للبيانات العامة المشتركة (المتاجر الموثقة والباقات)
    const publicDb = createSupabaseClient(url, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    const [{ data: featuredRaw }, { data: plansData }] = await Promise.all([
      publicDb.rpc("get_public_featured_stores"),
      publicDb
        .from("plans")
        .select(
          "id, code, name, price_sar, billing_period, max_products, allows_extra_slots, extra_slot_size, extra_slot_price_sar, features, sort_order"
        )
        .eq("is_active", true)
        .order("sort_order", { ascending: true })
        .order("price_sar", { ascending: true }),
    ]);

    const featuredStores: FeaturedStore[] = Array.isArray(featuredRaw)
      ? (featuredRaw as Array<Partial<FeaturedStore>>).map((s) => ({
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
      : [];

    let plans: LandingPlan[] = DEFAULT_LANDING_PLANS;

    if (Array.isArray(plansData) && plansData.length > 0) {
      type PublicPlanRow = {
        id: string;
        code: string;
        name?: string | null;
        price_sar?: number | null;
        billing_period?: string | null;
        max_products?: number | null;
        allows_extra_slots?: boolean | null;
        extra_slot_size?: number | null;
        extra_slot_price_sar?: number | null;
        features?: unknown;
      };

      const rows = plansData as PublicPlanRow[];
      const parseFeatures = (val: unknown, code: string): string[] => {
        if (Array.isArray(val) && val.length > 0) {
          const cleaned = val
            .map((x) => String(x ?? "").trim())
            .filter((s) => s.length > 0);
          if (cleaned.length > 0) return cleaned;
        }
        if (code === "free") return DEFAULT_FREE_FEATURES;
        if (code === "pro_annual") return DEFAULT_PRO_FEATURES;
        return [];
      };

      plans = rows.map((row) => ({
        id: row.id,
        code: (row.code || "").trim().toLowerCase(),
        name: row.name?.trim()
          ? row.name.replace("المدفوعة", "الاحترافية")
          : row.code === "free"
          ? "الباقة المجانية"
          : "الباقة الاحترافية",
        priceSar: Number(row.price_sar ?? 0),
        billingPeriod:
          row.billing_period || (row.code === "free" ? "free" : "yearly"),
        maxProducts: Math.max(1, Number(row.max_products ?? 10)),
        allowsExtraSlots: Boolean(row.allows_extra_slots),
        extraSlotSize:
          row.extra_slot_size !== null && row.extra_slot_size !== undefined
            ? Number(row.extra_slot_size)
            : null,
        extraSlotPriceSar:
          row.extra_slot_price_sar !== null &&
          row.extra_slot_price_sar !== undefined
            ? Number(row.extra_slot_price_sar)
            : null,
        features: parseFeatures(row.features, row.code),
      }));
    }

    return { featuredStores, plans };
  },
  ["landing-public-data-v2"],
  { revalidate: 300, tags: ["landing-public-data"] }
);

async function getInitialAuth(): Promise<LandingInitialAuth> {
  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();

  if (!userData?.user) {
    return { isLoggedIn: false, role: null };
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", userData.user.id)
    .maybeSingle();

  return {
    isLoggedIn: true,
    role: profile?.role === "admin" ? "admin" : "store_owner",
  };
}

export default async function Home() {
  const [initialAuth, publicData] = await Promise.all([
    getInitialAuth(),
    getCachedLandingPublicData(),
  ]);

  return (
    <LandingPageClient
      initialAuth={initialAuth}
      initialFeaturedStores={publicData.featuredStores}
      initialPlans={publicData.plans}
    />
  );
}
