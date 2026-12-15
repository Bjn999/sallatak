import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { StoreProvider } from "@/components/dashboard/store-context";
import {
  computeStoreDerived,
  isStoreFeaturedActive,
  type MerchantStore,
  type MerchantUser,
} from "@/lib/store-utils";
import type { CurrencyCode } from "@/lib/currency";
import { getStoreTheme } from "@/lib/store-theme";
import type { MerchantActiveAnnouncement } from "@/lib/broadcasts";

type CountryJoin = {
  name_ar?: string | null;
  dial_code?: string | null;
  timezone?: string | null;
};

type PlanJoin = {
  code?: string | null;
  name?: string | null;
  max_products?: number | null;
  allows_extra_slots?: boolean | null;
  extra_slot_size?: number | null;
  extra_slot_price_sar?: number | null;
};

type AddonJoin = {
  slots_added?: number | null;
  status?: string | null;
};

export default async function MerchantDashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const [{ data: profile }, { data: storeRow }] = await Promise.all([
    supabase
      .from("profiles")
      .select("full_name, role")
      .eq("id", user.id)
      .maybeSingle(),
    supabase
      .from("stores")
      .select(
        "id, name, slug, category, whatsapp, description, logo_url, cover_url, theme_color, announcement_text, announcement_enabled, announcement_starts_at, announcement_ends_at, announcement_show_countdown, working_hours, city, address, instagram_url, tiktok_url, facebook_url, country_code, currency, allow_repeat_orders_24h, status, status_reason, is_featured, featured_until, created_at, countries(name_ar, dial_code, timezone)"
      )
      .eq("owner_id", user.id)
      .maybeSingle(),
  ]);

  if (profile?.role === "admin") {
    redirect("/admin");
  }

  if (!storeRow) {
    redirect("/onboarding");
  }

  // جلب الاشتراك الحالي وكل حزم المنتجات الإضافية المفعلة للمتجر وحد الباقة المجانية والإعلان النشط
  const [
    { data: subRow },
    { data: addonsData },
    { data: freePlanRow },
    announcementRes,
  ] = await Promise.all([
    supabase
      .from("store_subscriptions")
      .select(
        "id, status, starts_at, ends_at, plans(code, name, max_products, allows_extra_slots, extra_slot_size, extra_slot_price_sar)"
      )
      .eq("store_id", storeRow.id)
      .eq("is_current", true)
      .maybeSingle(),
    supabase
      .from("store_product_addons")
      .select("slots_added, status")
      .eq("store_id", storeRow.id)
      .eq("status", "active"),
    supabase
      .from("plans")
      .select("max_products")
      .eq("code", "free")
      .maybeSingle(),
    supabase.rpc("get_merchant_active_announcement"),
  ]);

  const initialAnnouncement: MerchantActiveAnnouncement | null =
    !announcementRes.error &&
    announcementRes.data &&
    typeof announcementRes.data === "object" &&
    "id" in (announcementRes.data as Record<string, unknown>)
      ? (announcementRes.data as MerchantActiveAnnouncement)
      : null;

  const country = (
    Array.isArray(storeRow.countries)
      ? storeRow.countries[0]
      : storeRow.countries
  ) as CountryJoin | null;

  const plan = (
    subRow
      ? Array.isArray(subRow.plans)
        ? subRow.plans[0]
        : subRow.plans
      : null
  ) as PlanJoin | null;

  const addons = (addonsData || []) as AddonJoin[];

  const extraProductSlots = addons.reduce(
    (sum, a) => sum + Number(a.slots_added ?? 0),
    0
  );

  const planCode = plan?.code || "free";
  const baseMaxProducts = Number(plan?.max_products ?? 10);
  const allowsExtraSlots = Boolean(plan?.allows_extra_slots ?? false);
  const subscriptionStatus = subRow?.status || "active";
  const subscriptionExpiresAt = subRow?.ends_at || null;

  const freeMaxProducts =
    freePlanRow && Number(freePlanRow.max_products) > 0
      ? Number(freePlanRow.max_products)
      : 10;

  const derived = computeStoreDerived({
    subscriptionStatus,
    subscriptionExpiresAt,
    extraProductSlots,
    planCode,
    baseMaxProducts,
    allowsExtraSlots,
    freeMaxProducts,
  });

  const initialUser: MerchantUser = {
    id: user.id,
    email: user.email || "",
    fullName: profile?.full_name || "",
  };

  const initialStore: MerchantStore = {
    id: storeRow.id,
    name: storeRow.name,
    slug: storeRow.slug,
    category: storeRow.category,
    whatsapp: storeRow.whatsapp,
    description: storeRow.description || "",
    logoUrl: storeRow.logo_url || "",
    coverUrl: storeRow.cover_url || "",
    themeColor: getStoreTheme(storeRow.theme_color).key,
    announcementText: storeRow.announcement_text || "",
    announcementEnabled: Boolean(storeRow.announcement_enabled),
    announcementStartsAt: storeRow.announcement_starts_at ?? null,
    announcementEndsAt: storeRow.announcement_ends_at ?? null,
    announcementShowCountdown: Boolean(storeRow.announcement_show_countdown),
    workingHours: storeRow.working_hours || "",
    city: storeRow.city || "",
    address: storeRow.address || "",
    instagramUrl: storeRow.instagram_url || "",
    tiktokUrl: storeRow.tiktok_url || "",
    facebookUrl: storeRow.facebook_url || "",
    countryCode: storeRow.country_code || "YE",
    countryName: country?.name_ar || "اليمن",
    dialCode: country?.dial_code || "967",
    timezone: country?.timezone || "Asia/Aden",
    currency: (storeRow.currency || "YER") as CurrencyCode,
    allowRepeatOrders24h: Boolean(storeRow.allow_repeat_orders_24h),
    status: (storeRow.status || "active") as MerchantStore["status"],
    statusReason: storeRow.status_reason ?? null,
    isFeatured: Boolean(storeRow.is_featured),
    featuredUntil: storeRow.featured_until ?? null,
    isFeaturedActive: isStoreFeaturedActive(
      storeRow.is_featured,
      storeRow.featured_until
    ),
    subscriptionStatus,
    subscriptionExpiresAt,
    extraProductSlots,
    planCode,
    planName: plan?.name || "الباقة المجانية",
    baseMaxProducts,
    allowsExtraSlots,
    extraSlotSize: Number(plan?.extra_slot_size ?? 10),
    extraSlotPriceSar: Number(plan?.extra_slot_price_sar ?? 5),
    createdAt: storeRow.created_at || new Date().toISOString(),
    ...derived,
  };

  return (
    <StoreProvider
      key={`${initialUser.id}:${initialStore.id}`}
      initialUser={initialUser}
      initialStore={initialStore}
      initialAnnouncement={initialAnnouncement}
    >
      {children}
    </StoreProvider>
  );
}
