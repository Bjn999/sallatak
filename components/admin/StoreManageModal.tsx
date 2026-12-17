"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  BadgeCheck,
  Ban,
  Bell,
  CheckCircle2,
  Crown,
  ExternalLink,
  MessageCircle,
  Package,
  Plus,
  Send,
  ShoppingCart,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import ConfirmationModal from "@/components/ui/confirmation";
import { useToast } from "@/components/ui/toast";
import { createClient } from "@/lib/supabase/client";
import { triggerPushNotification } from "@/lib/push-client";
import {
  NOTIFICATION_CATEGORY_META,
  sanitizeActionUrl,
  type CustomNotificationCategory,
} from "@/lib/broadcasts";
import {
  formatSubscriptionPlanLabel,
  isStoreFeaturedActive,
} from "@/lib/store-utils";
import { getErrorMessage } from "@/lib/utils";

export type AdminStoreRow = {
  id: string;
  name: string;
  slug: string;
  category: string;
  whatsapp: string;
  currency: string;
  status: "active" | "suspended" | "inactive";
  status_reason: string | null;
  is_featured: boolean;
  featured_until?: string | null;
  is_featured_active?: boolean;
  created_at: string;
  owner_id: string;
  owner_name: string;
  owner_email: string;
  plan_code: string;
  plan_name: string;
  subscription_status: string;
  subscription_ends_at: string | null;
  is_trial_active?: boolean;
  is_expired: boolean;
  effective_limit: number;
  active_addon_slots: number;
  products_count: number;
  orders_count: number;
  customers_count: number;
};

type StoreAddonRow = {
  id: string;
  slots_added: number;
  price_sar: number;
  status: "active" | "expired" | "revoked";
  created_at: string;
};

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

