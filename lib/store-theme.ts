export type StoreThemeKey =
  | "emerald"
  | "navy"
  | "burgundy"
  | "gold"
  | "violet"
  | "slate";

export interface StoreThemePalette {
  key: StoreThemeKey;
  label: string;
  hexPrimary: string;
  hexDark: string;
  hexSoft: string;
  swatch: string;
  swatchRing: string;
  announcementBg: string;
  heroBg: string;
  heroGlowA: string;
  heroGlowB: string;
  heroTintOverlay: string;
  avatarBg: string;
  avatarSoftBg: string;
  categoryText: string;
  primaryBtn: string;
  primaryBtnSoft: string;
  heroPrimaryBtn: string;
  priceText: string;
  badgeNew: string;
  cartBadge: string;
  cartQtyBg: string;
  cartQtyText: string;
  cartQtyBtnHover: string;
  accentIcon: string;
  focusBorder: string;
  activeChip: string;
  cardHoverBorder: string;
}

export const DEFAULT_STORE_THEME: StoreThemeKey = "emerald";

export const STORE_THEMES: Record<StoreThemeKey, StoreThemePalette> = {
  emerald: {
    key: "emerald",
    label: "زمردي",
    hexPrimary: "#059669",
    hexDark: "#064e3b",
    hexSoft: "#ecfdf5",
    swatch: "bg-emerald-600",
    swatchRing: "ring-emerald-500",
    announcementBg: "bg-emerald-700",
    heroBg: "bg-gradient-to-bl from-emerald-950 via-emerald-900 to-teal-900",
    heroGlowA: "bg-emerald-400/20",
    heroGlowB: "bg-teal-300/15",
    heroTintOverlay: "bg-emerald-950/35",
    avatarBg: "bg-emerald-600",
    avatarSoftBg: "bg-emerald-100 text-emerald-800",
    categoryText: "text-emerald-600",
    primaryBtn: "bg-emerald-600 hover:bg-emerald-700 text-white",
    primaryBtnSoft:
      "border-emerald-200 bg-emerald-50/80 text-emerald-700 hover:bg-emerald-100",
    heroPrimaryBtn: "bg-emerald-500 hover:bg-emerald-400 text-white",
    priceText: "text-emerald-700",
    badgeNew: "bg-emerald-600 text-white",
    cartBadge: "bg-emerald-600 text-white",
    cartQtyBg: "bg-emerald-50 border-emerald-200",
    cartQtyText: "text-emerald-800",
    cartQtyBtnHover: "hover:bg-emerald-100",
    accentIcon: "text-emerald-600",
    focusBorder: "focus:border-emerald-500",
    activeChip: "bg-emerald-600 text-white border-emerald-600",
    cardHoverBorder: "hover:border-emerald-200",
  },
  navy: {
    key: "navy",
    label: "كحلي",
    hexPrimary: "#1e40af",
    hexDark: "#172554",
    hexSoft: "#eff6ff",
    swatch: "bg-blue-900",
    swatchRing: "ring-blue-700",
    announcementBg: "bg-blue-950",
    heroBg: "bg-gradient-to-bl from-slate-950 via-blue-950 to-indigo-950",
    heroGlowA: "bg-sky-400/20",
    heroGlowB: "bg-indigo-400/15",
    heroTintOverlay: "bg-blue-950/40",
    avatarBg: "bg-blue-800",
    avatarSoftBg: "bg-blue-100 text-blue-900",
    categoryText: "text-blue-700",
    primaryBtn: "bg-blue-800 hover:bg-blue-900 text-white",
    primaryBtnSoft:
      "border-blue-200 bg-blue-50/80 text-blue-800 hover:bg-blue-100",
    heroPrimaryBtn: "bg-blue-600 hover:bg-blue-500 text-white",
    priceText: "text-blue-800",
    badgeNew: "bg-blue-800 text-white",
    cartBadge: "bg-blue-800 text-white",
    cartQtyBg: "bg-blue-50 border-blue-200",
    cartQtyText: "text-blue-900",
    cartQtyBtnHover: "hover:bg-blue-100",
    accentIcon: "text-blue-700",
    focusBorder: "focus:border-blue-600",
    activeChip: "bg-blue-800 text-white border-blue-800",
    cardHoverBorder: "hover:border-blue-200",
  },
  burgundy: {
    key: "burgundy",
    label: "عنابي",
    hexPrimary: "#9f1239",
    hexDark: "#4c0519",
    hexSoft: "#fff1f2",
    swatch: "bg-rose-800",
    swatchRing: "ring-rose-700",
    announcementBg: "bg-rose-900",
    heroBg: "bg-gradient-to-bl from-rose-950 via-red-950 to-stone-950",
    heroGlowA: "bg-rose-400/20",
    heroGlowB: "bg-pink-400/15",
    heroTintOverlay: "bg-rose-950/40",
    avatarBg: "bg-rose-800",
    avatarSoftBg: "bg-rose-100 text-rose-900",
    categoryText: "text-rose-700",
    primaryBtn: "bg-rose-800 hover:bg-rose-900 text-white",
    primaryBtnSoft:
      "border-rose-200 bg-rose-50/80 text-rose-800 hover:bg-rose-100",
    heroPrimaryBtn: "bg-rose-600 hover:bg-rose-500 text-white",
    priceText: "text-rose-800",
    badgeNew: "bg-rose-800 text-white",
    cartBadge: "bg-rose-800 text-white",
    cartQtyBg: "bg-rose-50 border-rose-200",
    cartQtyText: "text-rose-900",
    cartQtyBtnHover: "hover:bg-rose-100",
    accentIcon: "text-rose-700",
    focusBorder: "focus:border-rose-600",
    activeChip: "bg-rose-800 text-white border-rose-800",
    cardHoverBorder: "hover:border-rose-200",
  },
  gold: {
    key: "gold",
    label: "ذهبي",
    hexPrimary: "#d97706",
    hexDark: "#451a03",
    hexSoft: "#fffbeb",
    swatch: "bg-amber-600",
    swatchRing: "ring-amber-500",
    announcementBg: "bg-amber-700",
    heroBg: "bg-gradient-to-bl from-stone-950 via-amber-950 to-yellow-950",
    heroGlowA: "bg-amber-400/20",
    heroGlowB: "bg-yellow-300/15",
    heroTintOverlay: "bg-amber-950/35",
    avatarBg: "bg-amber-600",
    avatarSoftBg: "bg-amber-100 text-amber-900",
    categoryText: "text-amber-700",
    primaryBtn: "bg-amber-600 hover:bg-amber-700 text-white",
    primaryBtnSoft:
      "border-amber-200 bg-amber-50/80 text-amber-800 hover:bg-amber-100",
    heroPrimaryBtn: "bg-amber-500 hover:bg-amber-400 text-slate-950",
    priceText: "text-amber-700",
    badgeNew: "bg-amber-600 text-white",
    cartBadge: "bg-amber-600 text-white",
    cartQtyBg: "bg-amber-50 border-amber-200",
    cartQtyText: "text-amber-900",
    cartQtyBtnHover: "hover:bg-amber-100",
    accentIcon: "text-amber-600",
    focusBorder: "focus:border-amber-500",
    activeChip: "bg-amber-600 text-white border-amber-600",
    cardHoverBorder: "hover:border-amber-200",
  },
  violet: {
    key: "violet",
    label: "بنفسجي",
    hexPrimary: "#6d28d9",
    hexDark: "#2e1065",
    hexSoft: "#f5f3ff",
    swatch: "bg-violet-700",
    swatchRing: "ring-violet-600",
    announcementBg: "bg-violet-800",
    heroBg: "bg-gradient-to-bl from-slate-950 via-violet-950 to-purple-950",
    heroGlowA: "bg-violet-400/20",
    heroGlowB: "bg-fuchsia-400/15",
    heroTintOverlay: "bg-violet-950/40",
    avatarBg: "bg-violet-700",
    avatarSoftBg: "bg-violet-100 text-violet-900",
    categoryText: "text-violet-700",
    primaryBtn: "bg-violet-700 hover:bg-violet-800 text-white",
    primaryBtnSoft:
      "border-violet-200 bg-violet-50/80 text-violet-800 hover:bg-violet-100",
    heroPrimaryBtn: "bg-violet-600 hover:bg-violet-500 text-white",
    priceText: "text-violet-700",
    badgeNew: "bg-violet-700 text-white",
    cartBadge: "bg-violet-700 text-white",
    cartQtyBg: "bg-violet-50 border-violet-200",
    cartQtyText: "text-violet-900",
    cartQtyBtnHover: "hover:bg-violet-100",
    accentIcon: "text-violet-700",
    focusBorder: "focus:border-violet-600",
    activeChip: "bg-violet-700 text-white border-violet-700",
    cardHoverBorder: "hover:border-violet-200",
  },
  slate: {
    key: "slate",
    label: "فحمي",
    hexPrimary: "#1e293b",
    hexDark: "#0f172a",
    hexSoft: "#f1f5f9",
    swatch: "bg-slate-800",
    swatchRing: "ring-slate-700",
    announcementBg: "bg-slate-900",
    heroBg: "bg-gradient-to-bl from-slate-950 via-slate-900 to-zinc-900",
    heroGlowA: "bg-slate-400/15",
    heroGlowB: "bg-zinc-400/15",
    heroTintOverlay: "bg-slate-950/45",
    avatarBg: "bg-slate-800",
    avatarSoftBg: "bg-slate-200 text-slate-900",
    categoryText: "text-slate-600",
    primaryBtn: "bg-slate-900 hover:bg-slate-800 text-white",
    primaryBtnSoft:
      "border-slate-200 bg-slate-100 text-slate-800 hover:bg-slate-200",
    heroPrimaryBtn: "bg-white hover:bg-slate-100 text-slate-900",
    priceText: "text-slate-900",
    badgeNew: "bg-slate-800 text-white",
    cartBadge: "bg-slate-900 text-white",
    cartQtyBg: "bg-slate-100 border-slate-200",
    cartQtyText: "text-slate-900",
    cartQtyBtnHover: "hover:bg-slate-200",
    accentIcon: "text-slate-700",
    focusBorder: "focus:border-slate-600",
    activeChip: "bg-slate-900 text-white border-slate-900",
    cardHoverBorder: "hover:border-slate-300",
  },
};

export const STORE_THEME_LIST: StoreThemePalette[] = [
  STORE_THEMES.emerald,
  STORE_THEMES.navy,
  STORE_THEMES.burgundy,
  STORE_THEMES.gold,
  STORE_THEMES.violet,
  STORE_THEMES.slate,
];

export function isStoreThemeKey(value: unknown): value is StoreThemeKey {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(STORE_THEMES, value)
  );
}

export function getStoreTheme(color?: string | null): StoreThemePalette {
  if (isStoreThemeKey(color)) {
    return STORE_THEMES[color];
  }
  return STORE_THEMES[DEFAULT_STORE_THEME];
}
