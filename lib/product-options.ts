export interface ProductOptionValue {
  label: string;
  price_delta: number;
  available: boolean;
}

export interface ProductOptionGroup {
  name: string;
  values: ProductOptionValue[];
}

export type SelectedOptionsMap = Record<string, string>;

export const OPTION_GROUP_NAME_MAX_LENGTH = 30;
export const OPTION_VALUE_LABEL_MAX_LENGTH = 30;
export const OPTION_PRICE_DELTA_MAX = 99_999_999.99;

export function getPlanOptionLimits(planCode?: string | null): {
  maxGroups: number;
  maxValuesPerGroup: number;
} {
  if ((planCode || "free") === "free") {
    return { maxGroups: 1, maxValuesPerGroup: 8 };
  }
  return { maxGroups: 3, maxValuesPerGroup: 15 };
}

export const PRODUCT_OPTION_PRESETS: Array<{
  title: string;
  group: ProductOptionGroup;
}> = [
  {
    title: "مقاسات (S - XL)",
    group: {
      name: "المقاس",
      values: [
        { label: "S", price_delta: 0, available: true },
        { label: "M", price_delta: 0, available: true },
        { label: "L", price_delta: 0, available: true },
        { label: "XL", price_delta: 0, available: true },
      ],
    },
  },
  {
    title: "مقاسات عبايات",
    group: {
      name: "المقاس",
      values: [
        { label: "52", price_delta: 0, available: true },
        { label: "54", price_delta: 0, available: true },
        { label: "56", price_delta: 0, available: true },
        { label: "58", price_delta: 0, available: true },
        { label: "60", price_delta: 0, available: true },
      ],
    },
  },
  {
    title: "الأحجام",
    group: {
      name: "الحجم",
      values: [
        { label: "صغير", price_delta: 0, available: true },
        { label: "وسط", price_delta: 0, available: true },
        { label: "كبير", price_delta: 0, available: true },
      ],
    },
  },
  {
    title: "الألوان",
    group: {
      name: "اللون",
      values: [
        { label: "أسود", price_delta: 0, available: true },
        { label: "أبيض", price_delta: 0, available: true },
        { label: "بيج", price_delta: 0, available: true },
        { label: "كحلي", price_delta: 0, available: true },
      ],
    },
  },
  {
    title: "حجم العبوة",
    group: {
      name: "حجم العبوة",
      values: [
        { label: "50 مل", price_delta: 0, available: true },
        { label: "100 مل", price_delta: 0, available: true },
      ],
    },
  },
];

export function normalizeProductOptions(raw: unknown): ProductOptionGroup[] {
  if (!Array.isArray(raw)) return [];
  const groups: ProductOptionGroup[] = [];
  const seenGroups = new Set<string>();

  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const name = typeof obj.name === "string" ? obj.name.trim() : "";
    if (!name) continue;
    const nameKey = name.toLowerCase();
    if (seenGroups.has(nameKey)) continue;

    const rawValues = Array.isArray(obj.values) ? obj.values : [];
    const values: ProductOptionValue[] = [];
    const seenVals = new Set<string>();

    for (const v of rawValues) {
      if (typeof v === "string") {
        const lbl = v.trim();
        if (!lbl || seenVals.has(lbl.toLowerCase())) continue;
        seenVals.add(lbl.toLowerCase());
        values.push({ label: lbl, price_delta: 0, available: true });
      } else if (v && typeof v === "object") {
        const vObj = v as Record<string, unknown>;
        const lbl = typeof vObj.label === "string" ? vObj.label.trim() : "";
        if (!lbl || seenVals.has(lbl.toLowerCase())) continue;
        seenVals.add(lbl.toLowerCase());
        const rawDelta = Number(vObj.price_delta ?? 0);
        const safeDelta =
          Number.isFinite(rawDelta) && rawDelta >= 0
            ? Math.min(Math.round(rawDelta * 100) / 100, OPTION_PRICE_DELTA_MAX)
            : 0;
        const available =
          typeof vObj.available === "boolean" ? vObj.available : true;
        values.push({ label: lbl, price_delta: safeDelta, available });
      }
    }

    if (values.length > 0) {
      seenGroups.add(nameKey);
      groups.push({ name, values });
    }
  }

  return groups;
}

export function formatSelectedOptionsLabel(
  selected?: SelectedOptionsMap | null,
  groups?: ProductOptionGroup[]
): string {
  if (!selected || typeof selected !== "object") return "";
  const orderedKeys =
    groups && groups.length > 0
      ? groups
          .map((g) => g.name)
          .filter((k) => Boolean(selected[k]?.trim()))
      : Object.keys(selected)
          .filter((k) => Boolean(selected[k]?.trim()))
          .sort((a, b) => a.localeCompare(b, "ar"));

  return orderedKeys.map((k) => `${k}: ${selected[k].trim()}`).join(" · ");
}

export function buildOrderLineKey(
  productId: string,
  selected?: SelectedOptionsMap | null
): string {
  if (!selected || typeof selected !== "object") return productId;
  const entries = Object.entries(selected)
    .map(([k, v]) => [k.trim(), String(v ?? "").trim()] as const)
    .filter(([k, v]) => k.length > 0 && v.length > 0)
    .sort(([a], [b]) => a.localeCompare(b, "en"));

  if (entries.length === 0) return productId;
  return `${productId}::${entries.map(([k, v]) => `${k}=${v}`).join("|")}`;
}

export function computeOptionUnitPrice(
  basePrice: number,
  groups: ProductOptionGroup[],
  selected?: SelectedOptionsMap | null
): number {
  let delta = 0;
  if (selected && groups.length > 0) {
    for (const g of groups) {
      const chosen = selected[g.name];
      if (!chosen) continue;
      const val = g.values.find((v) => v.label === chosen);
      if (val && Number.isFinite(val.price_delta) && val.price_delta > 0) {
        delta += val.price_delta;
      }
    }
  }
  return Math.round((Number(basePrice || 0) + delta) * 100) / 100;
}

export function hasOptionPriceVariation(groups: ProductOptionGroup[]): boolean {
  for (const g of groups) {
    const activeVals = g.values.filter((v) => v.available);
    if (activeVals.length === 0) continue;
    const first = activeVals[0].price_delta;
    if (activeVals.some((v) => v.price_delta !== first) || first > 0) {
      return true;
    }
  }
  return false;
}

export function getMinProductPrice(
  basePrice: number,
  groups: ProductOptionGroup[]
): number {
  let minDeltaSum = 0;
  for (const g of groups) {
    const activeVals = g.values.filter((v) => v.available);
    if (activeVals.length === 0) continue;
    const minGroupDelta = Math.min(...activeVals.map((v) => v.price_delta));
    minDeltaSum += Math.max(0, minGroupDelta);
  }
  return Math.round((Number(basePrice || 0) + minDeltaSum) * 100) / 100;
}

export function hasAvailableOptionCombination(
  groups: ProductOptionGroup[]
): boolean {
  if (groups.length === 0) return true;
  return groups.every((g) => g.values.some((v) => v.available));
}

export function getDefaultSelectedOptions(
  groups: ProductOptionGroup[]
): SelectedOptionsMap {
  const result: SelectedOptionsMap = {};
  for (const g of groups) {
    const avail = g.values.filter((v) => v.available);
    // إذا كان للمجموعة خيار واحد متاح فقط نحدده تلقائياً لتقليل النقرات على العميل
    if (avail.length === 1) {
      result[g.name] = avail[0].label;
    }
  }
  return result;
}
