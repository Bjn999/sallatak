export type GiftCodeRewardType =
  | "plan_activation"
  | "extra_slots"
  | "store_featured"
  | "deposit_discount";

export type GiftCodeDiscountType = "percent" | "fixed_sar";

export type DepositRequestKind =
  | "plan_upgrade"
  | "extra_slots"
  | "store_featured";

export interface GiftCodeRedemptionItem {
  id: string;
  store_id: string;
  store_name: string;
  store_slug: string;
  status: "reserved" | "applied" | "released";
  discount_applied_sar: number;
  details: Record<string, unknown>;
  created_at: string;
}

export interface AdminGiftCodeItem {
  id: string;
  code: string;
  batch_name: string | null;
  reward_type: GiftCodeRewardType;
  plan_id: string | null;
  plan_name: string | null;
  duration_days: number | null;
  extra_slots: number | null;
  discount_type: GiftCodeDiscountType | null;
  discount_value: number | null;
  max_discount_sar: number | null;
  applicable_request_types: DepositRequestKind[];
  bypass_eligibility: boolean;
  max_uses: number;
  used_count: number;
  assigned_store_id: string | null;
  assigned_store_name: string | null;
  expires_at: string | null;
  status: "active" | "depleted" | "revoked";
  effective_status: "active" | "depleted" | "expired" | "revoked";
  note: string | null;
  created_by_name: string;
  created_at: string;
  redemptions: GiftCodeRedemptionItem[];
}

export interface GiftCodePreviewResult {
  valid: boolean;
  code: string;
  reward_type: GiftCodeRewardType;
  plan_id?: string | null;
  plan_code?: string | null;
  plan_name?: string | null;
  duration_days?: number | null;
  extra_slots?: number | null;
  current_limit?: number | null;
  projected_limit?: number | null;
  current_ends_at?: string | null;
  projected_ends_at?: string | null;
  current_featured_until?: string | null;
  projected_featured_until?: string | null;
  is_extension?: boolean;
  bypass_eligibility?: boolean;
  discount_type?: GiftCodeDiscountType | null;
  discount_value?: number | null;
  max_discount_sar?: number | null;
  applicable_request_types?: DepositRequestKind[];
  matches_request_type?: boolean;
  mismatch_reason?: string | null;
  base_amount?: number | null;
  discount_amount?: number;
  final_amount?: number | null;
  eligible: boolean;
  ineligible_reason?: string | null;
  expires_at?: string | null;
}

export interface GiftCodeRedeemResult {
  status: string;
  reward_type: GiftCodeRewardType;
  code: string;
  subscription_id?: string;
  addon_id?: string;
  duration_days?: number;
  slots_added?: number;
  new_ends_at?: string;
  new_featured_until?: string;
  new_limit?: number;
  message: string;
}

export const REWARD_TYPE_META: Record<
  GiftCodeRewardType,
  { label: string; shortLabel: string; badgeClass: string }
> = {
  plan_activation: {
    label: "تفعيل / تمديد باقة",
    shortLabel: "باقة احترافية",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  extra_slots: {
    label: "حصص منتجات إضافية",
    shortLabel: "حصص منتجات",
    badgeClass: "bg-violet-50 text-violet-700 border-violet-200",
  },
  store_featured: {
    label: "توثيق وتمييز المتجر",
    shortLabel: "توثيق متجر",
    badgeClass: "bg-sky-50 text-sky-700 border-sky-200",
  },
  deposit_discount: {
    label: "خصم على سند الإيداع",
    shortLabel: "كود خصم",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
  },
};

export const DEPOSIT_REQUEST_TYPE_LABELS: Record<DepositRequestKind, string> = {
  plan_upgrade: "ترقية / تجديد الباقة",
  extra_slots: "حزم المنتجات الإضافية",
  store_featured: "توثيق وتمييز المتجر",
};

export function normalizeGiftCodeInput(raw: string): string {
  const arabicDigits = "٠١٢٣٤٥٦٧٨٩";
  const persianDigits = "۰۱۲۳۴۵۶۷۸۹";
  let result = raw || "";
  for (let i = 0; i < 10; i++) {
    result = result
      .replaceAll(arabicDigits[i], String(i))
      .replaceAll(persianDigits[i], String(i));
  }
  return result.replace(/\s+/g, "").toUpperCase();
}

export function formatGiftDateAr(value?: string | null): string {
  if (!value) return "—";
  return new Date(value).toLocaleDateString("ar-YE", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

export function formatGiftDateTimeAr(value?: string | null): string {
  if (!value) return "—";
  return new Date(value).toLocaleString("ar-YE", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatGiftRewardSummary(item: {
  reward_type: GiftCodeRewardType;
  plan_name?: string | null;
  duration_days?: number | null;
  extra_slots?: number | null;
  discount_type?: GiftCodeDiscountType | null;
  discount_value?: number | null;
  max_discount_sar?: number | null;
}): string {
  if (item.reward_type === "plan_activation") {
    const days = Number(item.duration_days ?? 0);
    return `${item.plan_name || "الباقة الاحترافية"} · ${days} يوماً`;
  }
  if (item.reward_type === "extra_slots") {
    return `+${Number(item.extra_slots ?? 0)} منتج إضافي`;
  }
  if (item.reward_type === "store_featured") {
    return `توثيق وتمييز المتجر · ${Number(item.duration_days ?? 0)} يوماً`;
  }
  const val = Number(item.discount_value ?? 0);
  if (item.discount_type === "percent") {
    return item.max_discount_sar
      ? `خصم ${val}% (بحد أقصى ${item.max_discount_sar} ر.س)`
      : `خصم ${val}%`;
  }
  return `خصم ثابت ${val} ر.س`;
}

export function isInstantRewardType(type: GiftCodeRewardType): boolean {
  return type !== "deposit_discount";
}

export function doesInstantCodeMatchDepositKind(
  rewardType: GiftCodeRewardType,
  depositKind: DepositRequestKind
): boolean {
  return (
    (rewardType === "plan_activation" && depositKind === "plan_upgrade") ||
    (rewardType === "extra_slots" && depositKind === "extra_slots") ||
    (rewardType === "store_featured" && depositKind === "store_featured")
  );
}
