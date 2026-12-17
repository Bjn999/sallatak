"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowRight,
  Ban,
  Bell,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Crown,
  ExternalLink,
  History,
  Lock,
  Mail,
  MapPin,
  MessageCircle,
  Package,
  PackagePlus,
  RefreshCw,
  Send,
  ShieldAlert,
  Star,
  Store,
  Trash2,
  User,
  Users,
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
import {
  NOTIFICATION_CATEGORY_META,
  sanitizeActionUrl,
  type CustomNotificationCategory,
} from "@/lib/broadcasts";
import {
  formatSubscriptionEndedReason,
  formatSubscriptionHistoryStatus,
  formatSubscriptionPlanLabel,
  formatSubscriptionSourceLabel,
} from "@/lib/store-utils";
import { getErrorMessage } from "@/lib/utils";

type StoreDetail = {
  id: string;
  name: string;
  slug: string;
  category: string;
  description: string | null;
  logo_url: string | null;
  whatsapp: string;
  currency: string;
  city: string | null;
  status: string;
  status_reason: string | null;
  is_featured: boolean;
  featured_until: string | null;
  is_featured_active: boolean;
  created_at: string;
  owner_id: string;
  owner_name: string;
  owner_email: string;
  subscription_id: string | null;
  plan_code: string;
  plan_name: string;
  subscription_status: string;
  subscription_source: string;
  subscription_starts_at: string | null;
  subscription_ends_at: string | null;
  is_trial_active: boolean;
  is_expired: boolean;
  effective_limit: number;
  active_addon_slots: number;
  products_count: number;
  orders_count: number;
  customers_count: number;
};

type SubscriptionHistoryRow = {
  id: string;
  plan_code: string;
  plan_name: string;
  plan_price_sar: number;
  status: string;
  source: string;
  ended_reason: string | null;
  note: string | null;
  starts_at: string;
  ends_at: string | null;
  closed_at: string | null;
  is_current: boolean;
  is_trial_active: boolean;
  is_expired: boolean;
  created_by_name: string;
  created_at: string;
};

type StoreAddonRow = {
  id: string;
  slots_added: number;
  price_sar: number;
  status: "active" | "expired" | "revoked";
  created_at: string;
};

