"use client";

import React, { createContext, useCallback, useContext, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { CurrencyCode } from "@/lib/currency";

export interface MerchantStore {
  id: string;
  name: string;
  slug: string;
  category: string;
  whatsapp: string;
  description: string;
  countryCode: string;
  countryName: string;
  dialCode: string;
  timezone: string;
  currency: CurrencyCode;
  subscriptionStatus: string;
  subscriptionExpiresAt: string | null;
  extraProductSlots: number;
  planCode: string;
  planName: string;
  baseMaxProducts: number;
  allowsExtraSlots: boolean;
  extraSlotSize: number;
  extraSlotPriceSar: number;
  isExpired: boolean;
  effectiveProductLimit: number;
}

export interface MerchantUser {
  id: string;
  email: string;
  fullName: string;
}

export interface MerchantContextValue {
  user: MerchantUser;
  store: MerchantStore;
  refreshStore: () => Promise<void>;
}

const StoreContext = createContext<MerchantContextValue | null>(null);

export function computeStoreDerived(raw: {
  subscriptionStatus: string;
  subscriptionExpiresAt: string | null;
  extraProductSlots: number;
  planCode: string;
  baseMaxProducts: number;
  allowsExtraSlots: boolean;
}) {
  const isExpired =
    raw.subscriptionStatus === "expired" ||
    (raw.planCode !== "free" &&
      raw.subscriptionExpiresAt !== null &&
      new Date(raw.subscriptionExpiresAt).getTime() <= Date.now());

  const effectiveProductLimit = isExpired
    ? 50
    : raw.allowsExtraSlots && raw.subscriptionStatus === "active"
    ? raw.baseMaxProducts + raw.extraProductSlots
    : raw.baseMaxProducts;

  return { isExpired, effectiveProductLimit };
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
          "id, name, slug, category, whatsapp, description, country_code, currency, subscription_status, subscription_expires_at, extra_product_slots, countries(name_ar, dial_code, timezone), plans(code, name, max_products, allows_extra_slots, extra_slot_size, extra_slot_price_sar)"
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

      setStore({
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
