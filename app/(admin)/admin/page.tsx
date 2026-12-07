"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  Clock,
  Coins,
  Crown,
  Mail,
  Package,
  ReceiptText,
  RefreshCw,
  ShoppingCart,
  Store,
} from "lucide-react";
import { AdminShell } from "@/components/admin/admin-shell";
import { useAdmin } from "@/components/admin/admin-context";
import { Card } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast";
import { createClient } from "@/lib/supabase/client";
import { getErrorMessage } from "@/lib/utils";

type AdminStats = {
  total_stores: number;
  active_stores: number;
  suspended_stores: number;
  paid_stores: number;
  expired_stores: number;
  pending_deposits: number;
  new_messages: number;
  approved_revenue_sar: number;
  total_products: number;
  total_orders: number;
};

type PendingDepositPreview = {
  id: string;
  request_type: "plan_upgrade" | "extra_slots";
  amount: number;
  requested_extra_slots: number;
  sender_name: string | null;
  created_at: string;
  store_name: string;
};

type ExpiringSubscriptionRow = {
  id: string;
  ends_at: string;
  store_name: string;
  store_slug: string;
  plan_name: string;
};

type NewMessagePreview = {
  id: string;
  name: string;
  subject: string | null;
  message: string;
  created_at: string;
};

type OverviewPayload = {
  stats: AdminStats;
  pendingDeposits: PendingDepositPreview[];
  expiringSubs: ExpiringSubscriptionRow[];
  newMessages: NewMessagePreview[];
};

