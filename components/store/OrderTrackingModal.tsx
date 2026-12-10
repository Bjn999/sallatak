"use client";

import React, { useMemo, useState } from "react";
import {
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  MessageCircle,
  Package,
  PackageCheck,
  PackageSearch,
  RefreshCw,
  RotateCcw,
  Search,
  User,
  X,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { PhoneInput } from "@/components/ui/PhoneInput";
import { readSavedCustomer } from "@/components/ui/CustomerCheckoutModal";
import { createClient } from "@/lib/supabase/client";
import {
  formatCurrencyTotals,
  formatOrderTotal,
  formatPrice,
  groupTotalsByCurrency,
  isUnspecifiedCurrency,
  resolveProductCurrency,
  type PricedLineItem,
  type ProductCurrencyCode,
} from "@/lib/currency";
import {
  cleanLocalPhone,
  FALLBACK_COUNTRIES,
  toAsciiDigits,
  validateLocalPhone,
  type CountryPhoneOption,
} from "@/lib/phone";
import { getErrorMessage } from "@/lib/utils";

type OrderStatus = "new" | "processing" | "completed" | "cancelled";

interface TrackedOrderItem {
  line_key?: string;
  product_id?: string;
  id?: string;
  name: string;
  options_label?: string | null;
  price: number;
  currency?: string;
  quantity: number;
  line_total?: number;
}

interface TrackedOrderReturn {
  id: string;
  items: TrackedOrderItem[];
  total: number;
  created_at: string;
}

interface TrackedOrderResult {
  order_code: string;
  status: OrderStatus;
  total: number;
  currency: string;
  items: TrackedOrderItem[];
  returns: TrackedOrderReturn[];
  customer_name: string;
  created_at: string;
  updated_at: string;
  store_name: string;
  store_whatsapp: string;
  store_timezone: string;
}

export interface SavedOrderRef {
  code: string;
  createdAt: string;
}

const MAX_RECENT_ORDERS = 5;

function getRecentOrdersKey(storeSlug: string): string {
  return `sallatak_recent_orders_${storeSlug}`;
}

export function readRecentOrdersForStore(storeSlug: string): SavedOrderRef[] {
  if (typeof window === "undefined" || !storeSlug) return [];
  try {
    const raw = window.localStorage.getItem(getRecentOrdersKey(storeSlug));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is SavedOrderRef =>
          Boolean(item) &&
          typeof item.code === "string" &&
          typeof item.createdAt === "string"
      )
      .slice(0, MAX_RECENT_ORDERS);
  } catch {
    return [];
  }
}

export function saveRecentOrderForStore(
  storeSlug: string,
  orderCode: string
): void {
  if (typeof window === "undefined" || !storeSlug || !orderCode) return;
  try {
    const normalizedCode = orderCode.startsWith("#")
      ? orderCode.toUpperCase()
      : `#${orderCode.toUpperCase()}`;
    const existing = readRecentOrdersForStore(storeSlug).filter(
      (item) => item.code.toUpperCase() !== normalizedCode
    );
    const updated: SavedOrderRef[] = [
      { code: normalizedCode, createdAt: new Date().toISOString() },
      ...existing,
    ].slice(0, MAX_RECENT_ORDERS);
    window.localStorage.setItem(
      getRecentOrdersKey(storeSlug),
      JSON.stringify(updated)
    );
  } catch {
    // تجاهل أخطاء التخزين المحلي
  }
}