function formatDateAr(value: string | null | undefined) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("ar-YE", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function toDateInputValue(iso: string | null): string {
  if (iso) {
    const d = new Date(iso);
    if (!Number.isNaN(d.getTime())) {
      return d.toISOString().slice(0, 10);
    }
  }
  const nextYear = new Date();
  nextYear.setFullYear(nextYear.getFullYear() + 1);
  return nextYear.toISOString().slice(0, 10);
}

function getToneClasses(tone: "emerald" | "sky" | "amber" | "rose" | "slate") {
  switch (tone) {
    case "emerald":
      return "bg-emerald-50 text-emerald-700 border-emerald-200";
    case "sky":
      return "bg-sky-50 text-sky-700 border-sky-200";
    case "amber":
      return "bg-amber-50 text-amber-700 border-amber-200";
    case "rose":
      return "bg-rose-50 text-rose-700 border-rose-200";
    default:
      return "bg-slate-100 text-slate-600 border-slate-200";
  }
}

async function fetchStorePageBundle(storeId: string): Promise<{
  store: StoreDetail | null;
  history: SubscriptionHistoryRow[];
  addons: StoreAddonRow[];
}> {
  const db = createClient();
  const [detailRes, historyRes, addonsRes] = await Promise.all([
    db.rpc("get_admin_store_detail", { p_store_id: storeId }),
    db.rpc("get_admin_store_subscriptions_history", { p_store_id: storeId }),
    db
      .from("store_product_addons")
      .select("id, slots_added, price_sar, status, created_at")
      .eq("store_id", storeId)
      .order("created_at", { ascending: false }),
  ]);

  if (detailRes.error) throw detailRes.error;
  if (historyRes.error) throw historyRes.error;
  if (addonsRes.error) throw addonsRes.error;

  const rawDetail = Array.isArray(detailRes.data)
    ? (detailRes.data[0] as StoreDetail | undefined)
    : (detailRes.data as StoreDetail | null);

  const store: StoreDetail | null = rawDetail
    ? {
        ...rawDetail,
        effective_limit: Number(rawDetail.effective_limit ?? 10),
        active_addon_slots: Number(rawDetail.active_addon_slots ?? 0),
        products_count: Number(rawDetail.products_count ?? 0),
        orders_count: Number(rawDetail.orders_count ?? 0),
        customers_count: Number(rawDetail.customers_count ?? 0),
      }
    : null;

  const history: SubscriptionHistoryRow[] = (
    (historyRes.data || []) as SubscriptionHistoryRow[]
  ).map((row) => ({
    ...row,
    plan_price_sar: Number(row.plan_price_sar ?? 0),
  }));

  const addons: StoreAddonRow[] = (addonsRes.data || []).map((row) => ({
    id: row.id,
    slots_added: Number(row.slots_added ?? 0),
    price_sar: Number(row.price_sar ?? 0),
    status: row.status as StoreAddonRow["status"],
    created_at: row.created_at,
  }));

  return { store, history, addons };
}

function SubscriptionChangeModal({
  store,
  onClose,
  onSaved,
}: {
  store: StoreDetail;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const toast = useToast();
  const [planCode, setPlanCode] = useState(store.plan_code || "free");
  const [subStatus, setSubStatus] = useState<"active" | "expired">(
    store.is_expired || store.subscription_status === "expired"
      ? "expired"
      : "active"
  );
  const [endsAtDate, setEndsAtDate] = useState(
    toDateInputValue(store.subscription_ends_at)
  );
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const currentLabel = formatSubscriptionPlanLabel({
    planCode: store.plan_code,
    planName: store.plan_name,
    subscriptionStatus: store.subscription_status,
    isTrialActive: store.is_trial_active,
    isExpired: store.is_expired,
  });

  function setOneYearFromToday() {
    const d = new Date();
    d.setFullYear(d.getFullYear() + 1);
    setPlanCode((prev) => (prev === "free" ? "pro_annual" : prev));
    setSubStatus("active");
    setEndsAtDate(d.toISOString().slice(0, 10));
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setConfirmOpen(true);
  }

  async function executeSave() {
    setSaving(true);
    try {
      const db = createClient();
      const effectiveStatus = planCode === "free" ? "active" : subStatus;
      const endsIso =
        planCode === "free"
          ? null
          : endsAtDate
          ? new Date(`${endsAtDate}T23:59:59Z`).toISOString()
          : null;

      const { error } = await db.rpc("admin_manage_store_subscription", {
        p_store_id: store.id,
        p_plan_code: planCode,
        p_status: effectiveStatus,
        p_ends_at: endsIso,
        p_note: note.trim() || null,
      });
      if (error) throw error;

      triggerPushNotification({
        event: "admin_store_action",
        storeId: store.id,
        actionType: "subscription_updated",
        planCode,
      });

      setConfirmOpen(false);
      await onSaved();
      toast.success("تم تحديث اشتراك المتجر وحفظه في السجل بنجاح.");
      onClose();
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, "تعذر تحديث الاشتراك."));
    } finally {
      setSaving(false);
    }
  }

  const targetPlanText =
    planCode === "free"
      ? "الباقة المجانية"
      : planCode === "basic_annual"
      ? "الباقة الأساسية السنوية"
      : "الباقة الاحترافية السنوية";

  const isExpiringSamePlan =
    planCode === store.plan_code &&
    planCode !== "free" &&
    subStatus === "expired";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-xs"
      dir="rtl"
    >
      <div className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <h3 className="text-base font-black text-slate-900">
              تغيير / تجديد اشتراك المتجر
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              {store.name} · الحالي: <b className="text-slate-700">{currentLabel}</b>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs">
            <span className="font-bold text-emerald-900">
              اختصار: تفعيل أو تجديد سنة جديدة من اليوم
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
              <option value="basic_annual">الباقة الأساسية السنوية</option>
              <option value="pro_annual">الباقة الاحترافية السنوية</option>
            </select>
          </label>

          {planCode !== "free" && (
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs font-bold text-slate-700">
                الحالة
                <select
                  value={subStatus}
                  onChange={(e) =>
                    setSubStatus(e.target.value as "active" | "expired")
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
                  value={endsAtDate}
                  onChange={(e) => setEndsAtDate(e.target.value)}
                  className="mt-1.5 h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-emerald-500"
                  dir="ltr"
                />
              </label>
            </div>
          )}

          <label className="block text-xs font-bold text-slate-700">
            ملاحظة إدارية (اختياري)
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={200}
              placeholder="مثال: تجديد سنوي نقدي أو إنهاء بطلب التاجر..."
              className="mt-1.5 h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-emerald-500"
            />
          </label>

          <p className="rounded-xl bg-slate-50 px-3 py-2 text-[11px] leading-relaxed text-slate-500">
            {isExpiringSamePlan
              ? "سيتم تحديث حالة الاشتراك الحالي إلى «منتهي» مباشرة بدون إنشاء سجل مكرر."
              : "سيتم إغلاق الاشتراك الحالي وأرشفته في سجل الاشتراكات للقراءة فقط، وإنشاء سجل اشتراك جديد بالباقة المحددة."}
          </p>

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
              {saving ? "جارٍ الحفظ..." : "حفظ الاشتراك"}
            </Button>
          </div>
        </form>
      </div>

      <ConfirmationModal
        isOpen={confirmOpen}
        onClose={() => !saving && setConfirmOpen(false)}
        onConfirm={() => void executeSave()}
        title="تأكيد تحديث اشتراك المتجر"
        description={`سيتم تحديث اشتراك متجر «${store.name}» إلى ${targetPlanText}${
          planCode !== "free"
            ? `\nالحالة: ${subStatus === "active" ? "نشط" : "منتهي"} • تاريخ الانتهاء: ${endsAtDate || "—"}`
            : ""
        }.`}
        confirmText="تأكيد التحديث"
        variant={subStatus === "expired" && planCode !== "free" ? "danger" : "info"}
        isLoading={saving}
      />
    </div>
  );
}