function formatDateAr(value: string) {
  return new Date(value).toLocaleDateString("ar-YE", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

async function fetchStoreAddons(storeId: string): Promise<StoreAddonRow[]> {
  const db = createClient();
  const { data, error } = await db
    .from("store_product_addons")
    .select("id, slots_added, price_sar, status, created_at")
    .eq("store_id", storeId)
    .order("created_at", { ascending: false });

  if (error) throw error;
  return (data || []).map((row) => ({
    id: row.id,
    slots_added: Number(row.slots_added ?? 0),
    price_sar: Number(row.price_sar ?? 0),
    status: row.status as StoreAddonRow["status"],
    created_at: row.created_at,
  }));
}

function StoreManageModalBody({
  store,
  onClose,
  onChanged,
}: {
  store: AdminStoreRow;
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const toast = useToast();
  const [suspendReason, setSuspendReason] = useState(store.status_reason || "");
  const [planCode, setPlanCode] = useState(store.plan_code || "free");
  const [subStatus, setSubStatus] = useState<"active" | "expired">(
    store.is_expired || store.subscription_status === "expired"
      ? "expired"
      : "active"
  );
  const [endsAtDate, setEndsAtDate] = useState(() =>
    toDateInputValue(store.subscription_ends_at)
  );

  const [addons, setAddons] = useState<StoreAddonRow[]>([]);
  const [loadingAddons, setLoadingAddons] = useState(true);
  const [grantSlots, setGrantSlots] = useState("10");
  const [grantPrice, setGrantPrice] = useState("0");
  const [featuredUntilDate, setFeaturedUntilDate] = useState(() =>
    store.featured_until
      ? new Date(store.featured_until).toISOString().slice(0, 10)
      : ""
  );

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [quickNotifOpen, setQuickNotifOpen] = useState(false);
  const [quickNotifCategory, setQuickNotifCategory] =
    useState<CustomNotificationCategory>("admin_announcement");
  const [quickNotifTitle, setQuickNotifTitle] = useState("");
  const [quickNotifBody, setQuickNotifBody] = useState("");
  const [quickNotifUrl, setQuickNotifUrl] = useState("");
  const [quickNotifPush, setQuickNotifPush] = useState(true);
  const [confirmAction, setConfirmAction] = useState<
    | null
    | {
        title: string;
        description: string;
        confirmText: string;
        variant: "success" | "warning" | "info" | "danger";
        run: () => Promise<void>;
      }
  >(null);
  const [mountedNowMs] = useState(() => Date.now());
  const isFeaturedActive =
    store.is_featured_active !== undefined
      ? store.is_featured_active
      : isStoreFeaturedActive(store.is_featured, store.featured_until);
  const isTrialActive =
    store.is_trial_active !== undefined
      ? store.is_trial_active
      : store.subscription_status === "trial" &&
        Boolean(store.subscription_ends_at) &&
        new Date(store.subscription_ends_at as string).getTime() > mountedNowMs;
  const currentPlanLabel = formatSubscriptionPlanLabel({
    planCode: store.plan_code,
    planName: store.plan_name,
    subscriptionStatus: store.subscription_status,
    isTrialActive,
    isExpired: store.is_expired,
  });

  useEffect(() => {
    let active = true;
    fetchStoreAddons(store.id)
      .then((list) => {
        if (active) setAddons(list);
      })
      .catch(() => {
        // عرض قائمة فارغة بهدوء
      })
      .finally(() => {
        if (active) setLoadingAddons(false);
      });

    return () => {
      active = false;
    };
  }, [store.id]);

  function handleSaveFeatured(nextFeatured: boolean, customDate?: string) {
    setConfirmAction({
      title: nextFeatured ? "تأكيد منح التوثيق" : "تأكيد إلغاء التوثيق",
      description: nextFeatured
        ? `هل أنت متأكد من توثيق وتمييز متجر «${store.name}»؟ سيظهر بشارة «متجر موثّق ✓» في المنصة.`
        : `هل أنت متأكد من إلغاء توثيق وتمييز متجر «${store.name}»؟`,
      confirmText: nextFeatured ? "منح التوثيق" : "إلغاء التوثيق",
      variant: nextFeatured ? "success" : "danger",
      run: async () => {
        await executeSaveFeatured(nextFeatured, customDate);
      },
    });
  }

  async function executeSaveFeatured(
    nextFeatured: boolean,
    customDate?: string
  ) {
    setBusyAction("featured");
    try {
      const db = createClient();
      const dateStr = customDate !== undefined ? customDate : featuredUntilDate;
      const untilIso =
        nextFeatured && dateStr
          ? new Date(`${dateStr}T23:59:59Z`).toISOString()
          : null;

      const { error: rpcErr } = await db.rpc("admin_toggle_store_featured", {
        p_store_id: store.id,
        p_featured: nextFeatured,
        p_featured_until: untilIso,
      });
      if (rpcErr) throw rpcErr;
      triggerPushNotification({
        event: "admin_store_action",
        storeId: store.id,
        actionType: nextFeatured
          ? "store_featured_granted"
          : "store_featured_revoked",
        featuredUntil: untilIso,
      });
      if (!nextFeatured) {
        setFeaturedUntilDate("");
      } else if (customDate !== undefined) {
        setFeaturedUntilDate(customDate);
      }
      await onChanged();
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
  }

  function addDaysIsoDate(days: number): string {
    const base =
      store.featured_until && new Date(store.featured_until).getTime() > Date.now()
        ? new Date(store.featured_until)
        : new Date();
    base.setDate(base.getDate() + days);
    return base.toISOString().slice(0, 10);
  }

  function handleSetStatus(nextStatus: "active" | "suspended") {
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
        await executeSetStatus(nextStatus);
      },
    });
  }

  async function executeSetStatus(nextStatus: "active" | "suspended") {
    setBusyAction("status");
    try {
      const db = createClient();
      const { error: rpcErr } = await db.rpc("admin_set_store_status", {
        p_store_id: store.id,
        p_status: nextStatus,
        p_reason: nextStatus === "suspended" ? suspendReason.trim() : null,
      });
      if (rpcErr) throw rpcErr;

      await onChanged();
      toast.success(
        nextStatus === "suspended"
          ? "تم إيقاف المتجر مؤقتاً وإخفاء صفحته عن العملاء."
          : "تمت إعادة تفعيل المتجر بنجاح."
      );
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, "تعذر تغيير حالة المتجر."));
    } finally {
      setBusyAction(null);
    }
  }

  function handleSaveSubscription(e: React.FormEvent) {
    e.preventDefault();
    setConfirmAction({
      title: "تأكيد تعديل اشتراك المتجر",
      description: `هل تريد تحديث اشتراك متجر «${store.name}» إلى الباقة المحددة الآن؟`,
      confirmText: "حفظ التعديل",
      variant: "info",
      run: async () => {
        await executeSaveSubscription();
      },
    });
  }

  async function executeSaveSubscription() {
    setBusyAction("subscription");
    try {
      const db = createClient();
      const effectiveStatus = planCode === "free" ? "active" : subStatus;
      const endsIso =
        planCode === "free"
          ? null
          : endsAtDate
          ? new Date(`${endsAtDate}T23:59:59Z`).toISOString()
          : null;

      const { error: rpcErr } = await db.rpc(
        "admin_manage_store_subscription",
        {
          p_store_id: store.id,
          p_plan_code: planCode,
          p_status: effectiveStatus,
          p_ends_at: endsIso,
        }
      );
      if (rpcErr) throw rpcErr;
      triggerPushNotification({
        event: "admin_store_action",
        storeId: store.id,
        actionType: "subscription_updated",
        planCode,
      });

      const [updatedAddons] = await Promise.all([
        fetchStoreAddons(store.id),
        onChanged(),
      ]);
      setAddons(updatedAddons);
      toast.success("تم تحديث اشتراك المتجر بنجاح.");
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, "تعذر تحديث الاشتراك."));
    } finally {
      setBusyAction(null);
    }
  }

  function handleGrantAddon(e: React.FormEvent) {
    e.preventDefault();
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
        await executeGrantAddon();
      },
    });
  }

  async function executeGrantAddon() {
    const slotsNum = parseInt(grantSlots, 10);
    const priceNum = parseFloat(grantPrice || "0");
    setBusyAction("grant_addon");
    try {
      const db = createClient();
      const { error: rpcErr } = await db.rpc("admin_grant_product_addon", {
        p_store_id: store.id,
        p_slots_added: slotsNum,
        p_price_sar: Number.isFinite(priceNum) && priceNum >= 0 ? priceNum : 0,
      });
      if (rpcErr) throw rpcErr;
      triggerPushNotification({
        event: "admin_store_action",
        storeId: store.id,
        actionType: "addon_granted",
        slotsAdded: slotsNum,
      });

      const [updatedAddons] = await Promise.all([
        fetchStoreAddons(store.id),
        onChanged(),
      ]);
      setAddons(updatedAddons);
      toast.success(`تمت إضافة حزمة +${slotsNum} منتج للمتجر بنجاح.`);
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, "تعذر منح الحزمة الإضافية."));
    } finally {
      setBusyAction(null);
    }
  }

  function handleRevokeAddon(addonId: string) {
    setConfirmAction({
      title: "تأكيد إلغاء الحزمة الإضافية",
      description: `هل أنت متأكد من إلغاء هذه الحزمة الإضافية عن متجر «${store.name}»؟`,
      confirmText: "إلغاء الحزمة",
      variant: "danger",
      run: async () => {
        await executeRevokeAddon(addonId);
      },
    });
  }

  async function executeRevokeAddon(addonId: string) {
    setBusyAction(`revoke_${addonId}`);
    try {
      const db = createClient();
      const { error: rpcErr } = await db.rpc("admin_revoke_product_addon", {
        p_addon_id: addonId,
      });
      if (rpcErr) throw rpcErr;
      triggerPushNotification({
        event: "admin_store_action",
        storeId: store.id,
        actionType: "addon_revoked",
      });

      const [updatedAddons] = await Promise.all([
        fetchStoreAddons(store.id),
        onChanged(),
      ]);
      setAddons(updatedAddons);
      toast.success("تم إلغاء الحزمة الإضافية بنجاح.");
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, "تعذر إلغاء الحزمة."));
    } finally {
      setBusyAction(null);
    }
  }

  const cleanWhatsapp = (store.whatsapp || "").replace(/\D/g, "");

  const handleSendQuickNotification = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = quickNotifTitle.trim();
    const cleanBody = quickNotifBody.trim();
    if (cleanTitle.length < 2 || cleanBody.length < 2) {
      toast.error("يرجى كتابة عنوان ونص الإشعار.");
      return;
    }
    if (quickNotifUrl.trim() && !sanitizeActionUrl(quickNotifUrl)) {
      toast.error("الرابط يجب أن يبدأ بـ / أو https://");
      return;
    }

    setBusyAction("quick_notification");
    try {
      const db = createClient();
      const { data, error } = await db.rpc("admin_send_custom_notification", {
        p_category: quickNotifCategory,
        p_title: cleanTitle,
        p_body: cleanBody,
        p_url: sanitizeActionUrl(quickNotifUrl) || null,
        p_target_type: "stores",
        p_store_ids: [store.id],
        p_plan_filter: "all",
        p_status_filter: "all",
        p_featured_filter: "all",
        p_country_code: "all",
        p_push_requested: quickNotifPush,
        p_target_summary: `متجر ${store.name}`,
      });
      if (error) throw error;

      const campaignId = (data as { campaign_id?: string } | null)?.campaign_id;
      if (quickNotifPush && campaignId) {
        void fetch("/api/admin/broadcasts/push", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ campaignId }),
          keepalive: true,
        }).catch(() => {});
      }

      toast.success(`تم إرسال الإشعار إلى متجر «${store.name}» بنجاح.`);
      setQuickNotifTitle("");
      setQuickNotifBody("");
      setQuickNotifUrl("");
      setQuickNotifOpen(false);
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, "تعذر إرسال الإشعار لهذا المتجر."));
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-3 backdrop-blur-xs md:p-6"
      dir="rtl"
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl">
        {/* رأس النافذة */}
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 md:px-6">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-lg font-black text-slate-900">{store.name}</h2>
            {store.status === "active" ? (
              <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-black text-emerald-700">
                نشط
              </span>
            ) : (
              <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-black text-rose-700">
                موقوف
              </span>
            )}
            {isFeaturedActive && (
              <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2.5 py-0.5 text-xs font-black text-sky-700">
                <BadgeCheck size={13} /> موثّق ومميز
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busyAction !== null}
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
            aria-label="إغلاق"
          >
            <X size={20} />
          </button>
        </div>

        {/* محتوى بعمودين */}
        <div className="grid flex-1 gap-6 overflow-y-auto p-5 md:grid-cols-2 md:p-6">
          {/* العمود الأيمن: بيانات المتجر، التمييز، وحزم المنتجات الإضافية */}
          <div className="space-y-5">
            <div className="rounded-2xl border border-slate-100 bg-slate-50 p-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold text-slate-400">
                    {store.category} • العملة: {store.currency}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    تاريخ الإنشاء: {formatDateAr(store.created_at)}
                  </p>
                </div>
                <Link
                  href={`/store/${store.slug}`}
                  target="_blank"
                  className="inline-flex items-center gap-1 rounded-xl bg-white px-3 py-1.5 text-xs font-bold text-emerald-700 ring-1 ring-slate-200 hover:bg-emerald-50"
                >
                  زيارة المتجر <ExternalLink size={13} />
                </Link>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-200/70 pt-3 text-xs">
                <div>
                  <p className="text-slate-400">صاحب المتجر</p>
                  <p className="mt-0.5 font-bold text-slate-800">
                    {store.owner_name || "غير مسجل"}
                  </p>
                </div>
                <div>
                  <p className="text-slate-400">البريد الإلكتروني</p>
                  <p className="mt-0.5 truncate font-bold text-slate-800" dir="ltr">
                    {store.owner_email || "—"}
                  </p>
                </div>
                <div className="col-span-2 flex items-center justify-between">
                  <div>
                    <p className="text-slate-400">رقم الواتساب</p>
                    <p className="mt-0.5 font-bold text-slate-800" dir="ltr">
                      {store.whatsapp}
                    </p>
                  </div>
                  {cleanWhatsapp && (
                    <a
                      href={`https://wa.me/${cleanWhatsapp}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-100"
                    >
                      <MessageCircle size={14} /> تواصل واتساب
                    </a>
                  )}
                </div>
              </div>

              {/* إحصائيات سريعة */}
              <div className="mt-4 grid grid-cols-3 gap-2 border-t border-slate-200/70 pt-3 text-center">
                <div className="rounded-xl bg-white p-2.5 ring-1 ring-slate-100">
                  <Package size={15} className="mx-auto text-emerald-600" />
                  <p className="mt-1 text-sm font-black text-slate-900">
                    {store.products_count} / {store.effective_limit}
                  </p>
                  <p className="text-[10px] font-bold text-slate-400">المنتجات</p>
                </div>
                <div className="rounded-xl bg-white p-2.5 ring-1 ring-slate-100">
                  <ShoppingCart size={15} className="mx-auto text-sky-600" />
                  <p className="mt-1 text-sm font-black text-slate-900">
                    {store.orders_count}
                  </p>
                  <p className="text-[10px] font-bold text-slate-400">الطلبات</p>
                </div>
                <div className="rounded-xl bg-white p-2.5 ring-1 ring-slate-100">
                  <Users size={15} className="mx-auto text-violet-600" />
                  <p className="mt-1 text-sm font-black text-slate-900">
                    {store.customers_count}
                  </p>
                  <p className="text-[10px] font-bold text-slate-400">العملاء</p>
                </div>
              </div>
            </div>

            {/* توثيق وتمييز المتجر */}
            <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="flex items-center gap-1.5 text-sm font-black text-slate-900">
                    <BadgeCheck size={17} className="text-sky-600" />
                    توثيق وتمييز المتجر
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    يمنح شارة «متجر موثّق ✓» ويعرض المتجر في شريط المتاجر الموثّقة
                    بالصفحة الرئيسية.
                  </p>
                  {isFeaturedActive && (
                    <p className="mt-1 text-[11px] font-bold text-sky-700">
                      {store.featured_until
                        ? `سارٍ حتى: ${formatDateAr(store.featured_until)}`
                        : "مُفعّل بشكل مفتوح (بدون تاريخ انتهاء)"}
                    </p>
                  )}
                </div>

                {isFeaturedActive && (
                  <button
                    type="button"
                    onClick={() => handleSaveFeatured(false)}
                    disabled={busyAction !== null}
                    className="shrink-0 rounded-xl bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100 transition cursor-pointer"
                  >
                    إلغاء التوثيق
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-end gap-2 rounded-xl bg-slate-50 p-3">
                <label className="flex-1 min-w-[140px] text-[11px] font-bold text-slate-600">
                  تاريخ انتهاء التوثيق (اتركه فارغاً للتفعيل الدائم)
                  <input
                    type="date"
                    value={featuredUntilDate}
                    onChange={(e) => setFeaturedUntilDate(e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-bold outline-emerald-500"
                    dir="ltr"
                  />
                </label>

                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => setFeaturedUntilDate(addDaysIsoDate(30))}
                  className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  +30 يوم
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => setFeaturedUntilDate(addDaysIsoDate(365))}
                  className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  +سنة
                </button>

                <Button
                  type="button"
                  size="sm"
                  disabled={busyAction !== null}
                  onClick={() => handleSaveFeatured(true)}
                >
                  {busyAction === "featured"
                    ? "جارٍ الحفظ..."
                    : isFeaturedActive
                    ? "تحديث التوثيق"
                    : "توثيق المتجر"}
                </Button>
              </div>
            </div>

            {/* حزم المنتجات الإضافية */}
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-black text-slate-900">
                  حزم المنتجات الإضافية
                </h3>
                <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-black text-emerald-700">
                  +{store.active_addon_slots} نشطة
                </span>
              </div>

              <form
                onSubmit={handleGrantAddon}
                className="mt-3 flex flex-wrap items-end gap-2 rounded-xl bg-slate-50 p-3"
              >
                <label className="flex-1 min-w-[90px] text-[11px] font-bold text-slate-600">
                  عدد المنتجات
                  <input
                    type="number"
                    min={1}
                    value={grantSlots}
                    onChange={(e) => setGrantSlots(e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-bold outline-emerald-500"
                  />
                </label>
                <label className="flex-1 min-w-[90px] text-[11px] font-bold text-slate-600">
                  السعر (ر.س)
                  <input
                    type="number"
                    min={0}
                    step="0.5"
                    value={grantPrice}
                    onChange={(e) => setGrantPrice(e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-bold outline-emerald-500"
                  />
                </label>
                <Button
                  type="submit"
                  size="sm"
                  disabled={busyAction !== null}
                  className="h-9"
                >
                  <Plus size={14} />
                  {busyAction === "grant_addon" ? "إضافة..." : "منح حزمة"}
                </Button>
              </form>

              <div className="mt-3 max-h-40 space-y-2 overflow-y-auto">
                {loadingAddons ? (
                  <p className="py-3 text-center text-xs text-slate-400">
                    جارٍ تحميل الحزم...
                  </p>
                ) : addons.length === 0 ? (
                  <p className="py-3 text-center text-xs text-slate-400">
                    لا توجد حزم منتجات إضافية لهذا المتجر.
                  </p>
                ) : (
                  addons.map((addon) => (
                    <div
                      key={addon.id}
                      className="flex items-center justify-between rounded-xl border border-slate-100 px-3 py-2 text-xs"
                    >
                      <div>
                        <span className="font-black text-slate-800">
                          +{addon.slots_added} منتج
                        </span>
                        <span className="mx-1.5 text-slate-300">•</span>
                        <span className="text-slate-500">
                          {addon.price_sar} ر.س
                        </span>
                        <span className="mx-1.5 text-slate-300">•</span>
                        <span className="text-slate-400">
                          {formatDateAr(addon.created_at)}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
                            addon.status === "active"
                              ? "bg-emerald-50 text-emerald-700"
                              : addon.status === "expired"
                              ? "bg-amber-50 text-amber-700"
                              : "bg-slate-100 text-slate-500"
                          }`}
                        >
                          {addon.status === "active"
                            ? "نشطة"
                            : addon.status === "expired"
                            ? "مجمّدة"
                            : "ملغاة"}
                        </span>
                        {addon.status !== "revoked" && (
                          <button
                            type="button"
                            onClick={() => handleRevokeAddon(addon.id)}
                            disabled={busyAction !== null}
                            className="rounded-lg p-1 text-rose-500 hover:bg-rose-50 cursor-pointer"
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
            </div>
          </div>

          {/* العمود الأيسر: حالة المتجر (إيقاف/تفعيل) + التحكم اليدوي بالاشتراك */}
          <div className="space-y-5">
            {/* التحكم اليدوي بالاشتراك */}
            <form
              onSubmit={handleSaveSubscription}
              className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-1.5 text-sm font-black text-slate-900">
                  <Crown size={16} className="text-emerald-600" />
                  التحكم بالاشتراك والباقة
                </h3>
                <span className="rounded-lg bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-700">
                  الحالي: {currentPlanLabel}
                </span>
              </div>

              <label className="block text-xs font-bold text-slate-700">
                الباقة
                <select
                  value={planCode}
                  onChange={(e) => setPlanCode(e.target.value)}
                  className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-emerald-500"
                >
                  <option value="free">الباقة المجانية</option>
                  <option value="basic_annual">
                    الباقة الأساسية (سنوية · 25 منتجاً + الهوية)
                  </option>
                  <option value="pro_annual">
                    الباقة الاحترافية السنوية (+ حزم إضافية والتوثيق)
                  </option>
                </select>
              </label>

              {planCode !== "free" && (
                <div className="grid grid-cols-2 gap-3">
                  <label className="block text-xs font-bold text-slate-700">
                    حالة الاشتراك
                    <select
                      value={subStatus}
                      onChange={(e) =>
                        setSubStatus(e.target.value as "active" | "expired")
                      }
                      className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-emerald-500"
                    >
                      <option value="active">نشط (مفعّل)</option>
                      <option value="expired">منتهي الصلاحية</option>
                    </select>
                  </label>

                  <label className="block text-xs font-bold text-slate-700">
                    تاريخ الانتهاء
                    <input
                      type="date"
                      value={endsAtDate}
                      onChange={(e) => setEndsAtDate(e.target.value)}
                      className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-emerald-500"
                      dir="ltr"
                    />
                  </label>
                </div>
              )}

              <Button
                type="submit"
                disabled={busyAction !== null}
                className="w-full"
              >
                {busyAction === "subscription"
                  ? "جارٍ حفظ الاشتراك..."
                  : "حفظ تعديل الاشتراك"}
              </Button>
            </form>

            {/* إرسال إشعار مباشر لصاحب المتجر */}
            <div className="rounded-2xl border border-sky-200 bg-sky-50/40 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Bell size={17} className="text-sky-600" />
                  <h3 className="text-sm font-black text-slate-900">
                    إرسال إشعار مباشر لهذا المتجر
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setQuickNotifOpen((prev) => !prev)}
                  className="rounded-xl border border-sky-200 bg-white px-3 py-1 text-xs font-bold text-sky-700 hover:bg-sky-50 transition cursor-pointer"
                >
                  {quickNotifOpen ? "إخفاء النموذج" : "كتابة إشعار"}
                </button>
              </div>

              {!quickNotifOpen ? (
                <p className="text-xs leading-5 text-slate-600">
                  أرسل تنبيهاً أو عرضاً خاصاً يصل فوراً إلى جرس صاحب المتجر (ومع
                  خيار Push لجهازه) ويُسجل في سجل الإشعارات.
                </p>
              ) : (
                <form
                  onSubmit={handleSendQuickNotification}
                  className="space-y-3 pt-1"
                >
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      Object.keys(
                        NOTIFICATION_CATEGORY_META
                      ) as CustomNotificationCategory[]
                    ).map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setQuickNotifCategory(cat)}
                        className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
                          quickNotifCategory === cat
                            ? "border-slate-900 bg-slate-900 text-white"
                            : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                        }`}
                      >
                        {NOTIFICATION_CATEGORY_META[cat].label}
                      </button>
                    ))}
                  </div>

                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={quickNotifTitle}
                    onChange={(e) => setQuickNotifTitle(e.target.value)}
                    placeholder="عنوان الإشعار..."
                    className="h-10 w-full rounded-xl border border-sky-200 bg-white px-3 text-xs font-bold outline-sky-500"
                  />

                  <textarea
                    rows={3}
                    required
                    maxLength={1000}
                    value={quickNotifBody}
                    onChange={(e) => setQuickNotifBody(e.target.value)}
                    placeholder="نص الرسالة الموجهة لصاحب المتجر..."
                    className="w-full rounded-xl border border-sky-200 bg-white p-3 text-xs leading-5 outline-sky-500"
                  />

                  <input
                    type="text"
                    value={quickNotifUrl}
                    onChange={(e) => setQuickNotifUrl(e.target.value)}
                    placeholder="رابط اختياري (مثال: /dashboard/settings?tab=subscription)"
                    className="h-9 w-full rounded-xl border border-sky-200 bg-white px-3 text-xs outline-sky-500"
                    dir="ltr"
                  />

                  <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={quickNotifPush}
                      onChange={(e) => setQuickNotifPush(e.target.checked)}
                      className="h-4 w-4 rounded accent-sky-600"
                    />
                    إرسال تنبيه Push لجهاز التاجر (الأندرويد والمتصفح) أيضاً
                  </label>

                  <Button
                    type="submit"
                    disabled={busyAction !== null}
                    className="w-full"
                  >
                    <Send size={15} />
                    {busyAction === "quick_notification"
                      ? "جارٍ الإرسال..."
                      : "إرسال الإشعار الآن"}
                  </Button>
                </form>
              )}
            </div>

            {/* إيقاف / إعادة تفعيل المتجر */}
            <div
              className={`rounded-2xl border p-4 space-y-3 ${
                store.status === "active"
                  ? "border-rose-200 bg-rose-50/40"
                  : "border-emerald-200 bg-emerald-50/40"
              }`}
            >
              <div className="flex items-center gap-2">
                <Ban
                  size={17}
                  className={
                    store.status === "active"
                      ? "text-rose-600"
                      : "text-emerald-600"
                  }
                />
                <h3 className="text-sm font-black text-slate-900">
                  {store.status === "active"
                    ? "إيقاف المتجر مؤقتاً"
                    : "إعادة تفعيل المتجر"}
                </h3>
              </div>

              {store.status === "active" ? (
                <>
                  <p className="text-xs leading-5 text-slate-600">
                    عند إيقاف المتجر، تُخفى صفحته العامة عن العملاء ويُمنع الطلب منه، مع بقاء التاجر قادراً على الدخول للوحته لمعرفة سبب الإيقاف.
                  </p>
                  <label className="block text-xs font-bold text-slate-700">
                    سبب الإيقاف (يظهر لصاحب المتجر)
                    <textarea
                      rows={3}
                      value={suspendReason}
                      onChange={(e) => setSuspendReason(e.target.value)}
                      placeholder="مثال: مخالفة شروط الاستخدام أو عرض منتجات غير مصرح بها..."
                      className="mt-1.5 w-full rounded-xl border border-rose-200 bg-white p-3 text-sm outline-none focus:ring-2 focus:ring-rose-400"
                    />
                  </label>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busyAction !== null}
                    onClick={() => handleSetStatus("suspended")}
                    className="w-full border-rose-300 bg-rose-600 text-white hover:bg-rose-700 hover:text-white"
                  >
                    {busyAction === "status"
                      ? "جارٍ الإيقاف..."
                      : "إيقاف المتجر الآن"}
                  </Button>
                </>
              ) : (
                <>
                  <div className="rounded-xl border border-rose-200 bg-white p-3 text-xs text-rose-800">
                    <span className="font-black">سبب الإيقاف المسجل: </span>
                    {store.status_reason || "لم يُذكر سبب محدد."}
                  </div>
                  <p className="text-xs leading-5 text-slate-600">
                    بإعادة التفعيل سيعود المتجر للظهور فوراً للعملاء ويمكنهم إتمام الطلبات مجدداً.
                  </p>
                  <Button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => handleSetStatus("active")}
                    className="w-full"
                  >
                    <CheckCircle2 size={16} />
                    {busyAction === "status"
                      ? "جارٍ إعادة التفعيل..."
                      : "إعادة تفعيل المتجر"}
                  </Button>
                </>
              )}
            </div>
          </div>
        </div>

        {/* تذييل النافذة */}
        <div className="flex justify-end border-t border-slate-100 px-5 py-3.5 md:px-6">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={busyAction !== null}
          >
            إغلاق
          </Button>
        </div>
      </div>
      <ConfirmationModal
        isOpen={confirmAction !== null}
        onClose={() => setConfirmAction(null)}
        onConfirm={() => {
          const action = confirmAction;
          setConfirmAction(null);
          if (action) void action.run();
        }}
        isLoading={busyAction !== null}
        variant={confirmAction?.variant ?? "info"}
        title={confirmAction?.title ?? ""}
        description={confirmAction?.description ?? ""}
        confirmText={confirmAction?.confirmText ?? "تأكيد"}
      />
    </div>
  );
}

export function StoreManageModal({
  store,
  onClose,
  onChanged,
}: {
  store: AdminStoreRow | null;
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  if (!store) return null;

  return (
    <StoreManageModalBody
      key={store.id}
      store={store}
      onClose={onClose}
      onChanged={onChanged}
    />
  );
}
