export type ProductCurrencyCode = "YER" | "SAR" | "USD";
export type CurrencyCode = ProductCurrencyCode | "UNSPECIFIED";

export interface CurrencyOption<T extends string = CurrencyCode> {
  code: T;
  label: string;
  symbol: string;
}

export const PRODUCT_CURRENCIES: CurrencyOption<ProductCurrencyCode>[] = [
  { code: "YER", label: "ريال يمني (ر.ي)", symbol: "ر.ي" },
  { code: "SAR", label: "ريال سعودي (ر.س)", symbol: "ر.س" },
  { code: "USD", label: "دولار أمريكي ($)", symbol: "$" },
];

export const CURRENCIES: CurrencyOption<CurrencyCode>[] = [
  ...PRODUCT_CURRENCIES,
  {
    code: "UNSPECIFIED",
    label: "غير محدد (تحديد العملة لكل منتج)",
    symbol: "",
  },
];

export const DEFAULT_CURRENCY: ProductCurrencyCode = "YER";

export function isUnspecifiedCurrency(code?: string | null): boolean {
  return code === "UNSPECIFIED";
}

export function resolveProductCurrency(
  storeCurrency?: string | null,
  productCurrency?: string | null
): ProductCurrencyCode {
  if (storeCurrency === "UNSPECIFIED") {
    if (
      productCurrency === "YER" ||
      productCurrency === "SAR" ||
      productCurrency === "USD"
    ) {
      return productCurrency;
    }
    return DEFAULT_CURRENCY;
  }

  if (
    storeCurrency === "YER" ||
    storeCurrency === "SAR" ||
    storeCurrency === "USD"
  ) {
    return storeCurrency;
  }
  return DEFAULT_CURRENCY;
}

export function getCurrencySymbol(code?: string | null): string {
  switch (code) {
    case "SAR":
      return "ر.س";
    case "USD":
      return "$";
    case "YER":
    default:
      return "ر.ي";
  }
}

export function formatPrice(
  amount: number | string | null | undefined,
  currency?: string | null
): string {
  const numeric =
    typeof amount === "string" ? parseFloat(amount) : Number(amount ?? 0);
  const safe = Number.isFinite(numeric) ? numeric : 0;
  const formatted = Number.isInteger(safe)
    ? safe.toLocaleString("en-US")
    : safe.toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });

  const symbol = getCurrencySymbol(currency);
  if (currency === "USD") {
    return `$${formatted}`;
  }
  return `${formatted} ${symbol}`;
}

export interface PricedLineItem {
  price?: number | string | null;
  quantity?: number | string | null;
  line_total?: number | string | null;
  currency?: string | null;
}

/**
 * يجمع المبالغ حسب كل عملة (مفيد عندما تكون عملة المتجر «غير محدد»)
 */
export function groupTotalsByCurrency(
  items: PricedLineItem[],
  fallbackCurrency: string = DEFAULT_CURRENCY
): Array<{ currency: ProductCurrencyCode; amount: number }> {
  const map: Partial<Record<ProductCurrencyCode, number>> = {};

  for (const item of items) {
    const curr = resolveProductCurrency(
      isUnspecifiedCurrency(fallbackCurrency) ? "UNSPECIFIED" : fallbackCurrency,
      item.currency
    );
    const line =
      item.line_total !== undefined && item.line_total !== null
        ? Number(item.line_total)
        : Number(item.price ?? 0) * Number(item.quantity ?? 0);
    if (!Number.isFinite(line) || line === 0) continue;
    map[curr] = (map[curr] || 0) + line;
  }

  const order: ProductCurrencyCode[] = ["YER", "SAR", "USD"];
  return order
    .filter((c) => typeof map[c] === "number" && (map[c] || 0) > 0)
    .map((c) => ({ currency: c, amount: map[c] || 0 }));
}

export function formatCurrencyTotals(
  totals: Array<{ currency: ProductCurrencyCode; amount: number }>,
  emptyFallbackCurrency?: string | null,
  separator = " + "
): string {
  if (totals.length === 0) {
    return formatPrice(
      0,
      isUnspecifiedCurrency(emptyFallbackCurrency)
        ? DEFAULT_CURRENCY
        : emptyFallbackCurrency
    );
  }
  return totals.map((t) => formatPrice(t.amount, t.currency)).join(separator);
}

export function formatOrderTotal(
  order: { total?: number | string | null; items?: unknown },
  storeCurrency?: string | null
): string {
  if (!isUnspecifiedCurrency(storeCurrency)) {
    return formatPrice(order.total, storeCurrency);
  }

  if (Array.isArray(order.items) && order.items.length > 0) {
    const grouped = groupTotalsByCurrency(
      order.items as PricedLineItem[],
      "UNSPECIFIED"
    );
    if (grouped.length > 0) {
      return formatCurrencyTotals(grouped, DEFAULT_CURRENCY);
    }
  }

  return formatPrice(order.total, DEFAULT_CURRENCY);
}
