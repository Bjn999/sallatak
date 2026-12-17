import type { CurrencyCode } from "@/lib/currency";
import type { StoreThemeKey } from "@/lib/store-theme";

export interface MerchantStore {
  id: string;
  name: string;
  slug: string;
  category: string;
  whatsapp: string;
  description: string;
  logoUrl: string;
  coverUrl: string;
  themeColor: StoreThemeKey;
  announcementText: string;
  announcementEnabled: boolean;
  announcementStartsAt: string | null;
  announcementEndsAt: string | null;
  announcementShowCountdown: boolean;
  workingHours: string;
  city: string;
  address: string;
  instagramUrl: string;
  tiktokUrl: string;
  facebookUrl: string;
  countryCode: string;
  countryName: string;
  dialCode: string;
  timezone: string;
  currency: CurrencyCode;
  allowRepeatOrders24h: boolean;
  status: "active" | "suspended" | "inactive";
  statusReason: string | null;
  isFeatured: boolean;
  featuredUntil: string | null;
  isFeaturedActive: boolean;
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
  isTrialActive: boolean;
  isTrialExpired: boolean;
  trialDaysRemaining: number | null;
  isBasicActive: boolean;
  isPaidPlanActive: boolean;
  isProActive: boolean;
  isPaidProActive: boolean;
  effectivePlanCode: string;
  effectiveProductLimit: number;
  maxCategories: number;
  maxOptionGroups: number;
  maxOptionValues: number;
  allowsDiscounts: boolean;
  allowsCustomTheme: boolean;
  allowsCoverImage: boolean;
  allowsAnnouncementBar: boolean;
  createdAt: string;
}

export interface MerchantUser {
  id: string;
  email: string;
  fullName: string;
}

export function computeStoreDerived(raw: {
  subscriptionStatus: string;
  subscriptionExpiresAt: string | null;
  extraProductSlots: number;
  planCode: string;
  baseMaxProducts: number;
  allowsExtraSlots: boolean;
  freeMaxProducts?: number;
}) {
  const nowMs = Date.now();
  const expiresMs = raw.subscriptionExpiresAt
    ? new Date(raw.subscriptionExpiresAt).getTime()
    : null;
  const hasValidExpiry = expiresMs !== null && !Number.isNaN(expiresMs);

  const isTrialActive =
    raw.planCode !== "free" &&
    raw.subscriptionStatus === "trial" &&
    hasValidExpiry &&
    expiresMs > nowMs;

  const isTrialExpired =
    raw.subscriptionStatus === "trial" && (!hasValidExpiry || expiresMs <= nowMs);

  const trialDaysRemaining =
    isTrialActive && hasValidExpiry
      ? Math.max(1, Math.ceil((expiresMs - nowMs) / 86400000))
      : null;

  // انتهاء الاشتراك المدفوع فقط (انتهاء التجربة المجانية يعود بسلاسة للباقة المجانية بدون تجميد)
  const isExpired =
    raw.subscriptionStatus === "expired" ||
    (raw.planCode !== "free" &&
      raw.subscriptionStatus === "active" &&
      hasValidExpiry &&
      expiresMs <= nowMs);

  const isPaidPlanActive =
    raw.planCode !== "free" &&
    raw.subscriptionStatus === "active" &&
    !isExpired;

  const isBasicActive =
    raw.planCode === "basic_annual" && isPaidPlanActive;

  const isPaidProActive =
    raw.planCode !== "free" &&
    raw.planCode !== "basic_annual" &&
    isPaidPlanActive;

  const isProActive = isPaidProActive || isTrialActive;
  const isBrandingActive = isBasicActive || isProActive;
  const effectivePlanCode = isTrialActive
    ? raw.planCode
    : isPaidPlanActive
    ? raw.planCode
    : "free";
  const freeLimit =
    typeof raw.freeMaxProducts === "number" && raw.freeMaxProducts > 0
      ? raw.freeMaxProducts
      : 10;

  const effectiveProductLimit = isExpired
    ? raw.baseMaxProducts
    : raw.allowsExtraSlots && (isPaidProActive || isTrialActive)
    ? raw.baseMaxProducts + raw.extraProductSlots
    : isPaidPlanActive
    ? raw.baseMaxProducts
    : isTrialActive
    ? raw.baseMaxProducts
    : isTrialExpired
    ? freeLimit
    : raw.baseMaxProducts;

  const maxCategories = isProActive ? 30 : isBasicActive ? 10 : 3;
  const maxOptionGroups = isProActive ? 3 : isBasicActive ? 2 : 1;
  const maxOptionValues = isProActive ? 15 : isBasicActive ? 10 : 8;
  const allowsDiscounts = isBrandingActive;
  const allowsCustomTheme = isBrandingActive;
  const allowsCoverImage = isBrandingActive;
  const allowsAnnouncementBar = isProActive;

  return {
    isExpired,
    isTrialActive,
    isTrialExpired,
    trialDaysRemaining,
    isBasicActive,
    isPaidPlanActive,
    isProActive,
    isPaidProActive,
    effectivePlanCode,
    effectiveProductLimit,
    maxCategories,
    maxOptionGroups,
    maxOptionValues,
    allowsDiscounts,
    allowsCustomTheme,
    allowsCoverImage,
    allowsAnnouncementBar,
  };
}