export default function AdminStoreDetailPage() {
  const params = useParams<{ id: string }>();
  const storeId = typeof params?.id === "string" ? params.id : "";
  const toast = useToast();

  const [store, setStore] = useState<StoreDetail | null>(null);
  const [history, setHistory] = useState<SubscriptionHistoryRow[]>([]);
  const [addons, setAddons] = useState<StoreAddonRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Pagination for subscription history table (descending: newest first)
  const [historyPage, setHistoryPage] = useState(1);
  const [historyPageSize, setHistoryPageSize] = useState(5);

  // Subscription change modal
  const [subModalOpen, setSubModalOpen] = useState(false);

  // Quick notification modal
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifCategory, setNotifCategory] =
    useState<CustomNotificationCategory>("admin_announcement");
  const [notifTitle, setNotifTitle] = useState("");
  const [notifBody, setNotifBody] = useState("");
  const [notifUrl, setNotifUrl] = useState("");
  const [notifPush, setNotifPush] = useState(true);

  // Operational controls
  const [featuredUntilDate, setFeaturedUntilDate] = useState("");
  const [suspendReason, setSuspendReason] = useState("");
  const [grantSlots, setGrantSlots] = useState("10");
  const [grantPrice, setGrantPrice] = useState("0");
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const [confirmAction, setConfirmAction] = useState<{
    title: string;
    description: string;
    confirmText: string;
    variant: "danger" | "warning" | "info" | "success";
    run: () => Promise<void>;
  } | null>(null);

  const applyBundle = useCallback(
    (bundle: {
      store: StoreDetail | null;
      history: SubscriptionHistoryRow[];
      addons: StoreAddonRow[];
    }) => {
      setStore(bundle.store);
      setHistory(bundle.history);
      setAddons(bundle.addons);
      if (bundle.store) {
        setFeaturedUntilDate(
          bundle.store.featured_until
            ? toDateInputValue(bundle.store.featured_until)
            : ""
        );
        setSuspendReason(bundle.store.status_reason || "");
      }
    },
    []
  );

  const loadData = useCallback(
    async (silent = true) => {
      if (!storeId) return;
      if (silent) setRefreshing(true);
      else setLoading(true);

      try {
        const bundle = await fetchStorePageBundle(storeId);
        applyBundle(bundle);
      } catch (err: unknown) {
        toast.error(getErrorMessage(err, "تعذر تحميل تفاصيل المتجر."));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [storeId, toast, applyBundle]
  );

  useEffect(() => {
    if (!storeId) return;
    let active = true;
    fetchStorePageBundle(storeId)
      .then((bundle) => {
        if (!active) return;
        applyBundle(bundle);
      })
      .catch((err: unknown) => {
        if (!active) return;
        toast.error(getErrorMessage(err, "تعذر تحميل تفاصيل المتجر."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [storeId, toast, applyBundle]);

  const { paginatedItems: paginatedHistory, safePage: safeHistoryPage } =
    useMemo(
      () => paginateItems(history, historyPage, historyPageSize),
      [history, historyPage, historyPageSize]
    );

  const cleanWhatsapp = (store?.whatsapp || "").replace(/\D/g, "");

  const currentPlanLabel = store
    ? formatSubscriptionPlanLabel({
        planCode: store.plan_code,
        planName: store.plan_name,
        subscriptionStatus: store.subscription_status,
        isTrialActive: store.is_trial_active,
        isExpired: store.is_expired,
      })
    : "";

  function addDaysIsoDate(days: number): string {
    const base =
      store?.featured_until &&
      new Date(store.featured_until).getTime() > Date.now()
        ? new Date(store.featured_until)
        : new Date();
    base.setDate(base.getDate() + days);
    return base.toISOString().slice(0, 10);
  }

  function handleSaveFeatured(nextFeatured: boolean, customDate?: string) {
    if (!store) return;
    setConfirmAction({
      title: nextFeatured ? "تأكيد منح التوثيق" : "تأكيد إلغاء التوثيق",
      description: nextFeatured
        ? `هل أنت متأكد من توثيق وتمييز متجر «${store.name}»؟ سيظهر بشارة «متجر موثّق ✓» في المنصة.`
        : `هل أنت متأكد من إلغاء توثيق وتمييز متجر «${store.name}»؟`,
      confirmText: nextFeatured ? "منح التوثيق" : "إلغاء التوثيق",
      variant: nextFeatured ? "success" : "danger",
      run: async () => {
        setBusyAction("featured");
        try {
          const db = createClient();
          const dateStr =
            customDate !== undefined ? customDate : featuredUntilDate;
          const untilIso =
            nextFeatured && dateStr
              ? new Date(`${dateStr}T23:59:59Z`).toISOString()
              : null;

          const { error } = await db.rpc("admin_toggle_store_featured", {
            p_store_id: store.id,
            p_featured: nextFeatured,
            p_featured_until: untilIso,
          });
          if (error) throw error;

          triggerPushNotification({
            event: "admin_store_action",
            storeId: store.id,
            actionType: nextFeatured
              ? "store_featured_granted"
              : "store_featured_revoked",
            featuredUntil: untilIso,
          });

          await loadData(true);
          toast.success(
            nextFeatured
              ? "تم توثيق وتمييز المتجر بنجاح."
              : "تم إلغاء توثيق وتمييز المتجر."
          );
        } catch (err: unknown) {
          toast.error(getErrorMessage(err, "تعذر تحديث حالة التوثيق."));
        } finally {
          setBusyAction(null);
        }
      },
    });
  }

  function handleSetStatus(nextStatus: "active" | "suspended") {
    if (!store) return;
    if (nextStatus === "suspended" && suspendReason.trim().length < 3) {
      toast.warning("يرجى كتابة سبب إيقاف المتجر بوضوح.");
      return;
    }
    const isSuspend = nextStatus === "suspended";
    setConfirmAction({
      title: isSuspend ? "تأكيد إيقاف المتجر" : "تأكيد إعادة التفعيل",
      description: isSuspend
        ? `سيتم إيقاف متجر «${store.name}» وإخفاء صفحته عن العملاء. هل تريد المتابعة؟`
        : `سيتم إعادة تفعيل متجر «${store.name}» وإظهاره للعملاء فوراً.`,
      confirmText: isSuspend ? "إيقاف المتجر" : "إعادة التفعيل",
      variant: isSuspend ? "danger" : "success",
      run: async () => {
        setBusyAction("status");
        try {
          const db = createClient();
          const { error } = await db.rpc("admin_set_store_status", {
            p_store_id: store.id,
            p_status: nextStatus,
            p_reason: isSuspend ? suspendReason.trim() : null,
          });
          if (error) throw error;
          await loadData(true);
          toast.success(
            isSuspend
              ? "تم إيقاف المتجر مؤقتاً وإخفاء صفحته عن العملاء."
              : "تمت إعادة تفعيل المتجر بنجاح."
          );
        } catch (err: unknown) {
          toast.error(getErrorMessage(err, "تعذر تغيير حالة المتجر."));
        } finally {
          setBusyAction(null);
        }
      },
    });
  }

  function handleGrantAddon(e: React.FormEvent) {
    e.preventDefault();
    if (!store) return;
    const slotsNum = parseInt(grantSlots, 10);
    if (!Number.isFinite(slotsNum) || slotsNum <= 0) {
      toast.warning("أدخل عدداً صحيحاً موجباً للمنتجات الإضافية.");
      return;
    }
    setConfirmAction({
      title: "تأكيد منح خانات إضافية",
      description: `هل تريد منح +${slotsNum} خانة منتجات إضافية لمتجر «${store.name}»؟`,
      confirmText: "منح الحزمة",
      variant: "success",
      run: async () => {
        setBusyAction("grant_addon");
        try {
          const db = createClient();
          const priceNum = parseFloat(grantPrice || "0");
          const { error } = await db.rpc("admin_grant_product_addon", {
            p_store_id: store.id,
            p_slots_added: slotsNum,
            p_price_sar: Number.isFinite(priceNum) && priceNum >= 0 ? priceNum : 0,
          });
          if (error) throw error;
          triggerPushNotification({
            event: "admin_store_action",
            storeId: store.id,
            actionType: "addon_granted",
            slotsAdded: slotsNum,
          });
          await loadData(true);
          toast.success(`تمت إضافة حزمة +${slotsNum} منتج للمتجر بنجاح.`);
        } catch (err: unknown) {
          toast.error(getErrorMessage(err, "تعذر منح الحزمة الإضافية."));
        } finally {
          setBusyAction(null);
        }
      },
    });
  }

  function handleRevokeAddon(addonId: string) {
    if (!store) return;
    setConfirmAction({
      title: "تأكيد إلغاء الحزمة الإضافية",
      description: `هل أنت متأكد من إلغاء هذه الحزمة الإضافية عن متجر «${store.name}»؟`,
      confirmText: "إلغاء الحزمة",
      variant: "danger",
      run: async () => {
        setBusyAction(`revoke_${addonId}`);
        try {
          const db = createClient();
          const { error } = await db.rpc("admin_revoke_product_addon", {
            p_addon_id: addonId,
          });
          if (error) throw error;
          triggerPushNotification({
            event: "admin_store_action",
            storeId: store.id,
            actionType: "addon_revoked",
          });
          await loadData(true);
          toast.success("تم إلغاء الحزمة الإضافية بنجاح.");
        } catch (err: unknown) {
          toast.error(getErrorMessage(err, "تعذر إلغاء الحزمة."));
        } finally {
          setBusyAction(null);
        }
      },
    });
  }

  async function handleSendQuickNotification(e: React.FormEvent) {
    e.preventDefault();
    if (!store) return;
    const cleanTitle = notifTitle.trim();
    const cleanBody = notifBody.trim();
    if (cleanTitle.length < 2 || cleanBody.length < 2) {
      toast.error("يرجى كتابة عنوان ونص الإشعار.");
      return;
    }
    if (notifUrl.trim() && !sanitizeActionUrl(notifUrl)) {
      toast.error("الرابط يجب أن يبدأ بـ / أو https://");
      return;
    }

    setBusyAction("quick_notification");
    try {
      const db = createClient();
      const { data, error } = await db.rpc("admin_send_custom_notification", {
        p_category: notifCategory,
        p_title: cleanTitle,
        p_body: cleanBody,
        p_url: sanitizeActionUrl(notifUrl) || null,
        p_target_type: "stores",
        p_store_ids: [store.id],
        p_plan_filter: "all",
        p_status_filter: "all",
        p_featured_filter: "all",
        p_country_code: "all",
        p_push_requested: notifPush,
        p_target_summary: `متجر ${store.name}`,
      });
      if (error) throw error;

      const campaignId = (data as { campaign_id?: string } | null)?.campaign_id;
      if (notifPush && campaignId) {
        void fetch("/api/admin/broadcasts/push", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ campaignId }),
          keepalive: true,
        }).catch(() => {});
      }

      toast.success(`تم إرسال الإشعار إلى متجر «${store.name}» بنجاح.`);
      setNotifTitle("");
      setNotifBody("");
      setNotifUrl("");
      setNotifOpen(false);
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, "تعذر إرسال الإشعار لهذا المتجر."));
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <AdminShell active="/admin/stores">
      <div className="mx-auto max-w-7xl px-4 py-6 md:px-8 md:py-8">
        {/* شريط التنقل العلوي */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/admin/stores"
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 transition"
          >
            <ArrowRight size={15} />
            العودة إلى قائمة المتاجر
          </Link>

          <button
            type="button"
            onClick={() => void loadData(true)}
            disabled={refreshing || loading}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 transition cursor-pointer disabled:opacity-60"
          >
            <RefreshCw size={15} className={refreshing ? "animate-spin" : ""} />
            تحديث البيانات
          </button>
        </div>

        {loading ? (
          <Card className="mt-6 p-14 text-center text-sm font-bold text-slate-400">
            جارٍ تحميل تفاصيل المتجر وسجل الاشتراكات...
          </Card>
        ) : !store ? (
          <Card className="mt-6 flex flex-col items-center justify-center gap-3 p-14 text-center">
            <Store size={40} className="text-slate-300" />
            <p className="text-base font-black text-slate-800">
              لم يتم العثور على هذا المتجر
            </p>
            <Link
              href="/admin/stores"
              className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
            >
              العودة للمتاجر
            </Link>
          </Card>
        ) : (
          <div className="mt-6 space-y-6">
            {/* بطاقة تفاصيل المتجر ومالكه */}
            <Card className="p-5 md:p-6">
              <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
                <div className="flex items-start gap-4">
                  <div className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-2xl border border-slate-200 bg-emerald-50 text-lg font-black text-emerald-700">
                    {store.logo_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={store.logo_url}
                        alt={store.name}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      store.name.slice(0, 1)
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h1 className="text-xl font-black text-slate-900 md:text-2xl">
                        {store.name}
                      </h1>
                      {store.is_featured_active && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2.5 py-0.5 text-xs font-black text-sky-700">
                          <Star size={12} fill="currentColor" />
                          متجر موثّق
                        </span>
                      )}
                      {store.status === "active" ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-black text-emerald-700">
                          <CheckCircle2 size={12} />
                          نشط
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-black text-rose-700">
                          <Ban size={12} />
                          موقوف
                        </span>
                      )}
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1.5 font-bold text-slate-700">
                        <Store size={13} className="text-slate-400" />
                        {store.category}
                      </span>
                      {store.city && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin size={13} className="text-slate-400" />
                          {store.city}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1">
                        <Calendar size={13} className="text-slate-400" />
                        انضم في {formatDateAr(store.created_at)}
                      </span>
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-bold text-slate-600" dir="ltr">
                        /store/{store.slug}
                      </span>
                    </div>

                    {store.description && (
                      <p className="mt-2.5 max-w-2xl text-xs leading-relaxed text-slate-600">
                        {store.description}
                      </p>
                    )}
                  </div>
                </div>

                {/* أزرار سريعة */}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Link
                    href={`/store/${store.slug}`}
                    target="_blank"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 transition"
                  >
                    <ExternalLink size={14} />
                    فتح المتجر
                  </Link>
                  {cleanWhatsapp && (
                    <a
                      href={`https://wa.me/${cleanWhatsapp}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-100 transition"
                    >
                      <MessageCircle size={14} />
                      واتساب التاجر
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => setNotifOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800 transition cursor-pointer"
                  >
                    <Bell size={14} />
                    إرسال إشعار
                  </button>
                </div>
              </div>

              {/* بيانات مالك المتجر */}
              <div className="mt-5 grid gap-3 rounded-2xl border border-slate-100 bg-slate-50/80 p-4 sm:grid-cols-3">
                <div className="flex items-center gap-2.5">
                  <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white text-slate-500 shadow-2xs">
                    <User size={16} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold text-slate-400">
                      مالك المتجر
                    </p>
                    <p className="truncate text-xs font-black text-slate-900">
                      {store.owner_name || "بدون اسم"}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2.5">
                  <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white text-slate-500 shadow-2xs">
                    <Mail size={16} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold text-slate-400">
                      البريد الإلكتروني
                    </p>
                    <p className="truncate text-xs font-bold text-slate-800" dir="ltr">
                      {store.owner_email || "—"}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2.5">
                  <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white text-emerald-600 shadow-2xs">
                    <MessageCircle size={16} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold text-slate-400">
                      رقم الواتساب · العملة
                    </p>
                    <p className="truncate text-xs font-bold text-slate-800">
                      <span dir="ltr">{store.whatsapp || "—"}</span> ·{" "}
                      <span className="font-black text-slate-600">
                        {store.currency}
                      </span>
                    </p>
                  </div>
                </div>
              </div>

              {store.status !== "active" && store.status_reason && (
                <div className="mt-4 flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
                  <ShieldAlert size={16} className="mt-0.5 shrink-0 text-rose-600" />
                  <div>
                    <p className="font-black">سبب إيقاف المتجر:</p>
                    <p className="mt-0.5">{store.status_reason}</p>
                  </div>
                </div>
              )}
            </Card>

            {/* الإحصائيات الأساسية */}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Card className="p-4">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold text-slate-500">
                    المنتجات والحد المسموح
                  </p>
                  <Package size={18} className="text-emerald-600" />
                </div>
                <div className="mt-2 flex items-baseline gap-2">
                  <p className="text-2xl font-black text-slate-900">
                    {store.products_count} / {store.effective_limit}
                  </p>
                  {store.active_addon_slots > 0 && (
                    <span className="rounded-md bg-sky-50 px-2 py-0.5 text-[11px] font-black text-sky-700">
                      +{store.active_addon_slots} إضافية
                    </span>
                  )}
                </div>
              </Card>

              <Card className="p-4">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold text-slate-500">إجمالي الطلبات</p>
                  <ClipboardList size={18} className="text-sky-600" />
                </div>
                <p className="mt-2 text-2xl font-black text-slate-900">
                  {store.orders_count}
                </p>
              </Card>

              <Card className="p-4">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold text-slate-500">العملاء</p>
                  <Users size={18} className="text-violet-600" />
                </div>
                <p className="mt-2 text-2xl font-black text-slate-900">
                  {store.customers_count}
                </p>
              </Card>

              <Card className="p-4">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold text-slate-500">
                    سجلات الاشتراك
                  </p>
                  <History size={18} className="text-amber-600" />
                </div>
                <p className="mt-2 text-2xl font-black text-slate-900">
                  {history.length}
                </p>
              </Card>
            </div>

            {/* قسم الاشتراكات وسجل الاشتراكات التاريخي */}
            <Card className="overflow-hidden">
              <div className="flex flex-col gap-4 border-b border-slate-100 p-5 md:flex-row md:items-center md:justify-between md:p-6">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Crown size={18} className="text-emerald-600" />
                    <h2 className="text-base font-black text-slate-900">
                      الاشتراك الحالي وسجل الاشتراكات
                    </h2>
                    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-500">
                      <Lock size={11} />
                      السجلات السابقة للقراءة فقط
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    الاشتراك الحالي:{" "}
                    <b className="text-slate-900">{currentPlanLabel}</b>
                    {store.subscription_starts_at
                      ? ` · بدأ ${formatDateAr(store.subscription_starts_at)}`
                      : ""}
                    {store.subscription_ends_at
                      ? ` · ينتهي ${formatDateAr(store.subscription_ends_at)}`
                      : store.plan_code === "free"
                      ? " · مجاني دائم"
                      : ""}
                  </p>
                </div>

                <Button
                  type="button"
                  onClick={() => setSubModalOpen(true)}
                  className="shrink-0"
                >
                  <Crown size={15} />
                  تغيير / تجديد الاشتراك
                </Button>
              </div>

              {history.length === 0 ? (
                <div className="p-10 text-center text-sm font-bold text-slate-400">
                  لا توجد سجلات اشتراك مسجلة لهذا المتجر حتى الآن.
                </div>
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[780px] text-right text-sm">
                      <thead className="border-b border-slate-100 bg-slate-50/80 text-xs font-bold text-slate-500">
                        <tr>
                          <th className="px-4 py-3">الباقة</th>
                          <th className="px-4 py-3">الحالة</th>
                          <th className="px-4 py-3">المصدر</th>
                          <th className="px-4 py-3">تاريخ البداية</th>
                          <th className="px-4 py-3">تاريخ الانتهاء / الإغلاق</th>
                          <th className="px-4 py-3">السبب / الملاحظات</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {paginatedHistory.map((item) => {
                          const statusBadge = formatSubscriptionHistoryStatus({
                            isCurrent: item.is_current,
                            status: item.status,
                            planCode: item.plan_code,
                            isTrialActive: item.is_trial_active,
                            isExpired: item.is_expired,
                            endedReason: item.ended_reason,
                          });
                          const planDisplay =
                            item.status === "trial" || item.source === "trial"
                              ? item.is_current
                                ? formatSubscriptionPlanLabel({
                                    planCode: item.plan_code,
                                    planName: item.plan_name,
                                    subscriptionStatus: "trial",
                                    isTrialActive: item.is_trial_active,
                                    isExpired: item.is_expired,
                                  })
                                : "تجربة مجانية (الاحترافية)"
                              : item.plan_name;
                          const reasonText = formatSubscriptionEndedReason(
                            item.ended_reason
                          );

                          return (
                            <tr
                              key={item.id}
                              className={
                                item.is_current
                                  ? "bg-emerald-50/35"
                                  : "hover:bg-slate-50/70 transition-colors"
                              }
                            >
                              <td className="px-4 py-3.5 text-xs">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-black text-slate-900">
                                    {planDisplay}
                                  </span>
                                  {item.is_current && (
                                    <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-black text-white">
                                      الحالي
                                    </span>
                                  )}
                                </div>
                              </td>

                              <td className="px-4 py-3.5 text-xs whitespace-nowrap">
                                <span
                                  className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-black ${getToneClasses(
                                    statusBadge.tone
                                  )}`}
                                >
                                  {statusBadge.label}
                                </span>
                              </td>

                              <td className="px-4 py-3.5 text-xs whitespace-nowrap">
                                <span className="rounded-lg bg-slate-100 px-2 py-0.5 font-bold text-slate-700">
                                  {formatSubscriptionSourceLabel(item.source)}
                                </span>
                                {item.created_by_name && (
                                  <p className="mt-1 text-[11px] text-slate-400">
                                    بواسطة: {item.created_by_name}
                                  </p>
                                )}
                              </td>

                              <td className="px-4 py-3.5 text-xs font-bold text-slate-700 whitespace-nowrap">
                                {formatDateAr(item.starts_at)}
                              </td>

                              <td className="px-4 py-3.5 text-xs whitespace-nowrap">
                                <p className="font-bold text-slate-700">
                                  {item.ends_at
                                    ? formatDateAr(item.ends_at)
                                    : item.plan_code === "free"
                                    ? "غير محدد (دائم)"
                                    : "—"}
                                </p>
                                {!item.is_current && item.closed_at && (
                                  <p className="mt-0.5 text-[11px] text-slate-400">
                                    أُغلق: {formatDateAr(item.closed_at)}
                                  </p>
                                )}
                              </td>

                              <td className="px-4 py-3.5 text-xs text-slate-600">
                                {reasonText && (
                                  <p className="font-bold text-slate-700">
                                    {reasonText}
                                  </p>
                                )}
                                {item.note && (
                                  <p className="mt-0.5 text-[11px] text-slate-500">
                                    {item.note}
                                  </p>
                                )}
                                {!reasonText && !item.note && (
                                  <span className="text-slate-400">—</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <TablePagination
                    totalItems={history.length}
                    page={safeHistoryPage}
                    pageSize={historyPageSize}
                    onPageChange={setHistoryPage}
                    onPageSizeChange={(nextSize) => {
                      setHistoryPageSize(nextSize);
                      setHistoryPage(1);
                    }}
                  />
                </>
              )}
            </Card>

            {/* الإدارة التشغيلية: الحزم الإضافية + التوثيق وحالة المتجر */}
            <div className="grid gap-6 lg:grid-cols-2">
              {/* الحصص الإضافية للمنتجات */}
              <Card className="p-5 md:p-6">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <PackagePlus size={18} className="text-sky-600" />
                    <h3 className="text-sm font-black text-slate-900">
                      الحصص الإضافية للمنتجات
                    </h3>
                  </div>
                  <span className="rounded-lg bg-sky-50 px-2.5 py-1 text-xs font-black text-sky-700">
                    النشط حالياً: +{store.active_addon_slots}
                  </span>
                </div>

                <form
                  onSubmit={handleGrantAddon}
                  className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3"
                >
                  <label className="block text-xs font-bold text-slate-700">
                    عدد المنتجات (+)
                    <input
                      type="number"
                      min={1}
                      value={grantSlots}
                      onChange={(e) => setGrantSlots(e.target.value)}
                      className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-emerald-500"
                      dir="ltr"
                    />
                  </label>

                  <label className="block text-xs font-bold text-slate-700">
                    المبلغ (ر.س)
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={grantPrice}
                      onChange={(e) => setGrantPrice(e.target.value)}
                      className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-emerald-500"
                      dir="ltr"
                    />
                  </label>

                  <div className="flex items-end">
                    <Button
                      type="submit"
                      disabled={busyAction === "grant_addon"}
                      className="h-10 w-full"
                    >
                      {busyAction === "grant_addon"
                        ? "جارٍ المنح..."
                        : "منح حزمة"}
                    </Button>
                  </div>
                </form>

                <div className="mt-4 space-y-2">
                  {addons.length === 0 ? (
                    <p className="rounded-xl bg-slate-50 p-4 text-center text-xs text-slate-400">
                      لا توجد حصص إضافية مضافة لهذا المتجر.
                    </p>
                  ) : (
                    addons.map((addon) => (
                      <div
                        key={addon.id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5 text-xs"
                      >
                        <div>
                          <span className="font-black text-slate-900">
                            +{addon.slots_added} منتج
                          </span>
                          <span className="mx-1.5 text-slate-300">•</span>
                          <span className="text-slate-500">
                            {formatDateAr(addon.created_at)}
                          </span>
                          {addon.price_sar > 0 && (
                            <span className="mr-1.5 text-slate-500">
                              ({addon.price_sar} ر.س)
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-black ${
                              addon.status === "active"
                                ? "bg-emerald-50 text-emerald-700"
                                : addon.status === "expired"
                                ? "bg-amber-50 text-amber-700"
                                : "bg-rose-50 text-rose-700"
                            }`}
                          >
                            {addon.status === "active"
                              ? "نشطة"
                              : addon.status === "expired"
                              ? "مجمّدة"
                              : "ملغاة"}
                          </span>
                          {addon.status === "active" && (
                            <button
                              type="button"
                              onClick={() => handleRevokeAddon(addon.id)}
                              disabled={busyAction === `revoke_${addon.id}`}
                              className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 transition cursor-pointer"
                              title="إلغاء الحزمة"
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </Card>

              {/* التوثيق والتمييز + حالة المتجر */}
              <div className="space-y-6">
                <Card className="p-5 md:p-6">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Star
                        size={18}
                        className="text-sky-500"
                        fill={store.is_featured_active ? "currentColor" : "none"}
                      />
                      <h3 className="text-sm font-black text-slate-900">
                        توثيق وتمييز المتجر
                      </h3>
                    </div>
                    {store.is_featured_active && (
                      <span className="text-xs font-bold text-sky-700">
                        {store.featured_until
                          ? `حتى ${formatDateAr(store.featured_until)}`
                          : "مفتوح"}
                      </span>
                    )}
                  </div>

                  <div className="mt-4 flex flex-wrap items-end gap-2.5">
                    <label className="min-w-[160px] flex-1 text-xs font-bold text-slate-700">
                      تاريخ انتهاء التوثيق (اختياري)
                      <input
                        type="date"
                        value={featuredUntilDate}
                        onChange={(e) => setFeaturedUntilDate(e.target.value)}
                        className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-emerald-500"
                        dir="ltr"
                      />
                    </label>
                    <Button
                      type="button"
                      disabled={busyAction === "featured"}
                      onClick={() => handleSaveFeatured(true)}
                      className="h-10"
                    >
                      حفظ التوثيق
                    </Button>
                    {store.is_featured_active && (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={busyAction === "featured"}
                        onClick={() => handleSaveFeatured(false)}
                        className="h-10 border-rose-200 text-rose-700 hover:bg-rose-50"
                      >
                        إلغاء التوثيق
                      </Button>
                    )}
                  </div>

                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busyAction === "featured"}
                      onClick={() => handleSaveFeatured(true, addDaysIsoDate(30))}
                      className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-bold text-sky-700 hover:bg-sky-100 transition cursor-pointer"
                    >
                      + 30 يوماً
                    </button>
                    <button
                      type="button"
                      disabled={busyAction === "featured"}
                      onClick={() => handleSaveFeatured(true, addDaysIsoDate(365))}
                      className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-bold text-sky-700 hover:bg-sky-100 transition cursor-pointer"
                    >
                      + سنة كاملة
                    </button>
                  </div>
                </Card>

                <Card className="p-5 md:p-6">
                  <div className="flex items-center gap-2">
                    <ShieldAlert
                      size={18}
                      className={
                        store.status === "active"
                          ? "text-amber-600"
                          : "text-rose-600"
                      }
                    />
                    <h3 className="text-sm font-black text-slate-900">
                      حالة المتجر التشغيلية
                    </h3>
                  </div>

                  {store.status === "active" ? (
                    <div className="mt-3 space-y-3">
                      <label className="block text-xs font-bold text-slate-700">
                        سبب الإيقاف (يظهر للتاجر عند الإيقاف)
                        <input
                          type="text"
                          value={suspendReason}
                          onChange={(e) => setSuspendReason(e.target.value)}
                          placeholder="مثال: مخالفة شروط المنصة أو طلب التاجر..."
                          className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-rose-500"
                        />
                      </label>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={busyAction === "status"}
                        onClick={() => handleSetStatus("suspended")}
                        className="border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100"
                      >
                        <Ban size={15} />
                        إيقاف المتجر مؤقتاً
                      </Button>
                    </div>
                  ) : (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                      <p className="text-xs text-slate-600">
                        المتجر موقوف حالياً ومخفي عن العملاء.
                      </p>
                      <Button
                        type="button"
                        disabled={busyAction === "status"}
                        onClick={() => handleSetStatus("active")}
                      >
                        <CheckCircle2 size={15} />
                        إعادة تفعيل المتجر
                      </Button>
                    </div>
                  )}
                </Card>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* مودال تغيير / تجديد الاشتراك */}
      {subModalOpen && store && (
        <SubscriptionChangeModal
          store={store}
          onClose={() => setSubModalOpen(false)}
          onSaved={() => loadData(true)}
        />
      )}

      {/* مودال إرسال إشعار مباشر للمتجر */}
      {notifOpen && store && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-xs"
          dir="rtl"
        >
          <div className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <h3 className="text-base font-black text-slate-900">
                  إرسال إشعار إلى «{store.name}»
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  يصل مباشرة داخل جرس إشعارات المتجر مع خيار التنبيه الفوري للجهاز.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNotifOpen(false)}
                className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form
              onSubmit={handleSendQuickNotification}
              className="mt-4 space-y-3.5"
            >
              <div className="flex flex-wrap gap-1.5">
                {(
                  Object.entries(NOTIFICATION_CATEGORY_META) as Array<
                    [CustomNotificationCategory, { label: string }]
                  >
                ).map(([value, meta]) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setNotifCategory(value)}
                    className={`rounded-xl px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                      notifCategory === value
                        ? "bg-slate-900 text-white"
                        : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    {meta.label}
                  </button>
                ))}
              </div>

              <label className="block text-xs font-bold text-slate-700">
                عنوان الإشعار *
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={notifTitle}
                  onChange={(e) => setNotifTitle(e.target.value)}
                  placeholder="مثال: عرض تجديد خاص لمتجرك"
                  className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-emerald-500"
                />
              </label>

              <label className="block text-xs font-bold text-slate-700">
                نص الإشعار *
                <textarea
                  required
                  rows={3}
                  maxLength={1000}
                  value={notifBody}
                  onChange={(e) => setNotifBody(e.target.value)}
                  placeholder="اكتب الرسالة التي ستظهر للتاجر..."
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm outline-emerald-500"
                />
              </label>

              <label className="block text-xs font-bold text-slate-700">
                رابط اختياري (داخلي أو خارجي)
                <input
                  type="text"
                  value={notifUrl}
                  onChange={(e) => setNotifUrl(e.target.value)}
                  placeholder="/dashboard/settings?tab=subscription"
                  className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-emerald-500"
                  dir="ltr"
                />
              </label>

              <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2.5 cursor-pointer">
                <div>
                  <p className="text-xs font-black text-slate-800">
                    إرسال تنبيه فوري للجهاز (Push) أيضاً
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {notifPush
                      ? "سيصل للجرس + ينبّه هاتف التاجر في الخلفية"
                      : "إرسال هادئ داخل جرس التطبيق فقط"}
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={notifPush}
                  onChange={(e) => setNotifPush(e.target.checked)}
                  className="h-4 w-4 accent-emerald-600"
                />
              </label>

              <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 pt-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setNotifOpen(false)}
                >
                  إلغاء
                </Button>
                <Button
                  type="submit"
                  disabled={busyAction === "quick_notification"}
                >
                  <Send size={14} />
                  {busyAction === "quick_notification"
                    ? "جارٍ الإرسال..."
                    : "إرسال الإشعار"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* نافذة التأكيد العامة للعمليات التشغيلية */}
      <ConfirmationModal
        isOpen={Boolean(confirmAction)}
        onClose={() => !busyAction && setConfirmAction(null)}
        onConfirm={() => {
          if (!confirmAction) return;
          const fn = confirmAction.run;
          setConfirmAction(null);
          void fn();
        }}
        title={confirmAction?.title || ""}
        description={confirmAction?.description || ""}
        confirmText={confirmAction?.confirmText || "تأكيد"}
        variant={confirmAction?.variant || "info"}
        isLoading={Boolean(busyAction)}
      />
    </AdminShell>
  );
}
