export type CurrencyCode = "YER" | "SAR" | "USD";

export interface CurrencyOption {
  code: CurrencyCode;
  label: string;
  symbol: string;
}

export const CURRENCIES: CurrencyOption[] = [
  { code: "YER", label: "ريال يمني (ر.ي)", symbol: "ر.ي" },
  { code: "SAR", label: "ريال سعودي (ر.س)", symbol: "ر.س" },
  { code: "USD", label: "دولار أمريكي ($)", symbol: "$" },
];

export const DEFAULT_CURRENCY: CurrencyCode = "YER";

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

export function formatPrice(amount: number | string | null | undefined, currency?: string | null): string {
  const numeric = typeof amount === "string" ? parseFloat(amount) : Number(amount ?? 0);
  const safe = Number.isFinite(numeric) ? numeric : 0;
  const formatted = Number.isInteger(safe)
    ? safe.toLocaleString("en-US")
    : safe.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const symbol = getCurrencySymbol(currency);
  if (currency === "USD") {
    return `$${formatted}`;
  }
  return `${formatted} ${symbol}`;
}