/**
 * تسمية موحّدة لحالة الباقة والاشتراك عبر كامل المنصة (لوحة الإدارة ولوحة التاجر)
 */
export function formatSubscriptionPlanLabel(params: {
  planCode?: string | null;
  planName?: string | null;
  subscriptionStatus?: string | null;
  isTrialActive?: boolean;
  isExpired?: boolean;
}): string {
  const status = params.subscriptionStatus || "active";
  const code = params.planCode || "free";
  const fallbackName =
    params.planName?.trim() ||
    (code === "free"
      ? "الباقة المجانية"
      : code === "basic_annual"
      ? "الباقة الأساسية السنوية"
      : "الباقة الاحترافية السنوية");

  if (status === "trial") {
    return params.isTrialActive
      ? "تجربة مجانية (الاحترافية)"
      : "الباقة المجانية (انتهت التجربة)";
  }

  if (code === "free") {
    return "الباقة المجانية";
  }

  return params.isExpired ? `${fallbackName} (منتهي)` : fallbackName;
}

/**
 * تسمية عربية واضحة لمصدر الاشتراك في سجل الاشتراكات
 */
export function formatSubscriptionSourceLabel(source?: string | null): string {
  switch (source) {
    case "trial":
      return "تجربة تلقائية";
    case "deposit":
      return "طلب إيداع";
    case "gift_code":
      return "كود هدية";
    case "downgrade_free":
      return "تحويل للمجانية";
    case "free_default":
      return "مجانية افتراضية";
    case "admin_manual":
      return "تعديل إداري";
    default:
      return "تعديل إداري";
  }
}

/**
 * تسمية عربية لسبب إغلاق/انتهاء سجل الاشتراك
 */
export function formatSubscriptionEndedReason(reason?: string | null): string {
  switch (reason) {
    case "upgraded":
      return "تمت الترقية لباقة أعلى";
    case "renewed":
      return "تم التجديد باشتراك جديد";
    case "downgraded":
      return "تم التحويل للباقة المجانية";
    case "trial_ended":
      return "انتهت الفترة التجريبية";
    case "gift_replaced":
      return "استبدال بكود هدية";
    case "admin_replaced":
      return "استبدال من الإدارة";
    case "admin_expired":
      return "إنهاء من الإدارة";
    case "replaced":
      return "تم الاستبدال";
    case "expired":
      return "انتهت المدة";
    default:
      return "";
  }
}

/**
 * حالة سجل الاشتراك التاريخي (الحالي vs السابق) مع النمط اللوني المناسب
 */