function cleanOrderCodeInput(raw: string): string {
  return toAsciiDigits(raw)
    .replace(/[#\s-]+/g, "")
    .replace(/[^0-9a-fA-F]/g, "")
    .toUpperCase()
    .slice(0, 6);
}

const STATUS_CONFIG: Record<
  OrderStatus,
  {
    label: string;
    badge: string;
    bannerBg: string;
    bannerText: string;
    description: (storeName: string) => string;
  }
> = {
  new: {
    label: "جديد",
    badge: "bg-blue-50 text-blue-700 border-blue-200",
    bannerBg: "bg-blue-50/80 border-blue-100",
    bannerText: "text-blue-800",
    description: () =>
      "تم استلام طلبك بنجاح وهو الآن بانتظار المراجعة وبدء التجهيز من قبل المتجر.",
  },
  processing: {
    label: "قيد التجهيز",
    badge: "bg-amber-50 text-amber-700 border-amber-200",
    bannerBg: "bg-amber-50/80 border-amber-100",
    bannerText: "text-amber-900",
    description: () =>
      "طلبك قيد التجهيز حالياً! يعمل المتجر على تحضير الأصناف لإكمال طلبك في أقرب وقت.",
  },
  completed: {
    label: "مكتمل",
    badge: "bg-emerald-50 text-emerald-700 border-emerald-200",
    bannerBg: "bg-emerald-50/80 border-emerald-100",
    bannerText: "text-emerald-900",
    description: (storeName) =>
      `تم إكمال طلبك بنجاح! شكراً لتسوقك من متجر ${storeName}.`,
  },
  cancelled: {
    label: "ملغي",
    badge: "bg-rose-50 text-rose-700 border-rose-200",
    bannerBg: "bg-rose-50/80 border-rose-100",
    bannerText: "text-rose-800",
    description: () =>
      "تم إلغاء هذا الطلب. إذا كان لديك أي استفسار يمكنك التواصل مباشرة مع المتجر عبر واتساب.",
  },
};

const PROGRESS_STEPS: Array<{
  key: "new" | "processing" | "completed";
  label: string;
  caption: string;
}> = [
  { key: "new", label: "جديد", caption: "تم الاستلام" },
  { key: "processing", label: "قيد التجهيز", caption: "جاري التحضير" },
  { key: "completed", label: "مكتمل", caption: "تم الإكمال" },
];

function getStepIndex(status: OrderStatus): number {
  if (status === "new") return 0;
  if (status === "processing") return 1;
  if (status === "completed") return 2;
  return -1;
}

interface OrderTrackingModalProps {
  isOpen: boolean;
  onClose: () => void;
  storeSlug: string;
  storeName: string;
  storeWhatsapp: string;
  storeCurrency: string;
  dialCode?: string;
  countries?: CountryPhoneOption[];
  initialOrderCode?: string;
}

function OrderTrackingModalBody({
  onClose,
  storeSlug,
  storeName,
  storeWhatsapp,
  storeCurrency,
  dialCode = "967",
  countries = FALLBACK_COUNTRIES,
  initialOrderCode = "",
}: Omit<OrderTrackingModalProps, "isOpen">) {
  const [savedCustomer] = useState(() => readSavedCustomer(storeSlug));
  const [recentOrders] = useState<SavedOrderRef[]>(() =>
    readRecentOrdersForStore(storeSlug)
  );

  const [orderCode, setOrderCode] = useState(() =>
    cleanOrderCodeInput(initialOrderCode || recentOrders[0]?.code || "")
  );
  const [selectedDialCode, setSelectedDialCode] = useState(
    () => savedCustomer?.dialCode || dialCode
  );
  const [localPhone, setLocalPhone] = useState(
    () => savedCustomer?.localPhone || ""
  );

  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [trackedOrder, setTrackedOrder] = useState<TrackedOrderResult | null>(
    null
  );
  const [copiedCode, setCopiedCode] = useState(false);

  const fetchOrderStatus = async (isRefresh = false) => {
    setError("");

    const cleanedCode = cleanOrderCodeInput(orderCode);
    if (!/^[0-9A-F]{6}$/.test(cleanedCode)) {
      setError("يرجى إدخال رقم طلب صحيح مكون من 6 أحرف أو أرقام (مثال: #ABC123).");
      return;
    }

    const phoneCheck = validateLocalPhone(
      localPhone,
      selectedDialCode,
      countries
    );
    if (!phoneCheck.valid) {
      setError(
        phoneCheck.error || "يرجى إدخال رقم الهاتف المستخدم عند الطلب بشكل صحيح."
      );
      return;
    }

    const cleanedLocal = cleanLocalPhone(localPhone, selectedDialCode);

    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }

    try {
      const db = createClient();
      const { data, error: rpcError } = await db.rpc("track_store_order", {
        p_store_slug: storeSlug,
        p_order_code: `#${cleanedCode}`,
        p_customer_phone: cleanedLocal,
        p_dial_code: selectedDialCode,
      });

      if (rpcError) {
        throw new Error(rpcError.message || "تعذر البحث عن الطلب حالياً.");
      }

      const result = data as TrackedOrderResult;
      setTrackedOrder({
        ...result,
        items: Array.isArray(result.items) ? result.items : [],
        returns: Array.isArray(result.returns) ? result.returns : [],
      });
      saveRecentOrderForStore(storeSlug, result.order_code);
    } catch (err: unknown) {
      setError(
        getErrorMessage(
          err,
          "لم نجد طلباً مطابقاً. تأكد من رقم الطلب ورقم الهاتف."
        )
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await fetchOrderStatus(false);
  };

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // تجاهل
    }
  };

  const formatDate = (iso: string, timezone?: string) => {
    try {
      return new Intl.DateTimeFormat("ar-YE", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: timezone || "Asia/Aden",
      }).format(new Date(iso));
    } catch {
      return new Date(iso).toLocaleString("ar");
    }
  };

  const effectiveCurrency = trackedOrder?.currency || storeCurrency;

  const totalReturnedDisplay = useMemo(() => {
    if (!trackedOrder || trackedOrder.returns.length === 0) return null;

    if (!isUnspecifiedCurrency(effectiveCurrency)) {
      const sum = trackedOrder.returns.reduce(
        (acc, r) => acc + Number(r.total || 0),
        0
      );
      return formatPrice(sum, effectiveCurrency);
    }

    const allRetItems: PricedLineItem[] = [];
    for (const ret of trackedOrder.returns) {
      if (Array.isArray(ret.items)) {
        allRetItems.push(...(ret.items as PricedLineItem[]));
      }
    }
    return formatCurrencyTotals(
      groupTotalsByCurrency(allRetItems, "UNSPECIFIED"),
      "YER"
    );
  }, [trackedOrder, effectiveCurrency]);

  const netOrderDisplay = useMemo(() => {
    if (!trackedOrder || trackedOrder.returns.length === 0) return null;

    if (!isUnspecifiedCurrency(effectiveCurrency)) {
      const returnedSum = trackedOrder.returns.reduce(
        (sum, r) => sum + Number(r.total || 0),
        0
      );
      return formatPrice(
        Math.max(0, Number(trackedOrder.total || 0) - returnedSum),
        effectiveCurrency
      );
    }

    const netMap: Partial<Record<ProductCurrencyCode, number>> = {};
    for (const item of trackedOrder.items) {
      const curr = resolveProductCurrency("UNSPECIFIED", item.currency);
      const line =
        item.line_total ?? Number(item.price || 0) * Number(item.quantity || 0);
      netMap[curr] = (netMap[curr] || 0) + line;
    }
    for (const ret of trackedOrder.returns) {
      for (const item of ret.items || []) {
        const curr = resolveProductCurrency("UNSPECIFIED", item.currency);
        const line =
          item.line_total ?? Number(item.price || 0) * Number(item.quantity || 0);
        netMap[curr] = Math.max(0, (netMap[curr] || 0) - line);
      }
    }
    const totals = (["YER", "SAR", "USD"] as ProductCurrencyCode[])
      .filter((c) => (netMap[c] || 0) > 0)
      .map((c) => ({ currency: c, amount: netMap[c] || 0 }));

    return formatCurrencyTotals(totals, "YER");
  }, [trackedOrder, effectiveCurrency]);

  const cleanWhatsapp = (trackedOrder?.store_whatsapp || storeWhatsapp).replace(
    /\D/g,
    ""
  );
  const inquiryUrl =
    cleanWhatsapp && trackedOrder
      ? `https://wa.me/${cleanWhatsapp}?text=${encodeURIComponent(
          `مرحباً ${trackedOrder.store_name || storeName}، لدي استفسار بخصوص طلبي رقم ${trackedOrder.order_code}.`
        )}`
      : null;

  const activeStep = trackedOrder ? getStepIndex(trackedOrder.status) : -1;
  const statusMeta = trackedOrder
    ? STATUS_CONFIG[trackedOrder.status] || STATUS_CONFIG.new
    : null;

  const showUpdatedTime =
    trackedOrder &&
    trackedOrder.updated_at &&
    Math.abs(
      new Date(trackedOrder.updated_at).getTime() -
        new Date(trackedOrder.created_at).getTime()
    ) > 60_000;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 backdrop-blur-xs p-0 sm:items-center sm:p-4"
      onClick={() => !loading && onClose()}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl text-right sm:max-h-[90vh] sm:rounded-3xl"
        dir="rtl"
      >
        {/* مقبض علوي ناعم لشاشات الهاتف */}
        <div className="flex justify-center pt-2.5 pb-0.5 sm:hidden">
          <span className="h-1 w-10 rounded-full bg-slate-200" />
        </div>

        {/* رأس النافذة */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 sm:px-6 sm:py-4">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-600 sm:h-10 sm:w-10 sm:rounded-2xl">
              <PackageSearch size={18} className="sm:h-5 sm:w-5" />
            </span>
            <div className="min-w-0">
              <h3 className="text-base font-black text-slate-900 sm:text-xl">
                تتبع حالة طلبك
              </h3>
              <p className="truncate text-[11px] text-slate-500 sm:text-xs">
                متجر {storeName}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
            aria-label="إغلاق"
          >
            <X size={19} />
          </button>
        </div>

        {/* جسم النافذة */}
        <div className="flex-1 overflow-y-auto px-4 py-4 sm:p-6">
          {!trackedOrder ? (
            <>
              <p className="text-xs leading-5 text-slate-500 sm:text-sm sm:leading-6">
                أدخل رقم الطلب ورقم الهاتف لمعرفة حالته الحالية مباشرة.
              </p>

              {error && (
                <div className="mt-3 rounded-xl border border-rose-100 bg-rose-50 px-3 py-2.5 text-xs font-bold text-rose-600 sm:mt-4 sm:text-sm">
                  {error}
                </div>
              )}

              <form onSubmit={handleSubmit} className="mt-3.5 space-y-3 sm:mt-5 sm:space-y-4">
                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <label className="block text-xs font-bold text-slate-700 sm:text-sm">
                      رقم الطلب
                    </label>
                    <span className="text-[10px] text-slate-400 sm:text-[11px]">
                      مثال:{" "}
                      <span dir="ltr" className="font-mono font-bold text-slate-500">
                        #ABC123
                      </span>
                    </span>
                  </div>
                  <div className="relative flex items-center" dir="ltr">
                    <span className="pointer-events-none absolute left-3.5 text-sm font-black text-emerald-600 sm:text-base">
                      #
                    </span>
                    <input
                      type="text"
                      required
                      maxLength={7}
                      value={orderCode}
                      onChange={(e) => {
                        setError("");
                        setOrderCode(cleanOrderCodeInput(e.target.value));
                      }}
                      placeholder="ABC123"
                      autoComplete="off"
                      spellCheck={false}
                      className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 pl-8 pr-4 text-left font-mono text-sm font-black tracking-widest text-slate-900 uppercase outline-none focus:border-emerald-500 focus:bg-white focus:ring-2 focus:ring-emerald-500/20 sm:h-11 sm:text-base"
                    />
                  </div>

                  {recentOrders.length > 0 && (
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-bold text-slate-400">
                        طلباتك الأخيرة:
                      </span>
                      {recentOrders.map((ref) => {
                        const bare = cleanOrderCodeInput(ref.code);
                        const isSelected = orderCode === bare;
                        return (
                          <button
                            key={ref.code}
                            type="button"
                            onClick={() => {
                              setError("");
                              setOrderCode(bare);
                            }}
                            className={`rounded-lg border px-2 py-0.5 font-mono text-[11px] font-black transition cursor-pointer sm:text-xs ${
                              isSelected
                                ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                                : "border-slate-200 bg-white text-slate-600 hover:border-emerald-200 hover:bg-emerald-50/60"
                            }`}
                            dir="ltr"
                          >
                            {ref.code}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700 sm:mb-1.5 sm:text-sm">
                    رقم الهاتف المستخدم عند الطلب
                  </label>
                  <PhoneInput
                    dialCode={selectedDialCode}
                    localNumber={localPhone}
                    onDialCodeChange={(d) => {
                      setError("");
                      setSelectedDialCode(d);
                    }}
                    onLocalNumberChange={(n) => {
                      setError("");
                      setLocalPhone(n);
                    }}
                    countries={countries}
                    required
                    compact
                    disabled={loading}
                    inputClassName="bg-slate-50 focus:bg-white"
                  />
                </div>

                <div className="grid grid-cols-[0.85fr_1.5fr] gap-2.5 pt-1 sm:pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={onClose}
                    disabled={loading}
                    className="h-10 sm:h-11"
                  >
                    إلغاء
                  </Button>
                  <Button
                    type="submit"
                    disabled={loading}
                    className="h-10 sm:h-11"
                  >
                    <Search size={16} />
                    {loading ? "جارٍ البحث..." : "تتبع الطلب"}
                  </Button>
                </div>
              </form>
            </>
          ) : (
            <div className="space-y-3.5 sm:space-y-4">
              {error && (
                <div className="rounded-xl border border-rose-100 bg-rose-50 px-3 py-2.5 text-xs font-bold text-rose-600">
                  {error}
                </div>
              )}

              {/* بطاقة معلومات الطلب والحالة */}
              <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3 sm:p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      dir="ltr"
                      className="font-mono text-base font-black text-slate-900 sm:text-lg"
                    >
                      {trackedOrder.order_code}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopyCode(trackedOrder.order_code)}
                      className="rounded-lg border border-slate-200 bg-white p-1 text-slate-400 hover:text-emerald-600 transition cursor-pointer"
                      title="نسخ رقم الطلب"
                      aria-label="نسخ رقم الطلب"
                    >
                      {copiedCode ? (
                        <Check size={13} className="text-emerald-600" />
                      ) : (
                        <Copy size={13} />
                      )}
                    </button>
                  </div>

                  {statusMeta && (
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-black sm:px-3 sm:py-1 sm:text-xs ${statusMeta.badge}`}
                    >
                      {statusMeta.label}
                    </span>
                  )}
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 sm:mt-2.5 sm:text-xs">
                  {trackedOrder.customer_name && (
                    <span className="inline-flex items-center gap-1 font-bold text-slate-700">
                      <User size={12} className="text-emerald-600" />
                      {trackedOrder.customer_name}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1">
                    <Calendar size={12} className="text-slate-400" />
                    <span>
                      {formatDate(
                        trackedOrder.created_at,
                        trackedOrder.store_timezone
                      )}
                    </span>
                  </span>
                  {showUpdatedTime && (
                    <span className="inline-flex items-center gap-1 text-slate-400">
                      <Clock size={12} />
                      <span>
                        تحديث:{" "}
                        {formatDate(
                          trackedOrder.updated_at,
                          trackedOrder.store_timezone
                        )}
                      </span>
                    </span>
                  )}
                </div>
              </div>

              {/* خط سير الحالة (جديد ← قيد التجهيز ← مكتمل) */}
              {trackedOrder.status === "cancelled" ? (
                <div className="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50/80 p-3.5">
                  <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-rose-100 text-rose-600">
                    <XCircle size={20} />
                  </div>
                  <div>
                    <p className="text-sm font-black text-rose-800">
                      الطلب ملغي
                    </p>
                    <p className="mt-0.5 text-xs leading-5 text-rose-700">
                      {statusMeta?.description(
                        trackedOrder.store_name || storeName
                      )}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="rounded-2xl border border-slate-100 bg-white p-3 shadow-xs sm:p-4">
                    <div className="relative flex items-start justify-between">
                      {/* الخط الخلفي الواصل بين المراحل */}
                      <div className="pointer-events-none absolute top-4.5 right-[16.67%] left-[16.67%] h-1 overflow-hidden rounded-full bg-slate-100 sm:top-5">
                        <div
                          className="absolute top-0 right-0 h-full rounded-full bg-emerald-500 transition-all duration-500"
                          style={{
                            width:
                              activeStep === 0
                                ? "0%"
                                : activeStep === 1
                                ? "50%"
                                : "100%",
                          }}
                        />
                      </div>

                      {PROGRESS_STEPS.map((step, idx) => {
                        const isDone = idx < activeStep || activeStep === 2;
                        const isCurrent = idx === activeStep && activeStep < 2;
                        const Icon =
                          step.key === "new"
                            ? Clock
                            : step.key === "processing"
                            ? Package
                            : PackageCheck;

                        return (
                          <div
                            key={step.key}
                            className="relative z-10 flex w-1/3 flex-col items-center text-center"
                          >
                            <div
                              className={`grid h-9 w-9 place-items-center rounded-full border-2 transition-all sm:h-10 sm:w-10 ${
                                isDone
                                  ? "border-emerald-600 bg-emerald-600 text-white shadow-sm shadow-emerald-600/25"
                                  : isCurrent
                                  ? "border-emerald-600 bg-emerald-50 text-emerald-700 ring-4 ring-emerald-100"
                                  : "border-slate-200 bg-white text-slate-300"
                              }`}
                            >
                              {isDone ? (
                                <CheckCircle2 size={16} className="sm:h-[18px] sm:w-[18px]" />
                              ) : (
                                <Icon size={16} className="sm:h-[18px] sm:w-[18px]" />
                              )}
                            </div>

                            <p
                              className={`mt-1.5 text-[11px] font-black sm:mt-2 sm:text-xs ${
                                isDone || isCurrent
                                  ? "text-slate-900"
                                  : "text-slate-400"
                              }`}
                            >
                              {step.label}
                            </p>
                            <p
                              className={`mt-0.5 text-[10px] font-bold ${
                                isCurrent
                                  ? "text-emerald-600"
                                  : "text-slate-400"
                              }`}
                            >
                              {step.caption}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {statusMeta && (
                    <div
                      className={`rounded-2xl border px-3.5 py-2.5 text-xs font-bold leading-5 ${statusMeta.bannerBg} ${statusMeta.bannerText}`}
                    >
                      {statusMeta.description(
                        trackedOrder.store_name || storeName
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* ملخص أصناف الطلب */}
              <div className="overflow-hidden rounded-2xl border border-slate-100">
                <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-3.5 py-2 sm:px-4 sm:py-2.5">
                  <span className="flex items-center gap-1.5 text-xs font-black text-slate-700">
                    <Package size={14} className="text-emerald-600" />
                    محتوى الطلب ({trackedOrder.items.length}{" "}
                    {trackedOrder.items.length === 1 ? "صنف" : "أصناف"})
                  </span>
                  <span className="text-xs font-black text-emerald-700">
                    {formatOrderTotal(trackedOrder, effectiveCurrency)}
                  </span>
                </div>

                {trackedOrder.items.length > 0 && (
                  <div className="max-h-40 divide-y divide-slate-100 overflow-y-auto">
                    {trackedOrder.items.map((item, idx) => {
                      const itemCurr = resolveProductCurrency(
                        effectiveCurrency,
                        item.currency
                      );
                      const lineTotal =
                        item.line_total ??
                        Number(item.price || 0) * Number(item.quantity || 0);
                      return (
                        <div
                          key={`${item.product_id || item.name}-${idx}`}
                          className="flex items-center justify-between gap-3 px-3.5 py-2 text-xs sm:px-4 sm:py-2.5"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-bold text-slate-800">
                              {item.name}
                            </p>
                            {item.options_label && (
                              <p className="truncate text-[10px] font-bold text-slate-500">
                                {item.options_label}
                              </p>
                            )}
                            <p className="text-[11px] text-slate-400">
                              {formatPrice(item.price, itemCurr)} ×{" "}
                              {item.quantity}
                            </p>
                          </div>
                          <b className="shrink-0 text-slate-900">
                            {formatPrice(lineTotal, itemCurr)}
                          </b>
                        </div>
                      );
                    })}
                  </div>
                )}

                {trackedOrder.returns.length > 0 &&
                  totalReturnedDisplay &&
                  netOrderDisplay && (
                    <div className="border-t border-purple-100 bg-purple-50/50 px-3.5 py-2 text-xs space-y-1 sm:px-4">
                      <div className="flex items-center justify-between text-purple-700">
                        <span className="inline-flex items-center gap-1 font-bold">
                          <RotateCcw size={12} />
                          مرتجعات مسجلة ({trackedOrder.returns.length})
                        </span>
                        <b>- {totalReturnedDisplay}</b>
                      </div>
                      <div className="flex items-center justify-between font-black text-slate-800">
                        <span>صافي الطلب بعد الإرجاع</span>
                        <span className="text-emerald-700">
                          {netOrderDisplay}
                        </span>
                      </div>
                    </div>
                  )}
              </div>

              {/* أزرار التحديث والتواصل — صف واحد متوازن */}
              <div
                className={`grid gap-2 pt-0.5 ${
                  inquiryUrl ? "grid-cols-2" : "grid-cols-1"
                }`}
              >
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => fetchOrderStatus(true)}
                  disabled={refreshing}
                  className="h-10 text-xs sm:text-sm"
                >
                  <RefreshCw
                    size={14}
                    className={refreshing ? "animate-spin" : ""}
                  />
                  {refreshing ? "جارٍ التحديث..." : "تحديث الحالة"}
                </Button>

                {inquiryUrl && (
                  <Button asChild className="h-10 text-xs sm:text-sm">
                    <a
                      href={inquiryUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <MessageCircle size={14} />
                      استفسار واتساب
                    </a>
                  </Button>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  setTrackedOrder(null);
                  setError("");
                }}
                className="w-full rounded-xl py-1.5 text-center text-xs font-bold text-slate-500 hover:bg-slate-50 hover:text-slate-800 transition cursor-pointer"
              >
                البحث عن طلب آخر
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function OrderTrackingModal({
  isOpen,
  dialCode = "967",
  ...rest
}: OrderTrackingModalProps) {
  if (!isOpen) return null;
  return (
    <OrderTrackingModalBody
      key={`${rest.storeSlug}-${rest.initialOrderCode || "default"}`}
      dialCode={dialCode}
      {...rest}
    />
  );
}
