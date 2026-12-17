"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Ban,
  Crown,
  RefreshCw,
  Search,
  Settings2,
  Star,
  Store,
} from "lucide-react";
import { AdminShell } from "@/components/admin/admin-shell";
import { ADMIN_DATA_UPDATED_EVENT } from "@/components/admin/admin-context";
import {
  StoreManageModal,
  type AdminStoreRow,
} from "@/components/admin/StoreManageModal";
import { Card } from "@/components/ui/card";
import {
  TablePagination,
  paginateItems,
} from "@/components/ui/table-pagination";
import { useToast } from "@/components/ui/toast";
import { createClient } from "@/lib/supabase/client";
import { formatSubscriptionPlanLabel } from "@/lib/store-utils";
import { getErrorMessage } from "@/lib/utils";

type StoreFilter =
  | "all"
  | "active"
  | "suspended"
  | "paid"
  | "free"
  | "expired"
  | "featured";

function formatDateAr(value: string) {
  return new Date(value).toLocaleDateString("ar-YE", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

type AdminStoreListRow = AdminStoreRow & {
  is_trial_active: boolean;
};

async function fetchAdminStores(): Promise<AdminStoreListRow[]> {
  const db = createClient();
  const { data, error } = await db.rpc("get_admin_stores_list");
  if (error) throw error;

  const nowMs = Date.now();
  return ((data || []) as AdminStoreRow[]).map((row) => ({
    ...row,
    effective_limit: Number(row.effective_limit ?? 10),
    active_addon_slots: Number(row.active_addon_slots ?? 0),
    products_count: Number(row.products_count ?? 0),
    orders_count: Number(row.orders_count ?? 0),
    customers_count: Number(row.customers_count ?? 0),
    is_trial_active:
      row.subscription_status === "trial" &&
      Boolean(row.subscription_ends_at) &&
      new Date(row.subscription_ends_at as string).getTime() > nowMs,
  }));
}

export default function AdminStoresPage() {
  const toast = useToast();
  const [stores, setStores] = useState<AdminStoreListRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<StoreFilter>("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [selectedStoreId, setSelectedStoreId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchAdminStores()
      .then((list) => {
        if (!active) return;
        setStores(list);
      })
      .catch((err: unknown) => {
        if (!active) return;
        toast.error(getErrorMessage(err, "تعذر تحميل قائمة المتاجر."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    const handleLiveUpdate = (e: Event) => {
      const detail = (e as CustomEvent<{ type?: string }>).detail;
      if (detail?.type && detail.type !== "new_store") return;
      fetchAdminStores()
        .then((list) => {
          if (active) setStores(list);
        })
        .catch(() => {});
    };

    window.addEventListener(ADMIN_DATA_UPDATED_EVENT, handleLiveUpdate);

    return () => {
      active = false;
      window.removeEventListener(ADMIN_DATA_UPDATED_EVENT, handleLiveUpdate);
    };
  }, [toast]);

  async function reloadStores() {
    setRefreshing(true);
    try {
      const list = await fetchAdminStores();
      setStores(list);
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, "تعذر تحديث قائمة المتاجر."));
    } finally {
      setRefreshing(false);
    }
  }

  const counts = useMemo(() => {
    return {
      all: stores.length,
      active: stores.filter((s) => s.status === "active").length,
      suspended: stores.filter((s) => s.status !== "active").length,
      paid: stores.filter((s) => s.plan_code !== "free" && !s.is_expired).length,
      free: stores.filter((s) => s.plan_code === "free").length,
      expired: stores.filter((s) => s.is_expired).length,
      featured: stores.filter((s) =>
        s.is_featured_active !== undefined ? s.is_featured_active : s.is_featured
      ).length,
    };
  }, [stores]);

  const filteredStores = useMemo(() => {
    const q = search.trim().toLowerCase();
    return stores.filter((s) => {
      if (filter === "active" && s.status !== "active") return false;
      if (filter === "suspended" && s.status === "active") return false;
      if (filter === "paid" && (s.plan_code === "free" || s.is_expired))
        return false;
      if (filter === "free" && s.plan_code !== "free") return false;
      if (filter === "expired" && !s.is_expired) return false;
      if (
        filter === "featured" &&
        !(s.is_featured_active !== undefined
          ? s.is_featured_active
          : s.is_featured)
      )
        return false;

      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.slug.toLowerCase().includes(q) ||
        s.owner_name.toLowerCase().includes(q) ||
        s.owner_email.toLowerCase().includes(q) ||
        s.whatsapp.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q)
      );
    });
  }, [stores, filter, search]);

  const { paginatedItems: paginatedStores, safePage } = useMemo(
    () => paginateItems(filteredStores, page, pageSize),
    [filteredStores, page, pageSize]
  );

  const selectedStore = useMemo(
    () => stores.find((s) => s.id === selectedStoreId) ?? null,
    [stores, selectedStoreId]
  );

  return (
    <AdminShell active="/admin/stores">
      <div className="mx-auto max-w-7xl px-4 py-6 md:px-8 md:py-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-black text-slate-900">إدارة المتاجر</h1>
            <p className="mt-1 text-sm text-slate-500">
              متابعة حسابات المتاجر، التحكم بالاشتراكات وحزم المنتجات، تمييز المتاجر، أو إيقاف المخالف منها.
            </p>
          </div>
          <button
            type="button"
            onClick={reloadStores}
            disabled={refreshing}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 transition cursor-pointer disabled:opacity-60"
          >
            <RefreshCw size={15} className={refreshing ? "animate-spin" : ""} />
            تحديث المتاجر
          </button>
        </div>

        {/* شريط البحث والفلاتر */}
        <div className="mt-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative w-full lg:max-w-sm">
            <Search
              size={16}
              className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ابحث باسم المتجر، المالك، البريد، أو الواتساب..."
              className="h-10 w-full rounded-xl border border-slate-200 bg-white pr-10 pl-3 text-sm outline-emerald-500"
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ["all", `الكل (${counts.all})`],
                ["active", `نشط (${counts.active})`],
                ["suspended", `موقوف (${counts.suspended})`],
                ["paid", `مدفوع (${counts.paid})`],
                ["free", `مجاني (${counts.free})`],
                ["expired", `منتهي (${counts.expired})`],
                ["featured", `مميز (${counts.featured})`],
              ] as Array<[StoreFilter, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                  filter === key
                    ? "bg-slate-900 text-white"
                    : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* جدول مضغوط بصف واحد لكل متجر */}
        <Card className="mt-5 overflow-hidden">
          {loading ? (
            <div className="p-10 text-center text-sm font-bold text-slate-400">
              جارٍ تحميل المتاجر...
            </div>
          ) : filteredStores.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-14 text-slate-400">
              <Store size={36} className="text-slate-200" />
              <p className="text-sm font-bold">
                لا توجد متاجر مطابقة لمعايير البحث الحالية.
              </p>
            </div>
          ) : (
            <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-right text-sm">
                <thead className="border-b border-slate-100 bg-slate-50/80 text-xs font-bold text-slate-500">
                  <tr>
                    <th className="px-4 py-3">المتجر</th>
                    <th className="px-4 py-3">المالك</th>
                    <th className="px-4 py-3">الاشتراك والحد</th>
                    <th className="px-4 py-3">النشاط</th>
                    <th className="px-4 py-3">الحالة</th>
                    <th className="px-4 py-3 text-left">الإجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginatedStores.map((s) => (
                    <tr
                      key={s.id}
                      className="hover:bg-slate-50/70 transition-colors"
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5 font-black text-slate-900">
                          <span>{s.name}</span>
                          {(s.is_featured_active !== undefined
                            ? s.is_featured_active
                            : s.is_featured) && (
                            <Star
                              size={14}
                              className="shrink-0 text-sky-500"
                              fill="currentColor"
                            />
                          )}
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-400">
                          {s.category} • {formatDateAr(s.created_at)}
                        </p>
                      </td>

                      <td className="px-4 py-3 text-xs">
                        <p className="font-bold text-slate-800">
                          {s.owner_name || "—"}
                        </p>
                        <p className="text-[11px] text-slate-400" dir="ltr">
                          {s.owner_email || s.whatsapp}
                        </p>
                      </td>

                      <td className="px-4 py-3 text-xs">
                        <div className="flex items-center gap-1.5">
                          {s.subscription_status === "trial" ? (
                            <span
                              className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 font-black ${
                                s.is_trial_active
                                  ? "bg-sky-50 text-sky-700"
                                  : "bg-slate-100 text-slate-600"
                              }`}
                            >
                              <Crown size={12} />
                              {formatSubscriptionPlanLabel({
                                planCode: s.plan_code,
                                planName: s.plan_name,
                                subscriptionStatus: s.subscription_status,
                                isTrialActive: s.is_trial_active,
                                isExpired: s.is_expired,
                              })}
                            </span>
                          ) : s.plan_code !== "free" ? (
                            <span
                              className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 font-black ${
                                s.is_expired
                                  ? "bg-amber-50 text-amber-700"
                                  : s.plan_code === "basic_annual"
                                  ? "bg-sky-50 text-sky-700"
                                  : "bg-emerald-50 text-emerald-700"
                              }`}
                            >
                              <Crown size={12} />
                              {formatSubscriptionPlanLabel({
                                planCode: s.plan_code,
                                planName: s.plan_name,
                                subscriptionStatus: s.subscription_status,
                                isTrialActive: s.is_trial_active,
                                isExpired: s.is_expired,
                              })}
                            </span>
                          ) : (
                            <span className="rounded-lg bg-slate-100 px-2 py-0.5 font-bold text-slate-600">
                              الباقة المجانية
                            </span>
                          )}
                          {s.active_addon_slots > 0 && (
                            <span className="rounded-lg bg-sky-50 px-2 py-0.5 font-bold text-sky-700">
                              +{s.active_addon_slots}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-400">
                          الحد: {s.effective_limit} منتج
                          {s.subscription_ends_at
                            ? ` • ينتهي ${formatDateAr(s.subscription_ends_at)}`
                            : ""}
                        </p>
                      </td>

                      <td className="px-4 py-3 text-xs font-bold text-slate-700 whitespace-nowrap">
                        <span>{s.products_count} منتج</span>
                        <span className="mx-1.5 text-slate-300">•</span>
                        <span>{s.orders_count} طلب</span>
                      </td>

                      <td className="px-4 py-3 whitespace-nowrap">
                        {s.status === "active" ? (
                          <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-black text-emerald-700">
                            نشط
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-1 text-xs font-black text-rose-700">
                            <Ban size={12} /> موقوف
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-3 text-left whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setSelectedStoreId(s.id)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-900 hover:text-white hover:border-slate-900 transition cursor-pointer"
                        >
                          <Settings2 size={14} />
                          إدارة المتجر
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <TablePagination
              totalItems={filteredStores.length}
              page={safePage}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
            />
            </>
          )}
        </Card>
      </div>

      <StoreManageModal
        store={selectedStore}
        onClose={() => setSelectedStoreId(null)}
        onChanged={reloadStores}
      />
    </AdminShell>
  );
}