export function formatSubscriptionHistoryStatus(params: {
  isCurrent: boolean;
  status?: string | null;
  planCode?: string | null;
  isTrialActive?: boolean;
  isExpired?: boolean;
  endedReason?: string | null;
}): { label: string; tone: "emerald" | "sky" | "amber" | "rose" | "slate" } {
  const { isCurrent, status, planCode, isTrialActive, isExpired, endedReason } = params;

  if (isCurrent) {
    if (status === "trial") {
      return isTrialActive
        ? { label: "تجربة نشطة", tone: "sky" }
        : { label: "انتهت التجربة", tone: "slate" };
    }
    if (planCode === "free") {
      return { label: "نشط حالياً", tone: "slate" };
    }
    if (isExpired || status === "expired") {
      return { label: "منتهي", tone: "rose" };
    }
    return { label: "نشط حالياً", tone: "emerald" };
  }

  const replacedReasons = new Set([
    "upgraded",
    "renewed",
    "downgraded",
    "gift_replaced",
    "admin_replaced",
    "replaced",
  ]);

  if (endedReason === "admin_expired") {
    return { label: "مُلغى / منتهي", tone: "rose" };
  }
  if (endedReason && replacedReasons.has(endedReason)) {
    return { label: "مُستبدل", tone: "amber" };
  }
  return { label: "منتهي", tone: "slate" };
}

/**
 * حساب الأيام المرحّلة بنسبة السعرين عند الترقية من باقة مدفوعة أقل إلى باقة أعلى (مثل الأساسية -> الاحترافية)
 */
export function calculateProratedCarryoverDays(
  currentExpiresAt: string | null | undefined,
  currentPriceSar: number,
  targetPriceSar: number,
  nowMs: number = Date.now()
): number {
  if (!currentExpiresAt || currentPriceSar <= 0 || targetPriceSar <= currentPriceSar) {
    return 0;
  }
  const expMs = new Date(currentExpiresAt).getTime();
  if (!Number.isFinite(expMs) || expMs <= nowMs) return 0;
  const remainingDays = (expMs - nowMs) / 86400000;
  return Math.max(0, Math.floor(remainingDays * (currentPriceSar / targetPriceSar)));
}

export interface ProductDiscountMeta {
  hasDiscount: boolean;
  discountPercent: number;
  savingsAmount: number;
}

export function computeProductDiscount(
  price: number,
  compareAtPrice?: number | null
): ProductDiscountMeta {
  const safePrice = Number(price ?? 0);
  const safeCompare =
    compareAtPrice !== null && compareAtPrice !== undefined
      ? Number(compareAtPrice)
      : NaN;

  if (
    !Number.isFinite(safePrice) ||
    !Number.isFinite(safeCompare) ||
    safeCompare <= safePrice ||
    safeCompare <= 0
  ) {
    return { hasDiscount: false, discountPercent: 0, savingsAmount: 0 };
  }

  const savingsAmount = Math.round((safeCompare - safePrice) * 100) / 100;
  const rawPct = Math.round(((safeCompare - safePrice) / safeCompare) * 100);
  const discountPercent = Math.min(99, Math.max(1, rawPct));

  return {
    hasDiscount: true,
    discountPercent,
    savingsAmount,
  };
}

export function getCategorySuggestionsForStore(storeCategory?: string | null): string[] {
  switch ((storeCategory || "").trim()) {
    case "أزياء وملابس":
      return ["عبايات", "فساتين", "حقائب", "أحذية", "إكسسوارات"];
    case "أطعمة ومشروبات":
      return ["وجبات رئيسية", "حلويات", "مشروبات", "مقبلات", "عروض خاصة"];
    case "تجميل وعناية":
      return ["عطور", "عناية بالبشرة", "عناية بالشعر", "مكياج", "مجموعات هدايا"];
    case "هدايا ومنوعات":
      return ["باقات هدايا", "هدايا نسائية", "هدايا رجالية", "توزيعات", "إكسسوارات"];
    case "إلكترونيات":
      return ["جوالات", "سماعات", "شواحن وكابلات", "ساعات ذكية", "إكسسوارات"];
    default:
      return ["وصل حديثاً", "عروض وتخفيضات", "مختاراتنا", "أصناف مميزة"];
  }
}

export function isStoreFeaturedActive(
  isFeatured?: boolean | null,
  featuredUntil?: string | null
): boolean {
  if (!isFeatured) return false;
  if (!featuredUntil) return true;
  const ms = new Date(featuredUntil).getTime();
  return !Number.isNaN(ms) && ms > Date.now();
}

export type AnnouncementScheduleStatus =
  | "disabled"
  | "active"
  | "scheduled"
  | "expired";

