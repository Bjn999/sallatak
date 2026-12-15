"use client";

import { useCallback, useEffect, useState } from "react";
import { Bell, Megaphone, RefreshCw } from "lucide-react";
import { AdminShell } from "@/components/admin/admin-shell";
import {
  AnnouncementsManagerTab,
  type SimpleCountryOption,
} from "@/components/admin/AnnouncementsManagerTab";
import { CustomNotificationsTab } from "@/components/admin/CustomNotificationsTab";
import { Card } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast";
import { createClient } from "@/lib/supabase/client";
import type {
  AdminNotificationCampaignRow,
  AdminPlatformAnnouncementRow,
  BroadcastStoreOption,
} from "@/lib/broadcasts";
import { getErrorMessage } from "@/lib/utils";

type BroadcastTab = "announcements" | "notifications";

async function fetchBroadcastsBundle(): Promise<{
  announcements: AdminPlatformAnnouncementRow[];
  campaigns: AdminNotificationCampaignRow[];
  stores: BroadcastStoreOption[];
  countries: SimpleCountryOption[];
}> {
  const db = createClient();
  const [annRes, campRes, storesRes, countriesRes] = await Promise.all([
    db.rpc("admin_list_platform_announcements"),
    db.rpc("admin_list_notification_campaigns", { p_limit: 100 }),
    db.rpc("admin_get_broadcast_stores"),
    db
      .from("countries")
      .select("code, name_ar")
      .eq("is_active", true)
      .order("name_ar", { ascending: true }),
  ]);

  if (annRes.error) throw annRes.error;
  if (campRes.error) throw campRes.error;
  if (storesRes.error) throw storesRes.error;

  const announcements = Array.isArray(annRes.data)
    ? (annRes.data as AdminPlatformAnnouncementRow[]).map((a) => ({
        ...a,
        target_plan_codes: Array.isArray(a.target_plan_codes)
          ? a.target_plan_codes
          : [],
        target_country_codes: Array.isArray(a.target_country_codes)
          ? a.target_country_codes
          : [],
        target_store_ids: Array.isArray(a.target_store_ids)
          ? a.target_store_ids
          : [],
        dismissal_count: Number(a.dismissal_count ?? 0),
        priority: Number(a.priority ?? 0),
      }))
    : [];

  const campaigns = Array.isArray(campRes.data)
    ? (campRes.data as AdminNotificationCampaignRow[]).map((c) => ({
        ...c,
        recipient_count: Number(c.recipient_count ?? 0),
        read_count: Number(c.read_count ?? 0),
        push_sent_count: Number(c.push_sent_count ?? 0),
        push_failed_count: Number(c.push_failed_count ?? 0),
      }))
    : [];

  const stores = Array.isArray(storesRes.data)
    ? (storesRes.data as BroadcastStoreOption[])
    : [];

  const countries = Array.isArray(countriesRes.data)
    ? (countriesRes.data as SimpleCountryOption[])
    : [];

  return { announcements, campaigns, stores, countries };
}

export default function AdminBroadcastsPage() {
  const toast = useToast();
  const [activeTab, setActiveTab] = useState<BroadcastTab>("announcements");
  const [announcements, setAnnouncements] = useState<
    AdminPlatformAnnouncementRow[]
  >([]);
  const [campaigns, setCampaigns] = useState<AdminNotificationCampaignRow[]>(
    []
  );
  const [stores, setStores] = useState<BroadcastStoreOption[]>([]);
  const [countries, setCountries] = useState<SimpleCountryOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadData = useCallback(
    async (silent = false) => {
      if (!silent) setRefreshing(true);
      try {
        const bundle = await fetchBroadcastsBundle();
        setAnnouncements(bundle.announcements);
        setCampaigns(bundle.campaigns);
        setStores(bundle.stores);
        setCountries(bundle.countries);
      } catch (err: unknown) {
        toast.error(
          getErrorMessage(err, "تعذر تحميل بيانات الإعلانات والإشعارات.")
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [toast]
  );

  useEffect(() => {
    let active = true;
    fetchBroadcastsBundle()
      .then((bundle) => {
        if (!active) return;
        setAnnouncements(bundle.announcements);
        setCampaigns(bundle.campaigns);
        setStores(bundle.stores);
        setCountries(bundle.countries);
      })
      .catch((err: unknown) => {
        if (!active) return;
        toast.error(
          getErrorMessage(err, "تعذر تحميل بيانات الإعلانات والإشعارات.")
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [toast]);

  return (
    <AdminShell active="/admin/broadcasts">
      <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-8">
        {/* الترويسة */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-xl font-black text-slate-900 md:text-2xl">
              الإعلانات والإشعارات للمتاجر
            </h1>
            <p className="mt-1 text-xs leading-5 text-slate-500">
              إدارة شرائط العروض المجدولة أعلى لوحة التاجر، وإرسال إشعارات
              مخصصة لجميع المتاجر أو لشريحة أو لمتجر محدد.
            </p>
          </div>

          <button
            type="button"
            disabled={refreshing}
            onClick={() => void loadData(false)}
            className="inline-flex h-10 items-center justify-center gap-2 self-start rounded-xl border border-slate-200 bg-white px-4 text-xs font-bold text-slate-700 hover:bg-slate-50 transition cursor-pointer disabled:opacity-50"
          >
            <RefreshCw size={14} className={refreshing ? "animate-spin" : ""} />
            تحديث البيانات
          </button>
        </div>

        {/* التبويبات */}
        <div className="inline-flex rounded-2xl border border-slate-200 bg-white p-1.5 shadow-2xs">
          <button
            type="button"
            onClick={() => setActiveTab("announcements")}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-black transition cursor-pointer ${
              activeTab === "announcements"
                ? "bg-emerald-600 text-white shadow-xs"
                : "text-slate-600 hover:bg-slate-50"
            }`}
          >
            <Megaphone size={15} />
            <span>شرائط الإعلانات والعروض</span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
                activeTab === "announcements"
                  ? "bg-white/20 text-white"
                  : "bg-slate-100 text-slate-600"
              }`}
            >
              {announcements.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("notifications")}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-black transition cursor-pointer ${
              activeTab === "notifications"
                ? "bg-emerald-600 text-white shadow-xs"
                : "text-slate-600 hover:bg-slate-50"
            }`}
          >
            <Bell size={15} />
            <span>الإشعارات المخصصة</span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
                activeTab === "notifications"
                  ? "bg-white/20 text-white"
                  : "bg-slate-100 text-slate-600"
              }`}
            >
              {campaigns.length}
            </span>
          </button>
        </div>

        {/* المحتوى */}
        {loading ? (
          <div className="space-y-4">
            {[1, 2, 3].map((i) => (
              <Card key={i} className="h-28 animate-pulse bg-white/70 p-4" />
            ))}
          </div>
        ) : activeTab === "announcements" ? (
          <AnnouncementsManagerTab
            announcements={announcements}
            stores={stores}
            countries={countries}
            onReload={() => loadData(true)}
          />
        ) : (
          <CustomNotificationsTab
            campaigns={campaigns}
            stores={stores}
            countries={countries}
            onReload={() => loadData(true)}
          />
        )}
      </div>
    </AdminShell>
  );
}
