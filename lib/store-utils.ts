import type { CurrencyCode } from "@/lib/currency";

export interface MerchantStore {
  id: string;
  name: string;
  slug: string;
  category: string;
  whatsapp: string;
  description: string;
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