export interface AnnouncementScheduleState {
  status: AnnouncementScheduleStatus;
  isVisible: boolean;
  startsAtMs: number | null;
  endsAtMs: number | null;
  remainingMs: number | null;
  startsInMs: number | null;
}

export function getAnnouncementState(
  params: {
    enabled: boolean;
    text?: string | null;
    startsAt?: string | null;
    endsAt?: string | null;
  },
  nowMs: number = Date.now()
): AnnouncementScheduleState {
  const cleanText = (params.text || "").trim();
  const parsedStart = params.startsAt ? new Date(params.startsAt).getTime() : NaN;
  const parsedEnd = params.endsAt ? new Date(params.endsAt).getTime() : NaN;
  const startsAtMs = !Number.isNaN(parsedStart) ? parsedStart : null;
  const endsAtMs = !Number.isNaN(parsedEnd) ? parsedEnd : null;

  if (!params.enabled || !cleanText) {
    return {
      status: "disabled",
      isVisible: false,
      startsAtMs,
      endsAtMs,
      remainingMs: null,
      startsInMs: null,
    };
  }

  if (endsAtMs !== null && nowMs >= endsAtMs) {
    return {
      status: "expired",
      isVisible: false,
      startsAtMs,
      endsAtMs,
      remainingMs: 0,
      startsInMs: null,
    };
  }

  if (startsAtMs !== null && nowMs < startsAtMs) {
    return {
      status: "scheduled",
      isVisible: false,
      startsAtMs,
      endsAtMs,
      remainingMs: endsAtMs !== null ? Math.max(0, endsAtMs - startsAtMs) : null,
      startsInMs: Math.max(0, startsAtMs - nowMs),
    };
  }

  return {
    status: "active",
    isVisible: true,
    startsAtMs,
    endsAtMs,
    remainingMs: endsAtMs !== null ? Math.max(0, endsAtMs - nowMs) : null,
    startsInMs: null,
  };
}

