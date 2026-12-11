import { unstable_cache } from "next/cache";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import {
  LandingPageClient,
  type FeaturedStore,
  type LandingInitialAuth,
  type LandingPlanLimits,
} from "@/components/landing/LandingPageClient";

const DEFAULT_FREE_FEATURES = [
  "حتى 10 منتجات ظاهرة في متجرك",
  "شعار المتجر وبيانات التواصل وروابط السوشيال",
  "إدارة كاملة للطلبات والمخزون والمرتجعات والعملاء",
  "حتى 3 أقسام ومجموعة خيارات واحدة لكل منتج (حتى 8 قيم)",
  "المظهر الافتراضي للمتجر (بدون غلاف أو إعلان مجدول)",
];

const DEFAULT_PRO_FEATURES = [
  "تجربة مجانية 30 يوماً للمتاجر الجديدة",
  "حتى 50 منتجاً أساسياً مع إمكانية شراء حزم إضافية",
  "حتى 30 قسماً و3 مجموعات خيارات لكل منتج (حتى 15 قيمة)",
  "خصومات المنتجات والسعر قبل التخفيض",
  "تخصيص ألوان المتجر الـ 6 وإضافة صورة الغلاف",
  "الشريط الإعلاني المجدول مع العدّاد التنازلي",
  "أهلية توثيق المتجر والظهور في الصفحة الرئيسية",
];

const DEFAULT_PLAN_LIMITS: LandingPlanLimits = {
  freeMax: 10,
  proName: "الباقة الاحترافية (سنوية)",
  proPriceSar: 200,
  proMax: 50,
  extraSlotSize: 10,
  extraSlotPriceSar: 5,
  freeFeatures: DEFAULT_FREE_FEATURES,
  proFeatures: DEFAULT_PRO_FEATURES,
};

const getCachedLandingPublicData = unstable_cache(
  async (): Promise<{
    featuredStores: FeaturedStore[];
    planLimits: LandingPlanLimits;
  }> => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key =
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    if (!url || !key) {
      return {
        featuredStores: [],
        planLimits: { ...DEFAULT_PLAN_LIMITS },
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
          "code, name, max_products, price_sar, extra_slot_size, extra_slot_price_sar, features"
        )
        .in("code", ["free", "pro_annual"]),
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

    let planLimits: LandingPlanLimits = { ...DEFAULT_PLAN_LIMITS };

    if (Array.isArray(plansData)) {
      type PublicPlanRow = {
        code: string;
        name?: string | null;
        max_products?: number | null;
        price_sar?: number | null;
        extra_slot_size?: number | null;
        extra_slot_price_sar?: number | null;
        features?: unknown;
      };
      const rows = plansData as PublicPlanRow[];
      const freeRow = rows.find((p) => p.code === "free");
      const proRow = rows.find((p) => p.code === "pro_annual");
      const parseFeatures = (val: unknown, fallback: string[]): string[] =>
        Array.isArray(val) && val.length > 0
          ? val.map((x) => String(x)).filter((s) => s.trim().length > 0)
          : fallback;

      planLimits = {
        freeMax:
          freeRow && Number(freeRow.max_products) > 0
            ? Number(freeRow.max_products)
            : DEFAULT_PLAN_LIMITS.freeMax,
        proName: proRow?.name?.trim()
          ? proRow.name.replace("المدفوعة", "الاحترافية")
          : DEFAULT_PLAN_LIMITS.proName,
        proPriceSar:
          proRow && Number(proRow.price_sar) > 0
            ? Number(proRow.price_sar)
            : DEFAULT_PLAN_LIMITS.proPriceSar,
        proMax:
          proRow && Number(proRow.max_products) > 0
            ? Number(proRow.max_products)
            : DEFAULT_PLAN_LIMITS.proMax,
        extraSlotSize:
          proRow && Number(proRow.extra_slot_size) > 0
            ? Number(proRow.extra_slot_size)
            : DEFAULT_PLAN_LIMITS.extraSlotSize,
        extraSlotPriceSar:
          proRow && Number(proRow.extra_slot_price_sar) > 0
            ? Number(proRow.extra_slot_price_sar)
            : DEFAULT_PLAN_LIMITS.extraSlotPriceSar,
        freeFeatures: parseFeatures(freeRow?.features, DEFAULT_FREE_FEATURES),
        proFeatures: parseFeatures(proRow?.features, DEFAULT_PRO_FEATURES),
      };
    }

    return { featuredStores, planLimits };
  },
  ["landing-public-data-v1"],
  { revalidate: 300 }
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
      initialPlanLimits={publicData.planLimits}
    />
  );
}
