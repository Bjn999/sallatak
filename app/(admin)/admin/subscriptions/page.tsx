"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Clock,
  Crown,
  MessageCircle,
  PackagePlus,
  RefreshCw,
  Search,
  Settings2,
  X,
} from "lucide-react";
import { AdminShell } from "@/components/admin/admin-shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import ConfirmationModal from "@/components/ui/confirmation";
import {
  TablePagination,
  paginateItems,
} from "@/components/ui/table-pagination";
import { useToast } from "@/components/ui/toast";
import { createClient } from "@/lib/supabase/client";
import { triggerPushNotification } from "@/lib/push-client";
import { formatSubscriptionPlanLabel } from "@/lib/store-utils";
import { getErrorMessage } from "@/lib/utils";

type SubscriptionReportRow = {
  subscription_id: string | null;
  store_id: string;
  store_name: string;
  store_slug: string;
  store_status: string;
  store_whatsapp: string;
  owner_name: string;
  owner_email: string;
  plan_code: string;
  plan_name: string;
  plan_price_sar: number;
  subscription_status: string;
  starts_at: string | null;
  ends_at: string | null;
  is_expired: boolean;
  days_remaining: number | null;
  active_addon_slots: number;
  effective_limit: number;
  products_count: number;
};

type SubFilter =
  | "all"
  | "trial"
  | "free"
  | "basic"
  | "pro"
  | "expired"
  | "expiring";

function isRowTrialActive(r: SubscriptionReportRow): boolean {
  return (
    r.subscription_status === "trial" &&
    r.days_remaining !== null &&
    r.days_remaining > 0
  );
}

function isRowExpiringSoon(r: SubscriptionReportRow): boolean {
  if (r.plan_code === "free" || r.is_expired || r.days_remaining === null) {
    return false;
  }
  if (r.subscription_status === "trial" && r.days_remaining <= 0) {
    return false;
  }
  return r.days_remaining <= 14;
}