export function formatAnnouncementCountdown(remainingMs: number): string {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) {
    return "00:00:00";
  }

  const totalSeconds = Math.ceil(remainingMs / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (days >= 1) {
    const dayLabel =
      days === 1 ? "يوم" : days === 2 ? "يومان" : days <= 10 ? `${days} أيام` : `${days} يوماً`;
    if (hours > 0) {
      return `${dayLabel} و ${hours} س`;
    }
    return dayLabel;
  }

  const hh = String(hours).padStart(2, "0");
  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

export function toDateTimeLocalInput(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

export function fromDateTimeLocalInput(localVal: string): string | null {
  const clean = localVal.trim();
  if (!clean) return null;
  const d = new Date(clean);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

export interface FeaturedPricingConfig {
  monthly_price_sar: number;
  monthly_days: number;
  yearly_price_sar: number;
  yearly_days: number;
  min_store_age_days: number;
  min_completed_orders: number;
  min_available_products: number;
  require_complete_profile: boolean;
}

export const DEFAULT_FEATURED_PRICING: FeaturedPricingConfig = {
  monthly_price_sar: 15,
  monthly_days: 30,
  yearly_price_sar: 50,
  yearly_days: 365,
  min_store_age_days: 30,
  min_completed_orders: 10,
  min_available_products: 5,
  require_complete_profile: true,
};

export function parseFeaturedPricing(raw: unknown): FeaturedPricingConfig {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_FEATURED_PRICING };
  const obj = raw as Record<string, unknown>;
  const monthlyPrice = Number(obj.monthly_price_sar);
  const monthlyDays = Number(obj.monthly_days);
  const yearlyPrice = Number(obj.yearly_price_sar);
  const yearlyDays = Number(obj.yearly_days);
  const minStoreAgeDays = Number(obj.min_store_age_days);
  const minCompletedOrders = Number(obj.min_completed_orders);
  const minAvailableProducts = Number(obj.min_available_products);

  return {
    monthly_price_sar:
      Number.isFinite(monthlyPrice) && monthlyPrice > 0
        ? monthlyPrice
        : DEFAULT_FEATURED_PRICING.monthly_price_sar,
    monthly_days:
      Number.isFinite(monthlyDays) && monthlyDays >= 1
        ? Math.round(monthlyDays)
        : DEFAULT_FEATURED_PRICING.monthly_days,
    yearly_price_sar:
      Number.isFinite(yearlyPrice) && yearlyPrice > 0
        ? yearlyPrice
        : DEFAULT_FEATURED_PRICING.yearly_price_sar,
    yearly_days:
      Number.isFinite(yearlyDays) && yearlyDays >= 1
        ? Math.round(yearlyDays)
        : DEFAULT_FEATURED_PRICING.yearly_days,
    min_store_age_days:
      obj.min_store_age_days !== undefined &&
      Number.isFinite(minStoreAgeDays) &&
      minStoreAgeDays >= 0
        ? Math.round(minStoreAgeDays)
        : DEFAULT_FEATURED_PRICING.min_store_age_days,
    min_completed_orders:
      obj.min_completed_orders !== undefined &&
      Number.isFinite(minCompletedOrders) &&
      minCompletedOrders >= 0
        ? Math.round(minCompletedOrders)
        : DEFAULT_FEATURED_PRICING.min_completed_orders,
    min_available_products:
      obj.min_available_products !== undefined &&
      Number.isFinite(minAvailableProducts) &&
      minAvailableProducts >= 0
        ? Math.round(minAvailableProducts)
        : DEFAULT_FEATURED_PRICING.min_available_products,
    require_complete_profile:
      typeof obj.require_complete_profile === "boolean"
        ? obj.require_complete_profile
        : DEFAULT_FEATURED_PRICING.require_complete_profile,
  };
}

export interface UnifiedTransferConfig {
  enabled: boolean;
  title: string;
  recipient_name: string;
  city: string;
  phone: string;
  note: string;
}

export const DEFAULT_UNIFIED_TRANSFER: UnifiedTransferConfig = {
  enabled: true,
  title: "حوالة عبر الشبكة الموحدة (أي بنك أو صرافة)",
  recipient_name: "علي أحمد علي باجحنون",
  city: "المكلا",
  phone: "733182782",
  note: "التحويل بالريال السعودي فقط",
};

export function parseUnifiedTransferConfig(
  raw: unknown
): UnifiedTransferConfig {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_UNIFIED_TRANSFER };
  }
  const obj = raw as Record<string, unknown>;
  return {
    enabled:
      typeof obj.enabled === "boolean"
        ? obj.enabled
        : DEFAULT_UNIFIED_TRANSFER.enabled,
    title:
      typeof obj.title === "string" && obj.title.trim()
        ? obj.title.trim()
        : DEFAULT_UNIFIED_TRANSFER.title,
    recipient_name:
      typeof obj.recipient_name === "string" && obj.recipient_name.trim()
        ? obj.recipient_name.trim()
        : DEFAULT_UNIFIED_TRANSFER.recipient_name,
    city:
      typeof obj.city === "string"
        ? obj.city.trim()
        : DEFAULT_UNIFIED_TRANSFER.city,
    phone:
      typeof obj.phone === "string" && obj.phone.trim()
        ? obj.phone.trim()
        : DEFAULT_UNIFIED_TRANSFER.phone,
    note:
      typeof obj.note === "string"
        ? obj.note.trim()
        : DEFAULT_UNIFIED_TRANSFER.note,
  };
}

export type DepositFlowMode = "whatsapp_request" | "direct_receipt";

export interface DepositFlowConfig {
  mode: DepositFlowMode;
  whatsapp_number: string;
}

export const DEFAULT_DEPOSIT_FLOW: DepositFlowConfig = {
  mode: "whatsapp_request",
  whatsapp_number: "967733182782",
};

export function parseDepositFlowConfig(
  raw: unknown,
  fallbackWhatsapp?: string
): DepositFlowConfig {
  const fallbackNumber =
    (fallbackWhatsapp || "").trim() || DEFAULT_DEPOSIT_FLOW.whatsapp_number;

  if (!raw || typeof raw !== "object") {
    return {
      mode: DEFAULT_DEPOSIT_FLOW.mode,
      whatsapp_number: fallbackNumber,
    };
  }
  const obj = raw as Record<string, unknown>;
  const mode: DepositFlowMode =
    obj.mode === "direct_receipt" ? "direct_receipt" : "whatsapp_request";
  const rawWa =
    typeof obj.whatsapp_number === "string" ? obj.whatsapp_number.trim() : "";

  return {
    mode,
    whatsapp_number: rawWa || fallbackNumber,
  };
}

