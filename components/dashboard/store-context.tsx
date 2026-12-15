"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";
import type { CurrencyCode } from "@/lib/currency";
import { getStoreTheme } from "@/lib/store-theme";
import {
  computeStoreDerived,
  isStoreFeaturedActive,
  type MerchantStore,
  type MerchantUser,
} from "@/lib/store-utils";
import {
  NotificationsProvider,
  type NotificationRow,
} from "@/components/notifications/notifications-context";
import { AuthSessionGuard } from "@/components/auth/AuthSessionGuard";
import type { MerchantActiveAnnouncement } from "@/lib/broadcasts";

export type { MerchantStore, MerchantUser };

export const ORDERS_UPDATED_EVENT = "sallatak:orders-updated";

let ordersChannelSeq = 0;

export interface MerchantContextValue {
  user: MerchantUser;
  store: MerchantStore;
  refreshStore: () => Promise<void>;
  newOrdersCount: number;
  refreshNewOrdersCount: () => Promise<void>;
  activeAnnouncement: MerchantActiveAnnouncement | null;
  refreshAnnouncement: () => Promise<void>;
  dismissPlatformAnnouncement: (announcementId: string) => Promise<void>;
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
  initialAnnouncement = null,
  children,
}: {
  initialUser: MerchantUser;
  initialStore: MerchantStore;
  initialAnnouncement?: MerchantActiveAnnouncement | null;
  children: React.ReactNode;
}) {
  const [user, setUser] = useState<MerchantUser>(initialUser);
  const [store, setStore] = useState<MerchantStore>(initialStore);
  const [newOrdersCount, setNewOrdersCount] = useState<number>(0);
  const [activeAnnouncement, setActiveAnnouncement] =
    useState<MerchantActiveAnnouncement | null>(initialAnnouncement);

  const refreshAnnouncement = useCallback(async () => {
    try {
      const db = createClient();
      const { data, error } = await db.rpc("get_merchant_active_announcement");
      if (error) return;
      if (
        data &&
        typeof data === "object" &&
        "id" in (data as Record<string, unknown>)
      ) {
        setActiveAnnouncement(data as MerchantActiveAnnouncement);
      } else {
        setActiveAnnouncement(null);
      }
    } catch {
      // تجاهل الأخطاء المؤقتة
    }
  }, []);

  const dismissPlatformAnnouncement = useCallback(
    async (announcementId: string) => {
      if (!announcementId) return;
      setActiveAnnouncement((prev) =>
        prev?.id === announcementId ? null : prev
      );
      try {
        const db = createClient();
        await db.rpc("dismiss_platform_announcement", {
          p_announcement_id: announcementId,
        });
      } catch {
        // تجاهل الخطأ المؤقت
      }
    },
    []
  );

  useEffect(() => {
    let lastCheckedAt = Date.now();
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastCheckedAt < 60_000) return;
      lastCheckedAt = Date.now();
      void refreshAnnouncement();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refreshAnnouncement]);

  const refreshNewOrdersCount = useCallback(async () => {
    try {
      const db = createClient();
      const { count } = await db
        .from("orders")
        .select("id", { count: "exact", head: true })
        .eq("store_id", store.id)
        .eq("status", "new");
      setNewOrdersCount(count || 0);
    } catch {
      // تجاهل
    }
  }, [store.id]);

  useEffect(() => {
    let active = true;
    const db = createClient();
    let channel: RealtimeChannel | null = null;

    db.from("orders")
      .select("id", { count: "exact", head: true })
      .eq("store_id", store.id)
      .eq("status", "new")
      .then(({ count }) => {
        if (active) setNewOrdersCount(count || 0);
      });

    const startOrdersRealtime = async () => {
      try {
        const {
          data: { session },
        } = await db.auth.getSession();
        if (!active) return;
        if (session?.access_token) {
          db.realtime.setAuth(session.access_token);
        }
      } catch {
        // تجاهل
      }
      if (!active) return;

      channel = db
        .channel(`merchant-orders-${store.id}-${++ordersChannelSeq}`)
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "orders",
            filter: `store_id=eq.${store.id}`,
          },
          (payload) => {
            if (!active) return;

            void refreshNewOrdersCount();
            if (typeof window !== "undefined") {
              window.dispatchEvent(
                new CustomEvent(ORDERS_UPDATED_EVENT, {
                  detail: { eventType: payload.eventType },
                })
              );
            }
          }
        )
        .subscribe();
    };

    void startOrdersRealtime();

    return () => {
      active = false;
      if (channel) {
        void db.removeChannel(channel);
      }
    };
  }, [store.id, refreshNewOrdersCount]);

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
          "id, name, slug, category, whatsapp, description, logo_url, cover_url, theme_color, announcement_text, announcement_enabled, announcement_starts_at, announcement_ends_at, announcement_show_countdown, working_hours, city, address, instagram_url, tiktok_url, facebook_url, country_code, currency, allow_repeat_orders_24h, status, status_reason, is_featured, featured_until, created_at, countries(name_ar, dial_code, timezone)"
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
      const [{ data: subRow }, { data: addonsData }, { data: freePlanRow }] =
        await Promise.all([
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
          db
            .from("plans")
            .select("max_products")
            .eq("code", "free")
            .maybeSingle(),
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
      });
    }
  }, []);

  const handleMerchantNotification = useCallback(
    (row: NotificationRow) => {
      if (row.type === "new_order") {
        void refreshNewOrdersCount();
        if (typeof window !== "undefined") {
          window.dispatchEvent(
            new CustomEvent(ORDERS_UPDATED_EVENT, {
              detail: { eventType: "INSERT" },
            })
          );
        }
      } else if (
        row.type === "deposit_approved" ||
        row.type === "deposit_rejected"
      ) {
        void refreshStore();
      }
    },
    [refreshNewOrdersCount, refreshStore]
  );

  return (
      <StoreContext.Provider
      value={{
        user,
        store,
        refreshStore,
        newOrdersCount,
        refreshNewOrdersCount,
        activeAnnouncement,
        refreshAnnouncement,
        dismissPlatformAnnouncement,
      }}
    >
      <AuthSessionGuard expectedUserId={user.id} />
      <NotificationsProvider
        userId={user.id}
        variant="merchant"
        onNewNotification={handleMerchantNotification}
      >
        {children}
      </NotificationsProvider>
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
