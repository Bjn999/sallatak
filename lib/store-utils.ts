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
  effectiveProductLimit: number;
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
}) {
  const isExpired =
    raw.subscriptionStatus === "expired" ||
    (raw.planCode !== "free" &&
      raw.subscriptionExpiresAt !== null &&
      new Date(raw.subscriptionExpiresAt).getTime() <= Date.now());

  const effectiveProductLimit = isExpired
    ? 50
    : raw.allowsExtraSlots && raw.subscriptionStatus === "active"
    ? raw.baseMaxProducts + raw.extraProductSlots
    : raw.baseMaxProducts;

  return { isExpired, effectiveProductLimit };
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

export interface FeaturedPricingConfig {
  monthly_price_sar: number;
  monthly_days: number;
  yearly_price_sar: number;
  yearly_days: number;
}

export const DEFAULT_FEATURED_PRICING: FeaturedPricingConfig = {
  monthly_price_sar: 15,
  monthly_days: 30,
  yearly_price_sar: 50,
  yearly_days: 365,
};

export function parseFeaturedPricing(raw: unknown): FeaturedPricingConfig {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_FEATURED_PRICING };
  const obj = raw as Record<string, unknown>;
  const monthlyPrice = Number(obj.monthly_price_sar);
  const monthlyDays = Number(obj.monthly_days);
  const yearlyPrice = Number(obj.yearly_price_sar);
  const yearlyDays = Number(obj.yearly_days);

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
