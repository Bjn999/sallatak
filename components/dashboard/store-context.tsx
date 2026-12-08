"use client";

import React, { createContext, useCallback, useContext, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { CurrencyCode } from "@/lib/currency";
import { getStoreTheme } from "@/lib/store-theme";
import {
  computeStoreDerived,
  isStoreFeaturedActive,
  type MerchantStore,
  type MerchantUser,
} from "@/lib/store-utils";

export type { MerchantStore, MerchantUser };

export interface MerchantContextValue {
  user: MerchantUser;
  store: MerchantStore;
  refreshStore: () => Promise<void>;
}

const StoreContext = createContext<MerchantContextValue | null>(null);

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

export function StoreProvider({
  initialUser,
  initialStore,
  children,
}: {
  initialUser: MerchantUser;
  initialStore: MerchantStore;
  children: React.ReactNode;
}) {
  const [user, setUser] = useState<MerchantUser>(initialUser);
  const [store, setStore] = useState<MerchantStore>(initialStore);

  const refreshStore = useCallback(async () => {
    const db = createClient();
    const {
      data: { user: authUser },
    } = await db.auth.getUser();
    if (!authUser) return;

    const [{ data: profile }, { data: storeRow }] = await Promise.all([
      db
        .from("profiles")
        .select("full_name")
        .eq("id", authUser.id)
        .maybeSingle(),
      db
        .from("stores")
        .select(
          "id, name, slug, category, whatsapp, description, logo_url, cover_url, theme_color, announcement_text, announcement_enabled, working_hours, city, address, instagram_url, tiktok_url, facebook_url, country_code, currency, status, status_reason, is_featured, featured_until, countries(name_ar, dial_code, timezone)"
        )
        .eq("owner_id", authUser.id)
        .maybeSingle(),
    ]);

    setUser({
      id: authUser.id,
      email: authUser.email || "",
      fullName: profile?.full_name || "",
    });

    if (storeRow) {
      const [{ data: subRow }, { data: addonsData }] = await Promise.all([
        db
          .from("store_subscriptions")
          .select(
            "id, status, starts_at, ends_at, plans(code, name, max_products, allows_extra_slots, extra_slot_size, extra_slot_price_sar)"
          )
          .eq("store_id", storeRow.id)
          .eq("is_current", true)
          .maybeSingle(),
        db
          .from("store_product_addons")
          .select("slots_added, status")
          .eq("store_id", storeRow.id)
          .eq("status", "active"),
      ]);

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

      const derived = computeStoreDerived({
        subscriptionStatus,
        subscriptionExpiresAt,
        extraProductSlots,
        planCode,
        baseMaxProducts,
        allowsExtraSlots,
      });

      setStore({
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
        ...derived,
      });
    }
  }, []);

  return (
    <StoreContext.Provider value={{ user, store, refreshStore }}>
      {children}
    </StoreContext.Provider>
  );
}

export function useMerchantStore(): MerchantContextValue {
  const ctx = useContext(StoreContext);
  if (!ctx) {
    throw new Error("useMerchantStore must be used inside StoreProvider");
  }
  return ctx;
}
