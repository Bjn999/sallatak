import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import {
  StoreProvider,
  computeStoreDerived,
  type MerchantStore,
  type MerchantUser,
} from "@/components/dashboard/store-context";
import type { CurrencyCode } from "@/lib/currency";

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
      .select("full_name")
      .eq("id", user.id)
      .maybeSingle(),
    supabase
      .from("stores")
      .select(
        "id, name, slug, category, whatsapp, description, country_code, currency, subscription_status, subscription_expires_at, extra_product_slots, countries(name_ar, dial_code, timezone), plans(code, name, max_products, allows_extra_slots, extra_slot_size, extra_slot_price_sar)"
      )
      .eq("owner_id", user.id)
      .maybeSingle(),
  ]);

  if (!storeRow) {
    redirect("/onboarding");
  }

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

  const country = (
    Array.isArray(storeRow.countries)
      ? storeRow.countries[0]
      : storeRow.countries
  ) as CountryJoin | null;
  const plan = (
    Array.isArray(storeRow.plans) ? storeRow.plans[0] : storeRow.plans
  ) as PlanJoin | null;

  const planCode = plan?.code || "free";
  const baseMaxProducts = Number(plan?.max_products ?? 10);
  const allowsExtraSlots = Boolean(plan?.allows_extra_slots ?? false);
  const extraProductSlots = Number(storeRow.extra_product_slots ?? 0);
  const subscriptionStatus = storeRow.subscription_status || "active";
  const subscriptionExpiresAt = storeRow.subscription_expires_at || null;

  const derived = computeStoreDerived({
    subscriptionStatus,
    subscriptionExpiresAt,
    extraProductSlots,
    planCode,
    baseMaxProducts,
    allowsExtraSlots,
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
    countryCode: storeRow.country_code || "YE",
    countryName: country?.name_ar || "اليمن",
    dialCode: country?.dial_code || "967",
    timezone: country?.timezone || "Asia/Aden",
    currency: (storeRow.currency || "YER") as CurrencyCode,
    subscriptionStatus,
    subscriptionExpiresAt,
    extraProductSlots,
    planCode,
    planName: plan?.name || "الباقة المجانية",
    baseMaxProducts,
    allowsExtraSlots,
    extraSlotSize: Number(plan?.extra_slot_size ?? 10),
    extraSlotPriceSar: Number(plan?.extra_slot_price_sar ?? 5),
    ...derived,
  };

  return (
    <StoreProvider initialUser={initialUser} initialStore={initialStore}>
      {children}
    </StoreProvider>
  );
}