function formatDateAr(value: string | null) {
  if (!value) return "—";
  return new Date(value).toLocaleDateString("ar-YE", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function toDateInputValue(iso: string | null): string {
  if (iso) {
    const d = new Date(iso);
    if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  }
  const nextYear = new Date();
  nextYear.setFullYear(nextYear.getFullYear() + 1);
  return nextYear.toISOString().slice(0, 10);
}

function buildReminderWhatsappUrl(row: SubscriptionReportRow): string | null {
  const digits = (row.store_whatsapp || "").replace(/\D/g, "");
  if (!digits) return null;

  const ownerGreeting = row.owner_name ? `أهلاً ${row.owner_name}` : "مرحباً";
  const expiryText = formatDateAr(row.ends_at);

  const renewalPrice = row.plan_price_sar > 0 ? row.plan_price_sar : 100;
  let text = "";
  if (row.is_expired) {
    text = `${ownerGreeting}،\nنذكّركم بأن الاشتراك السنوي لمتجر "${row.store_name}" على منصة سلتك قد انتهى بتاريخ ${expiryText}.\nيرجى التجديد بقيمة ${renewalPrice} ر.س من إعدادات المتجر لإعادة تفعيل كامل الصلاحيات والحزم الإضافية تلقائياً.`;
  } else if (
    row.days_remaining !== null &&
    row.days_remaining <= 14 &&
    row.plan_code !== "free"
  ) {
    text = `${ownerGreeting}،\nنود تذكيركم بأن الاشتراك السنوي لمتجر "${row.store_name}" على منصة سلتك سينتهي خلال ${Math.max(
      0,
      row.days_remaining
    )} يوم (بتاريخ ${expiryText}).\nيمكنكم تجديد الاشتراك مبكراً بقيمة ${renewalPrice} ر.س لضمان استمرار عرض كافة منتجاتكم بدون انقطاع.`;
  } else {
    text = `${ownerGreeting}،\nنتواصل معكم من إدارة منصة سلتك بخصوص متجر "${row.store_name}". يسعدنا خدمتكم في أي وقت.`;
  }

  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

async function fetchSubscriptionsReport(): Promise<SubscriptionReportRow[]> {
  const db = createClient();
  const { data, error } = await db.rpc("get_admin_subscriptions_report");
  if (error) throw error;

  return ((data || []) as SubscriptionReportRow[]).map((row) => ({
    ...row,
    plan_price_sar: Number(row.plan_price_sar ?? 0),
    days_remaining:
      row.days_remaining === null || row.days_remaining === undefined
        ? null
        : Number(row.days_remaining),
    active_addon_slots: Number(row.active_addon_slots ?? 0),
    effective_limit: Number(row.effective_limit ?? 10),
    products_count: Number(row.products_count ?? 0),
  }));
}

function QuickSubEditModalBody({
  row,
  onClose,
  onSaved,
}: {
  row: SubscriptionReportRow;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const toast = useToast();
  const [planCode, setPlanCode] = useState(row.plan_code || "free");
  const [status, setStatus] = useState<"active" | "expired">(
    row.is_expired || row.subscription_status === "expired"
      ? "expired"
      : "active"
  );
  const [endsAt, setEndsAt] = useState(() => toDateInputValue(row.ends_at));
  const [saving, setSaving] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  function setOneYearFromToday() {
    const d = new Date();
    d.setFullYear(d.getFullYear() + 1);
    if (planCode === "free") {
      setPlanCode("pro_annual");
    }
    setStatus("active");
    setEndsAt(d.toISOString().slice(0, 10));
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setConfirmOpen(true);
  }

  async function executeSaveSubscription() {
    setSaving(true);
    try {
      const db = createClient();
      const effectiveStatus = planCode === "free" ? "active" : status;
      const endsIso =
        planCode === "free"
          ? null
          : endsAt
          ? new Date(`${endsAt}T23:59:59Z`).toISOString()
          : null;

      const { error } = await db.rpc("admin_manage_store_subscription", {
        p_store_id: row.store_id,
        p_plan_code: planCode,
        p_status: effectiveStatus,
        p_ends_at: endsIso,
      });

      if (error) throw error;
      triggerPushNotification({
        event: "admin_store_action",
        storeId: row.store_id,
        actionType: "subscription_updated",
        planCode,
      });
      toast.success(`تم تحديث اشتراك متجر "${row.store_name}" بنجاح.`);
      setConfirmOpen(false);
      await onSaved();
      onClose();
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, "تعذر تحديث الاشتراك."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-xs"
      dir="rtl"
    >
      <div className="w-full max-w-lg overflow-hidden rounded-3xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <div>
            <h2 className="text-lg font-black text-slate-900">
              تعديل اشتراك المتجر
            </h2>
            <p className="text-xs text-slate-500">{row.store_name}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
            aria-label="إغلاق"
          >
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-6">
          <div className="flex items-center justify-between rounded-2xl bg-emerald-50/70 p-3 text-xs">
            <span className="font-bold text-emerald-900">
              تمديد سريع لسنة كاملة من اليوم؟
            </span>
            <button
              type="button"
              onClick={setOneYearFromToday}
              className="rounded-xl bg-emerald-600 px-3 py-1.5 font-bold text-white hover:bg-emerald-700 transition cursor-pointer"
            >
              تفعيل سنة جديدة
            </button>
          </div>

          <label className="block text-xs font-bold text-slate-700">
            الباقة
            <select
              value={planCode}
              onChange={(e) => setPlanCode(e.target.value)}
              className="mt-1.5 h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-emerald-500"
            >
              <option value="free">الباقة المجانية</option>
              <option value="basic_annual">الباقة الأساسية (سنوية)</option>
              <option value="pro_annual">الباقة الاحترافية (سنوية)</option>
            </select>
          </label>

          {planCode !== "free" && (
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs font-bold text-slate-700">
                الحالة
                <select
                  value={status}
                  onChange={(e) =>
                    setStatus(e.target.value as "active" | "expired")
                  }
                  className="mt-1.5 h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-emerald-500"
                >
                  <option value="active">نشط</option>
                  <option value="expired">منتهي</option>
                </select>
              </label>

              <label className="block text-xs font-bold text-slate-700">
                تاريخ الانتهاء
                <input
                  type="date"
                  value={endsAt}
                  onChange={(e) => setEndsAt(e.target.value)}
                  className="mt-1.5 h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-emerald-500"
                  dir="ltr"
                />
              </label>
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={saving}
            >
              إلغاء
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "جارٍ الحفظ..." : "حفظ التعديل"}
            </Button>
          </div>
        </form>
      </div>

      <ConfirmationModal
        isOpen={confirmOpen}
        onClose={() => !saving && setConfirmOpen(false)}
        onConfirm={() => void executeSaveSubscription()}
        title="تأكيد تعديل اشتراك المتجر"
        description={`سيتم تحديث اشتراك متجر "${row.store_name}" إلى ${
          planCode === "free"
            ? "الباقة المجانية"
            : planCode === "basic_annual"
            ? "الباقة الأساسية (سنوية)"
            : "الباقة الاحترافية (سنوية)"
        }${
          planCode !== "free"
            ? `\nالحالة: ${status === "active" ? "نشط" : "منتهي"} • تاريخ الانتهاء: ${endsAt || "—"}`
            : ""
        }.`}
        confirmText="تأكيد التحديث"
        variant="warning"
        isLoading={saving}
      />
    </div>
  );
}

export default function AdminSubscriptionsPage() {
  const toast = useToast();
  const [rows, setRows] = useState<SubscriptionReportRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<SubFilter>("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [editingRow, setEditingRow] = useState<SubscriptionReportRow | null>(
    null
  );

  useEffect(() => {
    let active = true;
    fetchSubscriptionsReport()
      .then((list) => {
        if (active) setRows(list);
      })
      .catch((err: unknown) => {
        if (active) {
          toast.error(getErrorMessage(err, "تعذر تحميل تقرير الاشتراكات."));
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [toast]);

  async function reloadReport() {
    setRefreshing(true);
    try {
      const list = await fetchSubscriptionsReport();
      setRows(list);
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, "تعذر تحديث تقرير الاشتراكات."));
    } finally {
      setRefreshing(false);
    }
  }

  const metrics = useMemo(() => {
    const paidActive = rows.filter(
      (r) =>
        r.plan_code !== "free" &&
        r.subscription_status === "active" &&
        !r.is_expired
    ).length;
    const trialActive = rows.filter((r) => isRowTrialActive(r)).length;
    const expiringSoon = rows.filter((r) => isRowExpiringSoon(r)).length;
    const expired = rows.filter((r) => r.is_expired).length;
    const free = rows.filter(
      (r) =>
        r.plan_code === "free" ||
        (r.subscription_status === "trial" && !isRowTrialActive(r))
    ).length;
    const basic = rows.filter(
      (r) =>
        r.plan_code === "basic_annual" &&
        r.subscription_status === "active" &&
        !r.is_expired
    ).length;
    const pro = rows.filter(
      (r) =>
        r.plan_code === "pro_annual" &&
        r.subscription_status === "active" &&
        !r.is_expired
    ).length;
    const totalAddons = rows.reduce((sum, r) => sum + r.active_addon_slots, 0);

    return {
      all: rows.length,
      paidActive,
      trialActive,
      expiringSoon,
      expired,
      free,
      basic,
      pro,
      totalAddons,
    };
  }, [rows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (filter === "trial" && !isRowTrialActive(r)) return false;
      if (
        filter === "free" &&
        !(
          r.plan_code === "free" ||
          (r.subscription_status === "trial" && !isRowTrialActive(r))
        )
      ) {
        return false;
      }
      if (
        filter === "basic" &&
        !(
          r.plan_code === "basic_annual" &&
          r.subscription_status === "active" &&
          !r.is_expired
        )
      ) {
        return false;
      }
      if (
        filter === "pro" &&
        !(
          r.plan_code === "pro_annual" &&
          r.subscription_status === "active" &&
          !r.is_expired
        )
      ) {
        return false;
      }
      if (filter === "expiring" && !isRowExpiringSoon(r)) return false;
      if (filter === "expired" && !r.is_expired) return false;

      if (!q) return true;
      return (
        r.store_name.toLowerCase().includes(q) ||
        r.owner_name.toLowerCase().includes(q) ||
        r.owner_email.toLowerCase().includes(q) ||
        r.store_whatsapp.toLowerCase().includes(q)
      );
    });
  }, [rows, filter, search]);

  const { paginatedItems: paginatedRows, safePage } = useMemo(
    () => paginateItems(filtered, page, pageSize),
    [filtered, page, pageSize]
  );

  return (
    <AdminShell active="/admin/subscriptions">
      <div className="mx-auto max-w-7xl px-4 py-6 md:px-8 md:py-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-black text-slate-900">
              تقارير الاشتراكات والتذكير
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              متابعة صلاحية اشتراكات المتاجر، الاشتراكات المقتربة من الانتهاء، وإرسال تذكير التجديد مباشرة عبر واتساب.
            </p>
          </div>
          <button
            type="button"
            onClick={reloadReport}
            disabled={refreshing}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 transition cursor-pointer disabled:opacity-60"
          >
            <RefreshCw size={15} className={refreshing ? "animate-spin" : ""} />
            تحديث التقرير
          </button>
        </div>

        {/* بطاقات ملخص الاشتراكات */}
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card className="p-4">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold text-slate-500">مدفوعة نشطة</p>
              <Crown size={18} className="text-emerald-600" />
            </div>
            <p className="mt-2 text-2xl font-black text-emerald-700">
              {metrics.paidActive}
            </p>
          </Card>

          <Card
            className={`p-4 ${
              metrics.expiringSoon > 0 ? "border-amber-200 bg-amber-50/40" : ""
            }`}
          >
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold text-slate-500">
                تنتهي خلال 14 يوماً
              </p>
              <Clock size={18} className="text-amber-600" />
            </div>
            <p className="mt-2 text-2xl font-black text-amber-700">
              {metrics.expiringSoon}
            </p>
          </Card>

          <Card
            className={`p-4 ${
              metrics.expired > 0 ? "border-rose-200 bg-rose-50/40" : ""
            }`}
          >
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold text-slate-500">منتهية الصلاحية</p>
              <AlertTriangle size={18} className="text-rose-600" />
            </div>
            <p className="mt-2 text-2xl font-black text-rose-700">
              {metrics.expired}
            </p>
          </Card>

          <Card className="p-4">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold text-slate-500">
                حصص إضافية نشطة
              </p>
              <PackagePlus size={18} className="text-sky-600" />
            </div>
            <p className="mt-2 text-2xl font-black text-slate-900">
              +{metrics.totalAddons}{" "}
              <span className="text-xs font-bold text-slate-400">منتج</span>
            </p>
          </Card>
        </div>

        {/* البحث والفلاتر */}
        <div className="mt-6 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative w-full lg:max-w-sm">
            <Search
              size={16}
              className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ابحث باسم المتجر، المالك، أو رقم الواتساب..."
              className="h-10 w-full rounded-xl border border-slate-200 bg-white pr-10 pl-3 text-sm outline-emerald-500"
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ["all", `الكل (${metrics.all})`],
                ["trial", `التجربة المجانية (${metrics.trialActive})`],
                ["free", `الخطة المجانية (${metrics.free})`],
                ["basic", `الخطة الأساسية (${metrics.basic})`],
                ["pro", `الخطة الاحترافية (${metrics.pro})`],
                ["expired", `المنتهية (${metrics.expired})`],
                ["expiring", `تنتهي قريباً (${metrics.expiringSoon})`],
              ] as Array<[SubFilter, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setFilter((prev) =>
                    key !== "all" && prev === key ? "all" : key
                  );
                  setPage(1);
                }}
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

        {/* جدول تقارير الاشتراكات */}
        <Card className="mt-5 overflow-hidden">
          {loading ? (
            <div className="p-10 text-center text-sm font-bold text-slate-400">
              جارٍ تحميل تقارير الاشتراكات...
            </div>
          ) : filtered.length === 0 ? (
            <div className="py-14 text-center text-sm font-bold text-slate-400">
              لا توجد اشتراكات مطابقة للتصنيف المحدد.
            </div>
          ) : (
            <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-right text-sm">
                <thead className="border-b border-slate-100 bg-slate-50/80 text-xs font-bold text-slate-500">
                  <tr>
                    <th className="px-4 py-3">المتجر والمالك</th>
                    <th className="px-4 py-3">الباقة</th>
                    <th className="px-4 py-3">الاستهلاك والحزم</th>
                    <th className="px-4 py-3">الانتهاء / المتبقي</th>
                    <th className="px-4 py-3 text-left">الإجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginatedRows.map((row) => {
                    const waUrl = buildReminderWhatsappUrl(row);
                    const isExpiringSoon =
                      row.plan_code !== "free" &&
                      !row.is_expired &&
                      row.days_remaining !== null &&
                      row.days_remaining <= 14;

                    return (
                      <tr
                        key={row.store_id}
                        className="hover:bg-slate-50/70 transition-colors"
                      >
                        <td className="px-4 py-3">
                          <Link
                            href={`/admin/stores/${row.store_id}`}
                            className="font-black text-slate-900 hover:text-emerald-700 hover:underline transition"
                          >
                            {row.store_name}
                          </Link>
                          <p className="mt-0.5 text-[11px] text-slate-400">
                            {row.owner_name || "—"} •{" "}
                            <span dir="ltr">{row.store_whatsapp}</span>
                          </p>
                        </td>

                        <td className="px-4 py-3 text-xs whitespace-nowrap">
                          {row.subscription_status === "trial" ? (
                            <span
                              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-black ${
                                row.days_remaining !== null && row.days_remaining > 0
                                  ? "bg-sky-50 text-sky-700"
                                  : "bg-slate-100 text-slate-600"
                              }`}
                            >
                              <Crown size={12} />
                              {formatSubscriptionPlanLabel({
                                planCode: row.plan_code,
                                planName: row.plan_name,
                                subscriptionStatus: row.subscription_status,
                                isTrialActive:
                                  row.days_remaining !== null &&
                                  row.days_remaining > 0,
                                isExpired: row.is_expired,
                              })}
                            </span>
                          ) : (
                            <span
                              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-black ${
                                row.plan_code === "free"
                                  ? "bg-slate-100 text-slate-600"
                                  : row.is_expired
                                  ? "bg-rose-50 text-rose-700"
                                  : "bg-emerald-50 text-emerald-700"
                              }`}
                            >
                              {row.plan_code !== "free" && <Crown size={12} />}
                              {formatSubscriptionPlanLabel({
                                planCode: row.plan_code,
                                planName: row.plan_name,
                                subscriptionStatus: row.subscription_status,
                                isTrialActive: false,
                                isExpired: row.is_expired,
                              })}
                            </span>
                          )}
                        </td>

                        <td className="px-4 py-3 text-xs whitespace-nowrap">
                          <span className="font-black text-slate-800">
                            {row.products_count} / {row.effective_limit} منتج
                          </span>
                          {row.active_addon_slots > 0 && (
                            <span className="mr-1.5 rounded-md bg-sky-50 px-2 py-0.5 font-bold text-sky-700">
                              +{row.active_addon_slots}
                            </span>
                          )}
                        </td>

                        <td className="px-4 py-3 text-xs whitespace-nowrap">
                          {row.plan_code === "free" ? (
                            <span className="text-slate-400">مجاني دائم</span>
                          ) : row.is_expired ? (
                            <div>
                              <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 font-black text-rose-700">
                                منتهي
                              </span>
                              <p className="mt-0.5 text-[11px] text-slate-400">
                                انتهى {formatDateAr(row.ends_at)}
                              </p>
                            </div>
                          ) : (
                            <div>
                              <span
                                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-black ${
                                  isExpiringSoon
                                    ? "bg-amber-50 text-amber-700"
                                    : "bg-emerald-50 text-emerald-700"
                                }`}
                              >
                                متبقي {Math.max(0, row.days_remaining ?? 0)} يوم
                              </span>
                              <p className="mt-0.5 text-[11px] text-slate-400">
                                ينتهي {formatDateAr(row.ends_at)}
                              </p>
                            </div>
                          )}
                        </td>

                        <td className="px-4 py-3 text-left whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            {waUrl && (
                              <a
                                href={waUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                                  row.is_expired || isExpiringSoon
                                    ? "bg-emerald-600 text-white hover:bg-emerald-700"
                                    : "border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                                }`}
                              >
                                <MessageCircle size={14} />
                                {row.is_expired || isExpiringSoon
                                  ? "تذكير بالتجديد"
                                  : "واتساب"}
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={() => setEditingRow(row)}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-900 hover:text-white hover:border-slate-900 transition cursor-pointer"
                            >
                              <Settings2 size={14} />
                              تعديل
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <TablePagination
              totalItems={filtered.length}
              page={safePage}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
            />
            </>
          )}
        </Card>
      </div>

      {editingRow && (
        <QuickSubEditModalBody
          key={editingRow.store_id}
          row={editingRow}
          onClose={() => setEditingRow(null)}
          onSaved={reloadReport}
        />
      )}
    </AdminShell>
  );
}