/**
 * تطبيع رقم واتساب لإنتاج رابط wa.me صالح
 * يدعم الأرقام اليمنية المحلية المكونة من 9 أرقام تبدأ بـ 7 بإضافة 967 تلقائياً
 */
export function normalizeWhatsAppDigits(raw: string | null | undefined): string {
  let digits = (raw || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("00")) {
    digits = digits.slice(2);
  }
  if (digits.length === 9 && digits.startsWith("7")) {
    digits = `967${digits}`;
  }
  return digits;
}

export interface MissingProfileField {
  key: string;
  label: string;
  targetTab: "store" | "appearance";
}

export interface VerificationCheckItem {
  id: string;
  label: string;
  counter: string;
  detail: string;
  passed: boolean;
  progressPct: number;
  actionLabel?: string;
  actionTab?: "store" | "appearance" | "upgrade";
  actionHref?: string;
}

export function evaluateVerificationEligibility(params: {
  store: MerchantStore;
  config: FeaturedPricingConfig;
  completedOrdersCount: number;
  availableProductsCount: number;
  nowMs: number;
}): {
  isEligible: boolean;
  hasActiveProPlan: boolean;
  storeAgeDays: number;
  missingProfileFields: MissingProfileField[];
  checks: VerificationCheckItem[];
} {
  const { store, config, completedOrdersCount, availableProductsCount, nowMs } =
    params;

  const hasActiveProPlan = store.isPaidProActive;

  const createdMs = store.createdAt ? new Date(store.createdAt).getTime() : nowMs;
  const storeAgeDays =
    Number.isFinite(createdMs) && createdMs > 0
      ? Math.max(0, Math.floor((nowMs - createdMs) / (24 * 60 * 60 * 1000)))
      : 0;

  const missingProfileFields: MissingProfileField[] = [];
  if (!store.logoUrl.trim()) {
    missingProfileFields.push({
      key: "logo",
      label: "شعار المتجر",
      targetTab: "appearance",
    });
  }
  if (store.description.trim().length < 10) {
    missingProfileFields.push({
      key: "description",
      label: "وصف واضح للمتجر (10 أحرف فأكثر)",
      targetTab: "store",
    });
  }
  if (!store.city.trim()) {
    missingProfileFields.push({
      key: "city",
      label: "المدينة / المحافظة",
      targetTab: "store",
    });
  }
  if (!store.address.trim()) {
    missingProfileFields.push({
      key: "address",
      label: "العنوان التفصيلي",
      targetTab: "store",
    });
  }
  if (!store.workingHours.trim()) {
    missingProfileFields.push({
      key: "working_hours",
      label: "ساعات العمل",
      targetTab: "store",
    });
  }
  if (!store.whatsapp.trim()) {
    missingProfileFields.push({
      key: "whatsapp",
      label: "رقم التواصل (واتساب)",
      targetTab: "store",
    });
  }

  const checks: VerificationCheckItem[] = [];

  // 1. الباقة الاحترافية السارية
  checks.push({
    id: "pro_plan",
    label: "الباقة الاحترافية السارية",
    counter: hasActiveProPlan ? "نشط" : store.isExpired ? "منتهٍ" : "مجانية",
    detail: hasActiveProPlan
      ? "مكتمل — اشتراكك الاحترافي نشط"
      : store.isExpired
      ? "اشتراكك منتهٍ — يلزم التجديد"
      : "يلزم الترقية إلى الباقة الاحترافية السنوية",
    passed: hasActiveProPlan,
    progressPct: hasActiveProPlan ? 100 : 0,
    actionLabel: store.isExpired ? "تجديد" : "ترقية",
    actionTab: "upgrade",
  });

  // 2. عمر المتجر بالأيام
  if (config.min_store_age_days > 0) {
    const passed = storeAgeDays >= config.min_store_age_days;
    checks.push({
      id: "store_age",
      label: `عمر المتجر (${config.min_store_age_days}+ يوماً)`,
      counter: `${storeAgeDays} / ${config.min_store_age_days} يوم`,
      detail: passed
        ? `مضى ${storeAgeDays} يوماً منذ إنشاء المتجر`
        : `${storeAgeDays} / ${config.min_store_age_days} يوماً`,
      passed,
      progressPct: Math.min(
        100,
        Math.round((storeAgeDays / config.min_store_age_days) * 100)
      ),
    });
  }

  // 3. الطلبات المكتملة
  if (config.min_completed_orders > 0) {
    const passed = completedOrdersCount >= config.min_completed_orders;
    checks.push({
      id: "completed_orders",
      label: `طلبات مكتملة (${config.min_completed_orders}+)`,
      counter: `${completedOrdersCount} / ${config.min_completed_orders} طلب`,
      detail: `${completedOrdersCount} / ${config.min_completed_orders} طلب مكتمل`,
      passed,
      progressPct: Math.min(
        100,
        Math.round((completedOrdersCount / config.min_completed_orders) * 100)
      ),
      actionLabel: "الطلبات",
      actionHref: "/dashboard/orders",
    });
  }

  // 4. المنتجات المتوفرة في المخزون
  if (config.min_available_products > 0) {
    const passed = availableProductsCount >= config.min_available_products;
    checks.push({
      id: "available_products",
      label: `منتجات متوفرة (${config.min_available_products}+)`,
      counter: `${availableProductsCount} / ${config.min_available_products} منتج`,
      detail: `${availableProductsCount} / ${config.min_available_products} منتج متوفر`,
      passed,
      progressPct: Math.min(
        100,
        Math.round(
          (availableProductsCount / config.min_available_products) * 100
        )
      ),
      actionLabel: "المخزون",
      actionHref: "/dashboard/products",
    });
  }

  // 5. اكتمال هوية وبيانات المتجر
  if (config.require_complete_profile) {
    const totalFields = 6;
    const completedFields = totalFields - missingProfileFields.length;
    const passed = missingProfileFields.length === 0;
    const firstMissingTab = missingProfileFields[0]?.targetTab || "store";
    checks.push({
      id: "complete_profile",
      label: "اكتمال الهوية والبيانات",
      counter: `${completedFields} / ${totalFields}`,
      detail: passed
        ? "مكتمل"
        : missingProfileFields.map((f) => f.label).join("، "),
      passed,
      progressPct: Math.round((completedFields / totalFields) * 100),
      actionLabel: firstMissingTab === "appearance" ? "الشعار" : "استكمال",
      actionTab: firstMissingTab,
    });
  }

  const isEligible =
    store.status === "active" && checks.every((c) => c.passed);

  return {
    isEligible,
    hasActiveProPlan,
    storeAgeDays,
    missingProfileFields,
    checks,
  };
}

