export type PlatformAnnouncementStyle = "offer" | "feature" | "info" | "warning";

export type PlatformAnnouncementTargetType = "all" | "segment" | "stores";

export type CustomNotificationCategory =
  | "admin_announcement"
  | "admin_offer"
  | "admin_alert";

export interface MerchantActiveAnnouncement {
  id: string;
  title: string;
  message: string;
  style: PlatformAnnouncementStyle;
  cta_label: string;
  cta_url: string;
  starts_at: string | null;
  ends_at: string | null;
  show_countdown: boolean;
  is_dismissible: boolean;
  priority: number;
}

export interface AdminPlatformAnnouncementRow {
  id: string;
  title: string;
  message: string;
  style: PlatformAnnouncementStyle;
  cta_label: string;
  cta_url: string;
  target_type: PlatformAnnouncementTargetType;
  target_plan_codes: string[];
  target_country_codes: string[];
  target_store_ids: string[];
  starts_at: string | null;
  ends_at: string | null;
  show_countdown: boolean;
  is_active: boolean;
  is_dismissible: boolean;
  priority: number;
  dismissal_count: number;
  created_by_name: string;
  created_at: string;
  updated_at: string;
}

export interface AdminNotificationCampaignRow {
  id: string;
  category: CustomNotificationCategory;
  title: string;
  body: string;
  url: string;
  target_type: PlatformAnnouncementTargetType;
  target_summary: string;
  recipient_count: number;
  read_count: number;
  push_requested: boolean;
  push_sent_count: number;
  push_failed_count: number;
  push_dispatched_at: string | null;
  admin_name: string;
  created_at: string;
}

export interface BroadcastStoreOption {
  id: string;
  name: string;
  slug: string;
  country_code: string;
  status: "active" | "suspended" | "inactive";
  owner_id: string;
  owner_name: string;
  owner_email: string;
  plan_code: string;
  plan_name: string;
  subscription_status: string;
  subscription_ends_at: string | null;
  is_expired: boolean;
  is_trial_active: boolean;
  is_featured_active: boolean;
}

export const ANNOUNCEMENT_STYLE_META: Record<
  PlatformAnnouncementStyle,
  {
    label: string;
    barClass: string;
    badgeClass: string;
    ctaClass: string;
    closeClass: string;
    countdownClass: string;
    pillPreviewClass: string;
  }
> = {
  offer: {
    label: "عرض خاص",
    barClass:
      "border-b border-emerald-200/80 bg-gradient-to-l from-emerald-600 via-emerald-600 to-teal-600 text-white",
    badgeClass: "bg-white/20 text-white",
    ctaClass:
      "bg-white text-emerald-700 hover:bg-emerald-50 shadow-xs",
    closeClass: "text-white/80 hover:bg-white/15 hover:text-white",
    countdownClass: "bg-black/20 text-white",
    pillPreviewClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  feature: {
    label: "ميزة جديدة",
    barClass:
      "border-b border-violet-200/80 bg-gradient-to-l from-violet-600 via-indigo-600 to-violet-600 text-white",
    badgeClass: "bg-white/20 text-white",
    ctaClass: "bg-white text-violet-700 hover:bg-violet-50 shadow-xs",
    closeClass: "text-white/80 hover:bg-white/15 hover:text-white",
    countdownClass: "bg-black/20 text-white",
    pillPreviewClass: "bg-violet-50 text-violet-700 border-violet-200",
  },
  info: {
    label: "إعلان عام",
    barClass: "border-b border-sky-200/80 bg-sky-50/95 text-sky-950",
    badgeClass: "bg-sky-100 text-sky-800",
    ctaClass: "bg-sky-600 text-white hover:bg-sky-700",
    closeClass: "text-sky-700/70 hover:bg-sky-100 hover:text-sky-900",
    countdownClass: "bg-sky-200/70 text-sky-900",
    pillPreviewClass: "bg-sky-50 text-sky-700 border-sky-200",
  },
  warning: {
    label: "تنبيه مهم",
    barClass: "border-b border-amber-200/90 bg-amber-50/95 text-amber-950",
    badgeClass: "bg-amber-200/70 text-amber-900",
    ctaClass: "bg-amber-600 text-white hover:bg-amber-700",
    closeClass: "text-amber-800/70 hover:bg-amber-100 hover:text-amber-950",
    countdownClass: "bg-amber-200/80 text-amber-950",
    pillPreviewClass: "bg-amber-50 text-amber-800 border-amber-200",
  },
};

export const NOTIFICATION_CATEGORY_META: Record<
  CustomNotificationCategory,
  { label: string; badgeClass: string; description: string }
> = {
  admin_announcement: {
    label: "إعلان إداري",
    badgeClass: "bg-sky-50 text-sky-700 border-sky-200",
    description: "أخبار المنصة، التحديثات، والإرشادات العامة",
  },
  admin_offer: {
    label: "عرض خاص",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
    description: "عروض الترقية، أكواد الهدايا، والمزايا الترويجية",
  },
  admin_alert: {
    label: "تنبيه مهم",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
    description: "تنبيهات عاجلة، صيانة، أو إشعارات حساب خاصة",
  },
};

export const PLAN_SEGMENT_OPTIONS = [
  { code: "free", label: "الباقة المجانية" },
  { code: "trial", label: "التجربة الاحترافية النشطة" },
  { code: "paid", label: "جميع الباقات المدفوعة النشطة" },
  { code: "basic_annual", label: "الباقة الأساسية السنوية" },
  { code: "pro_annual", label: "الباقة الاحترافية السنوية" },
  { code: "expired", label: "الاشتراكات المنتهية" },
] as const;

export const QUICK_MERCHANT_LINKS = [
  { label: "بدون رابط", url: "" },
  { label: "إدارة الاشتراك والترقية", url: "/dashboard/settings?tab=subscription" },
  { label: "إعدادات المتجر", url: "/dashboard/settings" },
  { label: "المنتجات والمخزون", url: "/dashboard/products" },
  { label: "الطلبات", url: "/dashboard/orders" },
  { label: "تطبيق الأندرويد", url: "/download" },
] as const;

export function isExternalHttpUrl(url: string): boolean {
  return /^https?:\/\//i.test(url.trim());
}

export function sanitizeActionUrl(raw?: string | null): string {
  const clean = (raw || "").trim();
  if (!clean) return "";
  if (clean.startsWith("/") && !clean.startsWith("//")) return clean;
  if (/^https?:\/\//i.test(clean)) return clean;
  return "";
}

export function isCustomAdminNotificationType(type: string): boolean {
  return (
    type === "admin_announcement" ||
    type === "admin_offer" ||
    type === "admin_alert"
  );
}

export function matchBroadcastStorePlan(
  store: BroadcastStoreOption,
  planFilter: string
): boolean {
  if (!planFilter || planFilter === "all") return true;
  const isPaidActive =
    store.plan_code !== "free" &&
    store.subscription_status === "active" &&
    !store.is_expired;
  const isFreeEffective =
    !store.is_trial_active && !store.is_expired && !isPaidActive;

  if (planFilter === "trial") return store.is_trial_active;
  if (planFilter === "expired") return store.is_expired;
  if (planFilter === "paid") return isPaidActive;
  if (planFilter === "free") return isFreeEffective;
  return isPaidActive && store.plan_code === planFilter;
}