function formatDateAr(value: string) {
  return new Date(value).toLocaleDateString("ar-YE", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function daysRemaining(endsAt: string) {
  const diff = new Date(endsAt).getTime() - Date.now();
  return Math.max(0, Math.ceil(diff / (1000 * 60 * 60 * 24)));
}

async function fetchOverviewData(): Promise<OverviewPayload> {
  const db = createClient();
  const nowIso = new Date().toISOString();
  const in14DaysIso = new Date(
    Date.now() + 14 * 24 * 60 * 60 * 1000
  ).toISOString();

  const [
    { data: statsData, error: statsError },
    { data: depositsData },
    { data: expiringData },
    { data: messagesData },
  ] = await Promise.all([
    db.rpc("get_admin_dashboard_stats"),
    db
      .from("deposit_requests")
      .select(
        "id, request_type, amount, requested_extra_slots, sender_name, created_at, stores(name)"
      )
      .eq("status", "pending")
      .order("created_at", { ascending: true })
      .limit(5),
    db
      .from("store_subscriptions")
      .select("id, ends_at, stores(name, slug), plans(name, code)")
      .eq("is_current", true)
      .eq("status", "active")
      .not("ends_at", "is", null)
      .gte("ends_at", nowIso)
      .lte("ends_at", in14DaysIso)
      .order("ends_at", { ascending: true })
      .limit(6),
    db
      .from("contact_messages")
      .select("id, name, subject, message, created_at")
      .eq("status", "new")
      .order("created_at", { ascending: false })
      .limit(5),
  ]);

  if (statsError) throw statsError;

  const rawStats = (statsData || {}) as Partial<AdminStats>;
  const stats: AdminStats = {
    total_stores: Number(rawStats.total_stores ?? 0),
    active_stores: Number(rawStats.active_stores ?? 0),
    suspended_stores: Number(rawStats.suspended_stores ?? 0),
    paid_stores: Number(rawStats.paid_stores ?? 0),
    expired_stores: Number(rawStats.expired_stores ?? 0),
    pending_deposits: Number(rawStats.pending_deposits ?? 0),
    new_messages: Number(rawStats.new_messages ?? 0),
    approved_revenue_sar: Number(rawStats.approved_revenue_sar ?? 0),
    total_products: Number(rawStats.total_products ?? 0),
    total_orders: Number(rawStats.total_orders ?? 0),
  };

  type RawDep = {
    id: string;
    request_type: "plan_upgrade" | "extra_slots";
    amount: number | string;
    requested_extra_slots: number | null;
    sender_name: string | null;
    created_at: string;
    stores: { name?: string | null } | Array<{ name?: string | null }> | null;
  };

  const pendingDeposits: PendingDepositPreview[] = ((depositsData || []) as RawDep[]).map(
    (d) => {
      const storeObj = Array.isArray(d.stores) ? d.stores[0] : d.stores;
      return {
        id: d.id,
        request_type: d.request_type,
        amount: Number(d.amount ?? 0),
        requested_extra_slots: Number(d.requested_extra_slots ?? 0),
        sender_name: d.sender_name,
        created_at: d.created_at,
        store_name: storeObj?.name || "متجر غير معروف",
      };
    }
  );

  type RawSub = {
    id: string;
    ends_at: string;
    stores:
      | { name?: string | null; slug?: string | null }
      | Array<{ name?: string | null; slug?: string | null }>
      | null;
    plans:
      | { name?: string | null; code?: string | null }
      | Array<{ name?: string | null; code?: string | null }>
      | null;
  };

  const expiringSubs: ExpiringSubscriptionRow[] = ((expiringData || []) as RawSub[])
    .filter((row) => {
      const p = Array.isArray(row.plans) ? row.plans[0] : row.plans;
      return p?.code !== "free";
    })
    .map((row) => {
      const s = Array.isArray(row.stores) ? row.stores[0] : row.stores;
      const p = Array.isArray(row.plans) ? row.plans[0] : row.plans;
      return {
        id: row.id,
        ends_at: row.ends_at,
        store_name: s?.name || "متجر",
        store_slug: s?.slug || "",
        plan_name: p?.name || "الباقة السنوية",
      };
    });

  const newMessages: NewMessagePreview[] = (messagesData || []) as NewMessagePreview[];

  return { stats, pendingDeposits, expiringSubs, newMessages };
}

export default function AdminOverviewPage() {
  const { refreshBadges } = useAdmin();
  const toast = useToast();
  const [data, setData] = useState<OverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    let active = true;
    fetchOverviewData()
      .then((res) => {
        if (!active) return;
        setData(res);
      })
      .catch((err: unknown) => {
        if (!active) return;
        toast.error(getErrorMessage(err, "تعذر تحميل إحصائيات النظام."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [toast]);

  async function handleRefresh() {
    setRefreshing(true);
    try {
      const [res] = await Promise.all([fetchOverviewData(), refreshBadges()]);
      setData(res);
      toast.success("تم تحديث إحصائيات المنصة.");
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, "تعذر تحديث البيانات."));
    } finally {
      setRefreshing(false);
    }
  }

  const stats = data?.stats;

  return (
    <AdminShell active="/admin">
      <div className="mx-auto max-w-7xl px-4 py-6 md:px-8 md:py-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-black text-slate-900">ملخص المنصة</h1>
            <p className="mt-1 text-sm text-slate-500">
              نظرة شاملة على المتاجر، الاشتراكات، طلبات الإيداع، ورسائل التواصل في سلتك.
            </p>
          </div>
          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 transition cursor-pointer disabled:opacity-60"
          >
            <RefreshCw size={15} className={refreshing ? "animate-spin" : ""} />
            تحديث الأرقام
          </button>
        </div>

        {loading ? (
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="h-32 animate-pulse rounded-2xl border border-slate-100 bg-white p-5"
              />
            ))}
          </div>
        ) : stats ? (
          <>
            {/* بطاقات المؤشرات الرئيسية */}
            <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Card className="p-5">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-xs font-bold text-slate-500">إجمالي المتاجر</p>
                    <p className="mt-2 text-3xl font-black text-slate-900">
                      {stats.total_stores}
                    </p>
                  </div>
                  <span className="grid h-11 w-11 place-items-center rounded-xl bg-slate-100 text-slate-700">
                    <Store size={21} />
                  </span>
                </div>
                <div className="mt-3 flex items-center gap-3 text-xs font-bold">
                  <span className="text-emerald-600">{stats.active_stores} نشط</span>
                  <span className="text-slate-300">•</span>
                  <span
                    className={
                      stats.suspended_stores > 0 ? "text-rose-600" : "text-slate-400"
                    }
                  >
                    {stats.suspended_stores} موقوف
                  </span>
                </div>
              </Card>

              <Card className="p-5">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-xs font-bold text-slate-500">
                      الاشتراكات المدفوعة النشطة
                    </p>
                    <p className="mt-2 text-3xl font-black text-emerald-700">
                      {stats.paid_stores}
                    </p>
                  </div>
                  <span className="grid h-11 w-11 place-items-center rounded-xl bg-emerald-50 text-emerald-600">
                    <Crown size={21} />
                  </span>
                </div>
                <div className="mt-3 flex items-center gap-2 text-xs font-bold">
                  <span
                    className={
                      stats.expired_stores > 0 ? "text-amber-600" : "text-slate-400"
                    }
                  >
                    {stats.expired_stores} اشتراك منتهي الصلاحية
                  </span>
                </div>
              </Card>

              <Card
                className={`p-5 ${
                  stats.pending_deposits > 0 ? "border-rose-200 bg-rose-50/40" : ""
                }`}
              >
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-xs font-bold text-slate-500">
                      طلبات إيداع بانتظار المراجعة
                    </p>
                    <p
                      className={`mt-2 text-3xl font-black ${
                        stats.pending_deposits > 0 ? "text-rose-600" : "text-slate-900"
                      }`}
                    >
                      {stats.pending_deposits}
                    </p>
                  </div>
                  <span
                    className={`grid h-11 w-11 place-items-center rounded-xl ${
                      stats.pending_deposits > 0
                        ? "bg-rose-100 text-rose-600"
                        : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    <ReceiptText size={21} />
                  </span>
                </div>
                <Link
                  href="/admin/deposits"
                  className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-emerald-700 hover:underline"
                >
                  مراجعة طلبات الإيداع <ArrowLeft size={13} />
                </Link>
              </Card>

              <Card className="p-5">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-xs font-bold text-slate-500">
                      إجمالي الإيرادات المعتمدة
                    </p>
                    <p className="mt-2 text-3xl font-black text-slate-900">
                      {stats.approved_revenue_sar.toLocaleString("en-US")}{" "}
                      <span className="text-base font-bold text-emerald-600">ر.س</span>
                    </p>
                  </div>
                  <span className="grid h-11 w-11 place-items-center rounded-xl bg-amber-50 text-amber-600">
                    <Coins size={21} />
                  </span>
                </div>
                <p className="mt-3 text-[11px] font-bold text-slate-400">
                  أو ما يعادله بالعملة المحلية (من السندات المعتمدة)
                </p>
              </Card>

              <Card className="p-5">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-xs font-bold text-slate-500">
                      رسائل التواصل الجديدة
                    </p>
                    <p className="mt-2 text-3xl font-black text-slate-900">
                      {stats.new_messages}
                    </p>
                  </div>
                  <span className="grid h-11 w-11 place-items-center rounded-xl bg-sky-50 text-sky-600">
                    <Mail size={21} />
                  </span>
                </div>
                <Link
                  href="/admin/messages"
                  className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-emerald-700 hover:underline"
                >
                  فتح صندوق الرسائل <ArrowLeft size={13} />
                </Link>
              </Card>

              <Card className="p-5">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-xs font-bold text-slate-500">نشاط المنصة</p>
                    <div className="mt-2 flex items-baseline gap-4">
                      <div>
                        <span className="text-2xl font-black text-slate-900">
                          {stats.total_products}
                        </span>
                        <span className="mr-1 text-xs font-bold text-slate-500">
                          منتج
                        </span>
                      </div>
                      <span className="text-slate-300">|</span>
                      <div>
                        <span className="text-2xl font-black text-slate-900">
                          {stats.total_orders}
                        </span>
                        <span className="mr-1 text-xs font-bold text-slate-500">
                          طلب
                        </span>
                      </div>
                    </div>
                  </div>
                  <span className="grid h-11 w-11 place-items-center rounded-xl bg-violet-50 text-violet-600">
                    <ShoppingCart size={21} />
                  </span>
                </div>
                <p className="mt-3 flex items-center gap-1.5 text-xs font-bold text-slate-400">
                  <Package size={13} /> إجمالي المنتجات والطلبات عبر كل المتاجر
                </p>
              </Card>
            </div>

            {/* قوائم المتابعة السريعة */}
            <div className="mt-7 grid gap-5 lg:grid-cols-2">
              {/* أحدث طلبات الإيداع المعلقة */}
              <Card className="p-5">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2">
                    <ReceiptText size={18} className="text-rose-600" />
                    <h2 className="font-black text-slate-900">
                      سندات بانتظار الاعتماد
                    </h2>
                  </div>
                  <Link
                    href="/admin/deposits"
                    className="text-xs font-bold text-emerald-700 hover:underline"
                  >
                    عرض الكل ←
                  </Link>
                </div>

                {data && data.pendingDeposits.length > 0 ? (
                  <div className="mt-3 divide-y divide-slate-100">
                    {data.pendingDeposits.map((dep) => (
                      <div
                        key={dep.id}
                        className="flex items-center justify-between gap-3 py-3 text-sm"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-bold text-slate-900">
                            {dep.store_name}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {dep.request_type === "plan_upgrade"
                              ? "ترقية / تجديد الباقة السنوية"
                              : `حزمة +${dep.requested_extra_slots} منتج إضافي`}
                            {dep.sender_name ? ` • ${dep.sender_name}` : ""}
                          </p>
                        </div>
                        <div className="shrink-0 text-left">
                          <p className="font-black text-emerald-700">
                            {dep.amount} ر.س
                          </p>
                          <p className="text-[11px] text-slate-400">
                            {formatDateAr(dep.created_at)}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="py-10 text-center text-sm text-slate-400">
                    لا توجد طلبات إيداع معلّقة حالياً.
                  </p>
                )}
              </Card>

              {/* اشتراكات تقترب من الانتهاء */}
              <Card className="p-5">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2">
                    <Clock size={18} className="text-amber-600" />
                    <h2 className="font-black text-slate-900">
                      اشتراكات تنتهي خلال 14 يوماً
                    </h2>
                  </div>
                  <Link
                    href="/admin/subscriptions"
                    className="text-xs font-bold text-emerald-700 hover:underline"
                  >
                    تقارير الاشتراكات ←
                  </Link>
                </div>

                {data && data.expiringSubs.length > 0 ? (
                  <div className="mt-3 divide-y divide-slate-100">
                    {data.expiringSubs.map((sub) => (
                      <div
                        key={sub.id}
                        className="flex items-center justify-between gap-3 py-3 text-sm"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-bold text-slate-900">
                            {sub.store_name}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {sub.plan_name} • ينتهي {formatDateAr(sub.ends_at)}
                          </p>
                        </div>
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-black text-amber-700">
                          <AlertTriangle size={12} />
                          متبقي {daysRemaining(sub.ends_at)} يوم
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="py-10 text-center text-sm text-slate-400">
                    لا توجد اشتراكات مدفوعة تقترب من الانتهاء خلال أسبوعين.
                  </p>
                )}
              </Card>

              {/* أحدث رسائل تواصل معنا */}
              <Card className="p-5 lg:col-span-2">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2">
                    <Mail size={18} className="text-sky-600" />
                    <h2 className="font-black text-slate-900">
                      أحدث رسائل تواصل معنا (جديدة)
                    </h2>
                  </div>
                  <Link
                    href="/admin/messages"
                    className="text-xs font-bold text-emerald-700 hover:underline"
                  >
                    عرض جميع الرسائل ←
                  </Link>
                </div>

                {data && data.newMessages.length > 0 ? (
                  <div className="mt-3 divide-y divide-slate-100">
                    {data.newMessages.map((msg) => (
                      <div
                        key={msg.id}
                        className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-slate-900">
                              {msg.name}
                            </span>
                            {msg.subject && (
                              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600">
                                {msg.subject}
                              </span>
                            )}
                          </div>
                          <p className="mt-1 truncate text-xs text-slate-500">
                            {msg.message}
                          </p>
                        </div>
                        <span className="text-xs text-slate-400">
                          {formatDateAr(msg.created_at)}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="py-8 text-center text-sm text-slate-400">
                    لا توجد رسائل جديدة غير مقروءة حالياً.
                  </p>
                )}
              </Card>
            </div>
          </>
        ) : null}
      </div>
    </AdminShell>
  );
}