export type SocialPlatform = "instagram" | "tiktok" | "facebook";

/**
 * تطبيع رابط أو اسم مستخدم حساب التواصل الاجتماعي لإنتاج رابط آمن صالح للنقر
 * يقبل: https://... أو instagram.com/... أو @username أو username
 */
export function normalizeSocialUrl(
  raw: string | null | undefined,
  platform: SocialPlatform
): string | null {
  const value = (raw || "").trim();
  if (!value) return null;

  // منع البروتوكولات غير الآمنة مثل javascript: أو data:
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value) && !/^https?:\/\//i.test(value)) {
    return null;
  }

  let candidate = value;

  if (/^https?:\/\//i.test(candidate)) {
    // رابط كامل
  } else if (
    /^(www\.)?(instagram\.com|instagr\.am|tiktok\.com|vm\.tiktok\.com|facebook\.com|fb\.com|m\.facebook\.com)\//i.test(
      candidate
    )
  ) {
    candidate = `https://${candidate}`;
  } else {
    const cleanHandle = candidate.replace(/^@+/, "").replace(/\s+/g, "");
    if (!cleanHandle) return null;
    if (platform === "instagram") {
      candidate = `https://instagram.com/${cleanHandle}`;
    } else if (platform === "tiktok") {
      candidate = `https://www.tiktok.com/@${cleanHandle}`;
    } else {
      candidate = `https://facebook.com/${cleanHandle}`;
    }
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}
