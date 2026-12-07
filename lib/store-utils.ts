import type { CurrencyCode } from "@/lib/currency";

export interface MerchantStore {
  id: string;
  name: string;
  slug: string;
  category: string;
  whatsapp: string;
  description: string;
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
