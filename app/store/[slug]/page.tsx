"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  ArrowUpDown,
  BadgeCheck,
  Ban,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  Flame,
  Images,
  LayoutDashboard,
  MapPin,
  Megaphone,
  MessageCircle,
  Minus,
  Package,
  PackageSearch,
  Percent,
  Plus,
  Receipt,
  Search,
  Share2,
  ShoppingBag,
  Sparkles,
  Store,
  Tag,
  Timer,
  Trash2,
  Zap,
  X,
} from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import {
  CustomerCheckoutModal,
  saveCustomerToCache,
  type CheckoutCustomerData,
} from "@/components/ui/CustomerCheckoutModal";
import {
  ProductQuickViewModal,
  type StorefrontProduct,
} from "@/components/store/ProductQuickViewModal";
import {
  OrderTrackingModal,
  saveRecentOrderForStore,
} from "@/components/store/OrderTrackingModal";
import {
  OrderReceiptModal,
  type OrderReceiptData,
} from "@/components/store/OrderReceiptModal";
import { createClient } from "@/lib/supabase/client";
import {
  formatCurrencyTotals,
  formatPrice,
  groupTotalsByCurrency,
  isUnspecifiedCurrency,
  resolveProductCurrency,
} from "@/lib/currency";
import {
  COUNTRIES_SELECT_FIELDS,
  FALLBACK_COUNTRIES,
  formatDisplayPhone,
  type CountryPhoneOption,
} from "@/lib/phone";
import { normalizeProductImages } from "@/lib/upload";
import {
  buildOrderLineKey,
  computeOptionUnitPrice,
  formatSelectedOptionsLabel,
  getMinProductPrice,
  hasAvailableOptionCombination,
  hasOptionPriceVariation,
  normalizeProductOptions,
  type SelectedOptionsMap,
} from "@/lib/product-options";
import {
  computeProductDiscount,
  formatAnnouncementCountdown,
  getAnnouncementState,
  isStoreFeaturedActive,
  normalizeSocialUrl,
} from "@/lib/store-utils";
import { getStoreTheme } from "@/lib/store-theme";
import { triggerPushNotification } from "@/lib/push-client";
import { getErrorMessage } from "@/lib/utils";

function InstagramIcon({ size = 16 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
      <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
    </svg>
  );
}

function TikTokIcon({ size = 16 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5 20.1a6.34 6.34 0 0 0 10.86-4.43v-7a8.16 8.16 0 0 0 4.77 1.52v-3.4a4.85 4.85 0 0 1-1-.1z" />
    </svg>
  );
}

function FacebookIcon({ size = 16 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M14 13.5h2.5l1-4H14v-2c0-1.03 0-2 2-2h1.5V2.14c-.326-.043-1.557-.14-2.857-.14C11.928 2 10 3.657 10 6.7v2.8H7v4h3V22h4v-8.5z" />
    </svg>
  );
}

type StoreInfo = {
  id: string;
  name: string;
  slug: string;
  category: string;
  whatsapp: string;
  description: string | null;
  logo_url: string | null;
  cover_url: string | null;
  theme_color: string | null;
  announcement_text: string | null;
  announcement_enabled: boolean;
  announcement_starts_at: string | null;
  announcement_ends_at: string | null;
  announcement_show_countdown: boolean;
  working_hours: string | null;
  city: string | null;
  address: string | null;
  instagram_url: string | null;
  tiktok_url: string | null;
  facebook_url: string | null;
  is_featured: boolean;
  featured_until: string | null;
  currency: string;
  status: string;
  owner_id: string;
  dial_code: string;
};

type AvailabilityFilter = "all" | "in_stock";
type SortOption = "newest" | "best_selling" | "price_asc" | "price_desc";
const CATEGORY_ALL = "all";
const CATEGORY_BESTSELLERS = "__bestsellers__";
const CATEGORY_DEALS = "__deals__";
const CATEGORY_OTHER = "__other__";

type CartLineEntry = {
  lineKey: string;
  productId: string;
  selectedOptions: SelectedOptionsMap;
  optionsLabel: string;
  quantity: number;
};

export default function PublicStorePage() {
  const { slug } = useParams<{ slug: string }>();
  const toast = useToast();

  const [store, setStore] = useState<StoreInfo | null>(null);
  const [countries, setCountries] =
    useState<CountryPhoneOption[]>(FALLBACK_COUNTRIES);
  const [products, setProducts] = useState<StorefrontProduct[]>([]);
  const [cart, setCart] = useState<Record<string, CartLineEntry>>({});
  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [checkoutError, setCheckoutError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isOwner, setIsOwner] = useState(false);
  const [ownerBannerDismissed, setOwnerBannerDismissed] = useState(false);
  const [storeAccess, setStoreAccess] = useState({
    allowsCustomTheme: true,
    allowsCoverImage: true,
    allowsAnnouncementBar: true,
  });
  const [loading, setLoading] = useState(true);

  // أدوات التصفح التفاعلية (بحث + أقسام + فلتر + ترتيب + معاينة سريعة)
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>(CATEGORY_ALL);
  const [availability, setAvailability] = useState<AvailabilityFilter>("all");
  const [sortBy, setSortBy] = useState<SortOption>("newest");
  const [quickViewProduct, setQuickViewProduct] =
    useState<StorefrontProduct | null>(null);
  const catalogTopRef = useRef<HTMLDivElement | null>(null);
  const categoriesScrollRef = useRef<HTMLDivElement | null>(null);
  const [cardImageIdx, setCardImageIdx] = useState<Record<string, number>>({});
  const [trackingOpen, setTrackingOpen] = useState(false);
  const [trackingInitialCode, setTrackingInitialCode] = useState("");
  const [announcementDismissed, setAnnouncementDismissed] = useState(false);
  const [announcementNowMs, setAnnouncementNowMs] = useState<number>(() =>
    Date.now()
  );
  const [activeReceipt, setActiveReceipt] = useState<OrderReceiptData | null>(
    null
  );
  const [lastOrderReceipt, setLastOrderReceipt] =
    useState<OrderReceiptData | null>(null);

  useEffect(() => {
    async function loadStore() {
      try {
        const db = createClient();

        const [{ data: storeData }, { data: countriesData }] =
          await Promise.all([
            db
              .from("stores")
              .select(
                "id, name, slug, category, whatsapp, description, logo_url, cover_url, theme_color, announcement_text, announcement_enabled, announcement_starts_at, announcement_ends_at, announcement_show_countdown, working_hours, city, address, instagram_url, tiktok_url, facebook_url, is_featured, featured_until, currency, status, owner_id, countries(dial_code)"
              )
              .eq("slug", slug)
              .single(),
            db
              .from("countries")
              .select(COUNTRIES_SELECT_FIELDS)
              .eq("is_active", true)
              .order("sort_order", { ascending: true }),
          ]);

        if (countriesData && countriesData.length > 0) {
          setCountries(countriesData as CountryPhoneOption[]);
        }

        if (!storeData) {
          setLoading(false);
          return;
        }

        const countryObj = Array.isArray(storeData.countries)
          ? storeData.countries[0]
          : (storeData.countries as { dial_code?: string } | null);

        setStore({
          id: storeData.id,
          name: storeData.name,
          slug: storeData.slug,
          category: storeData.category,
          whatsapp: storeData.whatsapp,
          description: storeData.description,
          logo_url: storeData.logo_url ?? null,
          cover_url: storeData.cover_url ?? null,
          theme_color: storeData.theme_color ?? null,
          announcement_text: storeData.announcement_text ?? null,
          announcement_enabled: Boolean(storeData.announcement_enabled),
          announcement_starts_at: storeData.announcement_starts_at ?? null,
          announcement_ends_at: storeData.announcement_ends_at ?? null,
          announcement_show_countdown: Boolean(
            storeData.announcement_show_countdown
          ),
          working_hours: storeData.working_hours ?? null,
          city: storeData.city ?? null,
          address: storeData.address ?? null,
          instagram_url: storeData.instagram_url ?? null,
          tiktok_url: storeData.tiktok_url ?? null,
          facebook_url: storeData.facebook_url ?? null,
          is_featured: Boolean(storeData.is_featured),
          featured_until: storeData.featured_until ?? null,
          currency: storeData.currency || "YER",
          status: storeData.status || "active",
          owner_id: storeData.owner_id,
          dial_code: countryObj?.dial_code || "967",
        });

        const {
          data: { user },
        } = await db.auth.getUser();
        if (user && user.id === storeData.owner_id) {
          setIsOwner(true);
        }

        if ((storeData.status || "active") !== "active") {
          setProducts([]);
          return;
        }

        if (typeof window !== "undefined") {
          const urlParams = new URLSearchParams(window.location.search);
          const trackParam = urlParams.get("track");
          if (trackParam && trackParam.trim()) {
            setTrackingInitialCode(trackParam.trim());
            setTrackingOpen(true);
          }
          const catParam = urlParams.get("cat");
          if (catParam && catParam.trim()) {
            const cleanCat = catParam.trim();
            if (cleanCat === "bestsellers") {
              setSelectedCategory(CATEGORY_BESTSELLERS);
            } else if (cleanCat === "deals") {
              setSelectedCategory(CATEGORY_DEALS);
            } else if (cleanCat === "other") {
              setSelectedCategory(CATEGORY_OTHER);
            } else {
              setSelectedCategory(cleanCat);
            }
          }
        }

        const [{ data: list }, { data: accessData, error: accessErr }] =
          await Promise.all([
            db.rpc("get_public_store_products", {
              p_store_slug: slug,
            }),
            db.rpc("get_public_store_access", {
              p_store_slug: slug,
            }),
          ]);

        if (!accessErr && accessData && typeof accessData === "object") {
          const obj = accessData as Record<string, unknown>;
          const proFlag = Boolean(obj.is_pro_active);
          const brandingFlag =
            obj.allows_custom_theme !== undefined
              ? Boolean(obj.allows_custom_theme)
              : proFlag;
          setStoreAccess({
            allowsCustomTheme: brandingFlag,
            allowsCoverImage:
              obj.allows_cover_image !== undefined
                ? Boolean(obj.allows_cover_image)
                : brandingFlag,
            allowsAnnouncementBar:
              obj.allows_announcement_bar !== undefined
                ? Boolean(obj.allows_announcement_bar)
                : proFlag,
          });
        }

        if (Array.isArray(list)) {
          const nowMs = Date.now();
          const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;

          type RawPublicProduct = {
            id: string;
            product_code?: string | null;
            name: string;
            price: number | string;
            compare_at_price?: number | string | null;
            currency?: string | null;
            stock?: number | null;
            description?: string | null;
            image_url?: string | null;
            images?: string[] | null;
            options?: unknown;
            category_id?: string | null;
            category_name?: string | null;
            category_sort_order?: number | null;
            sold_count?: number | null;
            created_at?: string | null;
          };
          setProducts(
            (list as RawPublicProduct[]).map((p) => {
              const createdMs = p.created_at
                ? new Date(p.created_at).getTime()
                : 0;
              const normalizedImages = normalizeProductImages(
                p.images,
                p.image_url
              );
              return {
                id: p.id,
                product_code: p.product_code || "",
                name: p.name,
                price: Number(p.price),
                compare_at_price:
                  p.compare_at_price !== null &&
                  p.compare_at_price !== undefined
                    ? Number(p.compare_at_price)
                    : null,
                currency: resolveProductCurrency(
                  storeData.currency || "YER",
                  p.currency
                ),
                stock: Number(p.stock ?? 0),
                description: p.description ?? null,
                image_url: normalizedImages[0] ?? null,
                images: normalizedImages,
                options: normalizeProductOptions(p.options),
                category_id: p.category_id ?? null,
                category_name: p.category_name ?? null,
                category_sort_order:
                  p.category_sort_order !== undefined &&
                  p.category_sort_order !== null
                    ? Number(p.category_sort_order)
                    : null,
                sold_count: Math.max(0, Number(p.sold_count ?? 0)),
                created_at: p.created_at ?? null,
                isNew:
                  createdMs > 0 &&
                  !Number.isNaN(createdMs) &&
                  nowMs - createdMs <= sevenDaysMs,
              };
            })
          );
        }
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    }

    if (slug) loadStore();
  }, [slug]);

  // مؤقت خفيف لتحديث العدّاد التنازلي وإظهار/إخفاء الإعلان المجدول تلقائياً في وقته المحدد
  useEffect(() => {
    if (
      !store ||
      !store.announcement_enabled ||
      (!store.announcement_starts_at && !store.announcement_ends_at)
    ) {
      return;
    }

    const endMs = store.announcement_ends_at
      ? new Date(store.announcement_ends_at).getTime()
      : null;
    if (endMs !== null && !Number.isNaN(endMs) && Date.now() >= endMs) {
      return;
    }

    const intervalId = window.setInterval(() => {
      const now = Date.now();
      setAnnouncementNowMs(now);
      if (endMs !== null && !Number.isNaN(endMs) && now >= endMs) {
        window.clearInterval(intervalId);
      }
    }, 1000);

    return () => window.clearInterval(intervalId);
  }, [store]);

  const changeQty = (
    product: StorefrontProduct,
    delta: number,
    selectedOptions?: SelectedOptionsMap
  ) => {
    const productOptions = product.options || [];
    const optionsAvailable = hasAvailableOptionCombination(productOptions);
    if ((product.stock <= 0 || !optionsAvailable) && delta > 0) return;

    const cleanSelected: SelectedOptionsMap = selectedOptions
      ? { ...selectedOptions }
      : {};
    const lineKey = buildOrderLineKey(product.id, cleanSelected);
    const optionsLabel = formatSelectedOptionsLabel(
      cleanSelected,
      productOptions
    );

    setCart((prev) => {
      const current = prev[lineKey]?.quantity || 0;
      const next = Math.max(0, current + delta);
      if (next === 0) {
        const copy = { ...prev };
        delete copy[lineKey];
        return copy;
      }
      return {
        ...prev,
        [lineKey]: {
          lineKey,
          productId: product.id,
          selectedOptions: cleanSelected,
          optionsLabel,
          quantity: next,
        },
      };
    });
  };

  const changeCartLineQty = (lineKey: string, delta: number) => {
    setCart((prev) => {
      const entry = prev[lineKey];
      if (!entry) return prev;
      const next = Math.max(0, entry.quantity + delta);
      if (next === 0) {
        const copy = { ...prev };
        delete copy[lineKey];
        return copy;
      }
      return {
        ...prev,
        [lineKey]: { ...entry, quantity: next },
      };
    });
  };

  const handleQuickViewAdd = (
    product: StorefrontProduct,
    qtyToAdd: number,
    selectedOptions?: SelectedOptionsMap
  ) => {
    changeQty(product, qtyToAdd, selectedOptions);
    const optLabel = formatSelectedOptionsLabel(
      selectedOptions,
      product.options
    );
    toast.success(
      optLabel
        ? `تمت إضافة "${product.name}" (${optLabel}) إلى السلة.`
        : `تمت إضافة "${product.name}" إلى السلة.`
    );
  };

  const removeFromCart = (lineKey: string) => {
    setCart((prev) => {
      const copy = { ...prev };
      delete copy[lineKey];
      return copy;
    });
  };

  const handleShareStore = async () => {
    if (!store) return;
    const shareUrl = window.location.href;
    try {
      if (navigator.share) {
        await navigator.share({
          title: store.name,
          text:
            store.description ||
            `تسوّق الآن من متجر ${store.name} على منصة سلتك`,
          url: shareUrl,
        });
        return;
      }
      await navigator.clipboard.writeText(shareUrl);
      toast.success("تم نسخ رابط المتجر للمشاركة.");
    } catch {
      // تجاهل إلغاء المشاركة
    }
  };

  const inStockCount = useMemo(
    () => products.filter((p) => p.stock > 0).length,
    [products]
  );

  // استخراج الأقسام غير الفارغة مرتبة كما حددها التاجر
  const storeCategories = useMemo(() => {
    const map = new Map<
      string,
      { id: string; name: string; sortOrder: number; count: number }
    >();
    for (const p of products) {
      if (!p.category_id || !p.category_name) continue;
      const existing = map.get(p.category_id);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(p.category_id, {
          id: p.category_id,
          name: p.category_name,
          sortOrder: p.category_sort_order ?? 0,
          count: 1,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      a.sortOrder !== b.sortOrder
        ? a.sortOrder - b.sortOrder
        : a.name.localeCompare(b.name, "ar")
    );
  }, [products]);

  const uncategorizedCount = useMemo(
    () => products.filter((p) => !p.category_id || !p.category_name).length,
    [products]
  );

  // الأكثر مبيعاً (تلقائي من طلبات المتجر غير الملغاة)
  const bestSellersList = useMemo(
    () =>
      products
        .filter((p) => p.sold_count > 0)
        .sort((a, b) => b.sold_count - a.sold_count),
    [products]
  );

  const bestSellersCount = bestSellersList.length;

  // أعلى 3 منتجات مبيعاً تحمل شارة "الأكثر مبيعاً"
  const topBestSellerIds = useMemo(
    () => new Set(bestSellersList.slice(0, 3).map((p) => p.id)),
    [bestSellersList]
  );

  // العروض والتخفيضات التلقائية (تظهر فقط عند وجود منتج واحد على الأقل عليه خصم)
  const dealsCount = useMemo(
    () =>
      products.filter(
        (p) => computeProductDiscount(p.price, p.compare_at_price).hasDiscount
      ).length,
    [products]
  );

  const showCategoriesBar =
    storeCategories.length > 0 || bestSellersCount > 0 || dealsCount > 0;

  // التحقق من صلاحية القسم المختار (في حال فتح رابط قديم لقسم حُذف أو صار فارغاً)
  const activeCategory = useMemo(() => {
    if (selectedCategory === CATEGORY_ALL) return CATEGORY_ALL;
    if (selectedCategory === CATEGORY_BESTSELLERS) {
      return bestSellersCount > 0 ? CATEGORY_BESTSELLERS : CATEGORY_ALL;
    }
    if (selectedCategory === CATEGORY_DEALS) {
      return dealsCount > 0 ? CATEGORY_DEALS : CATEGORY_ALL;
    }
    if (selectedCategory === CATEGORY_OTHER) {
      return storeCategories.length > 0 && uncategorizedCount > 0
        ? CATEGORY_OTHER
        : CATEGORY_ALL;
    }
    return storeCategories.some((c) => c.id === selectedCategory)
      ? selectedCategory
      : CATEGORY_ALL;
  }, [
    selectedCategory,
    bestSellersCount,
    dealsCount,
    storeCategories,
    uncategorizedCount,
  ]);

  const handleSelectCategory = (nextCat: string, scrollIfBelow = false) => {
    setSelectedCategory(nextCat);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (nextCat === CATEGORY_ALL) {
        url.searchParams.delete("cat");
      } else if (nextCat === CATEGORY_BESTSELLERS) {
        url.searchParams.set("cat", "bestsellers");
      } else if (nextCat === CATEGORY_DEALS) {
        url.searchParams.set("cat", "deals");
      } else if (nextCat === CATEGORY_OTHER) {
        url.searchParams.set("cat", "other");
      } else {
        url.searchParams.set("cat", nextCat);
      }
      window.history.replaceState({}, "", url.toString());

      if (scrollIfBelow && catalogTopRef.current) {
        const rect = catalogTopRef.current.getBoundingClientRect();
        if (rect.top < 110) {
          catalogTopRef.current.scrollIntoView({
            behavior: "smooth",
            block: "start",
          });
        }
      }
    }
  };

  const activeCategoryLabel = useMemo(() => {
    if (activeCategory === CATEGORY_ALL) return "تشكيلة المنتجات";
    if (activeCategory === CATEGORY_BESTSELLERS) return "الأكثر مبيعاً";
    if (activeCategory === CATEGORY_DEALS) return "العروض والتخفيضات";
    if (activeCategory === CATEGORY_OTHER) return "أخرى";
    return (
      storeCategories.find((c) => c.id === activeCategory)?.name ||
      "تشكيلة المنتجات"
    );
  }, [activeCategory, storeCategories]);

  const displayedProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = products.filter((p) => {
      if (activeCategory === CATEGORY_BESTSELLERS) {
        if (p.sold_count <= 0) return false;
      } else if (activeCategory === CATEGORY_DEALS) {
        if (!computeProductDiscount(p.price, p.compare_at_price).hasDiscount) {
          return false;
        }
      } else if (activeCategory === CATEGORY_OTHER) {
        if (p.category_id && p.category_name) return false;
      } else if (activeCategory !== CATEGORY_ALL) {
        if (p.category_id !== activeCategory) return false;
      }

      if (availability === "in_stock" && p.stock <= 0) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.product_code.toLowerCase().includes(q) ||
        (p.description || "").toLowerCase().includes(q)
      );
    });

    if (sortBy === "price_asc") {
      return [...list].sort((a, b) => a.price - b.price);
    }
    if (sortBy === "price_desc") {
      return [...list].sort((a, b) => b.price - a.price);
    }
    if (sortBy === "best_selling" || activeCategory === CATEGORY_BESTSELLERS) {
      return [...list].sort((a, b) => b.sold_count - a.sold_count);
    }
    return list;
  }, [products, activeCategory, searchQuery, availability, sortBy]);

  // ذكاء البحث: حساب عدد النتائج في بقية الأقسام إذا لم توجد نتيجة في القسم الحالي
  const matchesAcrossAllCategories = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q || activeCategory === CATEGORY_ALL || displayedProducts.length > 0) {
      return 0;
    }
    return products.filter((p) => {
      if (availability === "in_stock" && p.stock <= 0) return false;
      return (
        p.name.toLowerCase().includes(q) ||
        p.product_code.toLowerCase().includes(q) ||
        (p.description || "").toLowerCase().includes(q)
      );
    }).length;
  }, [products, searchQuery, activeCategory, availability, displayedProducts.length]);

  const productById = useMemo(() => {
    const map = new Map<string, StorefrontProduct>();
    for (const p of products) map.set(p.id, p);
    return map;
  }, [products]);

  const cartLines = useMemo(() => {
    const lines: Array<{
      entry: CartLineEntry;
      product: StorefrontProduct;
      unitPrice: number;
    }> = [];
    for (const entry of Object.values(cart)) {
      if (entry.quantity <= 0) continue;
      const product = productById.get(entry.productId);
      if (!product) continue;
      const unitPrice = computeOptionUnitPrice(
        product.price,
        product.options,
        entry.selectedOptions
      );
      lines.push({ entry, product, unitPrice });
    }
    return lines;
  }, [cart, productById]);

  const cartQtyByProductId = useMemo(() => {
    const map: Record<string, number> = {};
    for (const line of cartLines) {
      map[line.product.id] = (map[line.product.id] || 0) + line.entry.quantity;
    }
    return map;
  }, [cartLines]);

  const cartCount = useMemo(
    () => cartLines.reduce((sum, line) => sum + line.entry.quantity, 0),
    [cartLines]
  );

  const cartTotalsFormatted = useMemo(() => {
    const selectedItems = cartLines.map((line) => ({
      price: line.unitPrice,
      quantity: line.entry.quantity,
      currency: line.product.currency,
    }));
    const grouped = groupTotalsByCurrency(
      selectedItems,
      store?.currency || "YER"
    );
    return formatCurrencyTotals(grouped, store?.currency || "YER");
  }, [cartLines, store?.currency]);

  // إجمالي التوفير في السلة من المنتجات المخفضة
  const cartSavingsFormatted = useMemo(() => {
    const savingsItems = cartLines
      .map((line) => {
        const meta = computeProductDiscount(
          line.product.price,
          line.product.compare_at_price
        );
        if (!meta.hasDiscount) return null;
        return {
          price: meta.savingsAmount,
          quantity: line.entry.quantity,
          currency: line.product.currency,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    if (savingsItems.length === 0) return null;
    const grouped = groupTotalsByCurrency(
      savingsItems,
      store?.currency || "YER"
    );
    return formatCurrencyTotals(grouped, store?.currency || "YER");
  }, [cartLines, store?.currency]);

  async function handleCheckoutSubmit(customerData: CheckoutCustomerData) {
    if (!store) return;

    const payloadItems = cartLines.map((line) => ({
      product_id: line.product.id,
      quantity: line.entry.quantity,
      ...(Object.keys(line.entry.selectedOptions).length > 0
        ? { selected_options: line.entry.selectedOptions }
        : {}),
    }));

    if (payloadItems.length === 0) {
      setCheckoutError("السلة فارغة.");
      return;
    }

    setIsSubmitting(true);
    setCheckoutError("");

    let clientDeviceId: string | null = null;
    if (typeof window !== "undefined") {
      try {
        const storageKey = "sallatak_device_id";
        const fromStorage = window.localStorage.getItem(storageKey);
        const cookieMatch = document.cookie.match(
          /(?:^|;\s*)sallatak_device_id=([a-zA-Z0-9_-]+)/
        );
        const fromCookie = cookieMatch ? cookieMatch[1] : null;
        let resolved = (fromStorage || fromCookie || "").trim();
        if (!resolved || resolved.length < 12) {
          resolved =
            typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
              ? crypto.randomUUID().replace(/-/g, "")
              : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 14)}`;
        }
        window.localStorage.setItem(storageKey, resolved);
        document.cookie = `${storageKey}=${resolved}; Max-Age=31536000; Path=/; SameSite=Lax`;
        clientDeviceId = resolved;
      } catch {
        // تجاهل قيود التخزين المحلي
      }
    }

    try {
      const db = createClient();
      const { data: orderResult, error } = await db.rpc("place_order", {
        p_store_slug: store.slug,
        p_customer_name: customerData.name,
        p_customer_phone: customerData.localPhone,
        p_customer_address: customerData.address || null,
        p_items: payloadItems,
        p_dial_code: customerData.dialCode,
        p_device_id: clientDeviceId,
      });

      if (error) {
        throw new Error(error.message || "تعذر إتمام الطلب، حاول مرة أخرى.");
      }

      if (orderResult?.order_id) {
        triggerPushNotification({
          event: "new_order",
          orderId: String(orderResult.order_id),
        });
      }

      saveCustomerToCache(
        {
          name: customerData.name,
          dialCode: customerData.dialCode,
          localPhone: customerData.localPhone,
          address: customerData.address,
        },
        store.slug
      );

      const verifiedItems: Array<{
        product_code?: string | null;
        name: string;
        options_label?: string | null;
        quantity: number;
        price: number;
        currency?: string;
        line_total: number;
      }> = orderResult?.items || [];

      const storeCurr = orderResult?.currency || store.currency;
      const orderCode = orderResult?.order_code || "";
      if (orderCode) {
        saveRecentOrderForStore(store.slug, orderCode);
      }
      const verifiedCustomerPhone = formatDisplayPhone(
        orderResult?.customer_phone || customerData.phone
      );
      const storeWhatsapp = String(
        orderResult?.store_whatsapp || store.whatsapp
      ).replace(/\D/g, "");

      const receiptItems = verifiedItems.map((item) => {
        const itemCurr = resolveProductCurrency(storeCurr, item.currency);
        const unitPrice = Number(item.price ?? 0);
        const qty = Number(item.quantity ?? 1);
        const lineTotal =
          item.line_total !== undefined && item.line_total !== null
            ? Number(item.line_total)
            : unitPrice * qty;
        return {
          productCode: item.product_code ?? null,
          name: item.name,
          optionsLabel: item.options_label ?? null,
          quantity: qty,
          price: unitPrice,
          currency: itemCurr,
          lineTotal,
        };
      });

      const totalDisplay = isUnspecifiedCurrency(storeCurr)
        ? formatCurrencyTotals(
            groupTotalsByCurrency(verifiedItems, "UNSPECIFIED"),
            "YER"
          )
        : formatPrice(Number(orderResult?.total ?? 0), storeCurr);

      // حساب خصم العروض (إن وجد) لعرضه في الفاتورة
      const discountLines = cartLines
        .map((line) => {
          const meta = computeProductDiscount(
            line.product.price,
            line.product.compare_at_price
          );
          if (!meta.hasDiscount) return null;
          return {
            price: meta.savingsAmount,
            quantity: line.entry.quantity,
            currency: resolveProductCurrency(storeCurr, line.product.currency),
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      const discountDisplay =
        discountLines.length > 0
          ? formatCurrencyTotals(
              groupTotalsByCurrency(discountLines, storeCurr),
              storeCurr
            )
          : null;

      const subtotalBeforeDiscountDisplay =
        discountLines.length > 0
          ? formatCurrencyTotals(
              groupTotalsByCurrency(
                cartLines.map((line) => {
                  const unitPrice = computeOptionUnitPrice(
                    line.product.price,
                    line.product.options,
                    line.entry.selectedOptions
                  );
                  const meta = computeProductDiscount(
                    line.product.price,
                    line.product.compare_at_price
                  );
                  return {
                    price:
                      unitPrice + (meta.hasDiscount ? meta.savingsAmount : 0),
                    quantity: line.entry.quantity,
                    currency: resolveProductCurrency(
                      storeCurr,
                      line.product.currency
                    ),
                  };
                }),
                storeCurr
              ),
              storeCurr
            )
          : null;

      // رسالة واتساب اختيارية مختصرة في حال رغب العميل بالتواصل مع المتجر
      const optionalWhatsappText = [
        `مرحباً ${store.name}، قمت بتسجيل الطلب رقم ${orderCode} بقيمة ${totalDisplay}.`,
        `الاسم: ${customerData.name}`,
        customerData.address ? `العنوان: ${customerData.address}` : "",
      ]
        .filter(Boolean)
        .join("\n");

      const whatsappUrl = storeWhatsapp
        ? `https://wa.me/${storeWhatsapp}?text=${encodeURIComponent(
            optionalWhatsappText
          )}`
        : null;

      const receipt: OrderReceiptData = {
        orderCode: orderCode || "#ORDER",
        createdAt: new Date().toISOString(),
        variant: "customer_receipt",
        orderStatus: "new",
        storeName: store.name,
        storeCategory: store.category,
        storeSlug: store.slug,
        storeLogoUrl: store.logo_url,
        storeThemeColor: store.theme_color,
        storeWhatsapp: storeWhatsapp ? formatDisplayPhone(storeWhatsapp) : null,
        storeCity: store.city,
        isVerifiedStore: isStoreFeaturedActive(
          store.is_featured,
          store.featured_until
        ),
        customerName: customerData.name,
        customerPhoneDisplay: verifiedCustomerPhone,
        customerPhoneRaw: orderResult?.customer_phone || customerData.phone,
        customerAddress: customerData.address,
        items: receiptItems,
        subtotalBeforeDiscountDisplay,
        discountDisplay,
        totalDisplay,
        whatsappUrl,
      };

      setCart({});
      setCheckoutOpen(false);
      setCartOpen(false);
      setLastOrderReceipt(receipt);
      setActiveReceipt(receipt);
      toast.success(`تم تسجيل طلبك ${orderCode} بنجاح!`);
    } catch (err: unknown) {
      setCheckoutError(getErrorMessage(err, "حدث خطأ أثناء إرسال الطلب."));
    } finally {
      setIsSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div
        className="flex min-h-screen items-center justify-center bg-[#f9fbfa]"
        dir="rtl"
      >
        <div className="flex flex-col items-center gap-3">
          <div className="h-10 w-10 animate-spin rounded-full border-4 border-slate-200 border-t-emerald-600" />
          <p className="text-sm font-bold text-slate-500">
            جارٍ تجهيز المتجر...
          </p>
        </div>
      </div>
    );
  }

  if (!store) {
    return (
      <main
        className="flex min-h-screen flex-col items-center justify-center gap-4 bg-slate-50 p-6 text-center"
        dir="rtl"
      >
        <Store size={48} className="text-slate-300" />
        <h1 className="text-2xl font-black text-slate-800">المتجر غير موجود</h1>
        <p className="text-sm text-slate-500">
          تأكد من صحة الرابط أو عد إلى الصفحة الرئيسية لمنصة سلتك.
        </p>
        <Button asChild>
          <Link href="/">العودة للرئيسية</Link>
        </Button>
      </main>
    );
  }

  if (store.status !== "active") {
    return (
      <main
        className="flex min-h-screen flex-col items-center justify-center gap-4 bg-slate-50 p-6 text-center"
        dir="rtl"
      >
        <div className="grid h-16 w-16 place-items-center rounded-2xl bg-rose-50 text-rose-500">
          <Ban size={34} />
        </div>
        <h1 className="text-2xl font-black text-slate-800">
          هذا المتجر موقوف مؤقتاً
        </h1>
        <p className="max-w-md text-sm leading-6 text-slate-500">
          عذراً، متجر <b>{store.name}</b> غير متاح للطلب حالياً.
        </p>
        <div className="mt-2 flex flex-wrap items-center justify-center gap-3">
          <Button asChild>
            <Link href="/">العودة للرئيسية</Link>
          </Button>
          {isOwner && (
            <Button variant="outline" asChild>
              <Link href="/dashboard">الذهاب للوحة التحكم</Link>
            </Button>
          )}
        </div>
      </main>
    );
  }

  const effectiveThemeColor = storeAccess.allowsCustomTheme
    ? store.theme_color
    : "emerald";
  const effectiveCoverUrl = storeAccess.allowsCoverImage
    ? store.cover_url
    : null;
  const theme = getStoreTheme(effectiveThemeColor);
  const storeInitial = store.name.trim().charAt(0) || "م";
  const cleanStoreWhatsapp = store.whatsapp.replace(/\D/g, "");
  const directWhatsappUrl = cleanStoreWhatsapp
    ? `https://wa.me/${cleanStoreWhatsapp}?text=${encodeURIComponent(
        `مرحباً ${store.name}، لدي استفسار بخصوص منتجاتكم.`
      )}`
    : null;

  const isVerifiedStore = isStoreFeaturedActive(
    store.is_featured,
    store.featured_until
  );

  const announcementMessage = store.announcement_text?.trim() || "";
  const announcementState = getAnnouncementState(
    {
      enabled: store.announcement_enabled,
      text: announcementMessage,
      startsAt: store.announcement_starts_at,
      endsAt: store.announcement_ends_at,
    },
    announcementNowMs
  );
  const showAnnouncement =
    storeAccess.allowsAnnouncementBar &&
    announcementState.isVisible &&
    !announcementDismissed;
  const announcementCountdown =
    store.announcement_show_countdown &&
    announcementState.remainingMs !== null &&
    announcementState.remainingMs > 0
      ? formatAnnouncementCountdown(announcementState.remainingMs)
      : null;

  const instagramHref = normalizeSocialUrl(store.instagram_url, "instagram");
  const tiktokHref = normalizeSocialUrl(store.tiktok_url, "tiktok");
  const facebookHref = normalizeSocialUrl(store.facebook_url, "facebook");

  const locationDisplay = [store.city?.trim(), store.address?.trim()]
    .filter(Boolean)
    .join(" — ");
  const workingHoursDisplay = store.working_hours?.trim() || "";
  const hasFooterExtras = Boolean(
    locationDisplay ||
      workingHoursDisplay ||
      instagramHref ||
      tiktokHref ||
      facebookHref
  );

  return (
    <main className="flex min-h-screen flex-col bg-[#f8faf9]" dir="rtl">
      {/* شريط معاينة المالك (يظهر لصاحب المتجر فقط) */}
      {isOwner && !ownerBannerDismissed && (
        <div className="relative border-b border-slate-800 bg-slate-900 text-slate-100">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-2 pl-10 text-xs sm:px-6 sm:pl-12">
            <div className="flex items-center gap-2 leading-5">
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[11px] font-black text-emerald-300">
                <Eye size={12} />
                وضع المالك
              </span>
              <span className="font-bold text-slate-200">
                أنت تتصفح متجرك بصفتك المالك — يمكنك تجربة الطلب أو تسجيل طلب
                نيابةً عن عميل، وتذكّر إلغاء الطلبات التجريبية حتى لا تؤثر على
                تقاريرك.
              </span>
            </div>
            <Link
              href="/dashboard"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1 text-[11px] font-black text-white hover:bg-white/20 transition"
            >
              <LayoutDashboard size={13} />
              العودة للوحة التحكم
            </Link>
          </div>
          <button
            type="button"
            onClick={() => setOwnerBannerDismissed(true)}
            className="absolute left-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white transition cursor-pointer"
            aria-label="إخفاء شريط المالك"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* شريط الإعلان العلوي الخفيف */}
      {showAnnouncement && (
        <div className={`relative text-white ${theme.announcementBg}`}>
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-center gap-x-2.5 gap-y-1 px-10 py-2.5 text-center text-xs font-bold sm:text-sm">
            <span className="inline-flex items-center gap-1.5">
              <Megaphone size={15} className="shrink-0 text-white/85" />
              <span className="leading-5">{announcementMessage}</span>
            </span>
            {announcementCountdown && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-white/20 bg-white/15 px-2.5 py-0.5 text-[11px] font-black text-white backdrop-blur-xs">
                <Timer size={12} className="shrink-0" />
                <span>ينتهي خلال</span>
                <span dir="ltr" className="font-mono">
                  {announcementCountdown}
                </span>
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setAnnouncementDismissed(true)}
            className="absolute left-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-white/80 hover:bg-white/15 hover:text-white transition cursor-pointer"
            aria-label="إخفاء شريط الإعلان"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* الشريط العلوي المثبّت */}
      <header className="sticky top-0 z-20 border-b border-slate-200/70 bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-2 px-3 sm:h-16 sm:gap-3 sm:px-4 md:px-8">
          <div className="flex items-center gap-2 min-w-0 sm:gap-2.5">
            {store.logo_url ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={store.logo_url}
                alt={store.name}
                className="h-9 w-9 shrink-0 rounded-xl object-cover bg-white ring-1 ring-slate-200/80 shadow-xs sm:h-10 sm:w-10 sm:rounded-2xl"
              />
            ) : (
              <span
                className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl text-sm font-black text-white shadow-xs sm:h-10 sm:w-10 sm:rounded-2xl sm:text-base ${theme.avatarBg}`}
              >
                {storeInitial}
              </span>
            )}
            <div className="min-w-0">
              <p className="flex items-center gap-1 text-sm font-black text-slate-900 sm:gap-1.5 sm:text-base">
                <span className="truncate">{store.name}</span>
                {isVerifiedStore && (
                  <span
                    className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-sky-50 px-1.5 py-0.5 text-[10px] font-black text-sky-700 ring-1 ring-sky-200/80"
                    title="متجر موثّق ومعتمد على سلتك"
                  >
                    <BadgeCheck size={12} className="text-sky-600 sm:h-[13px] sm:w-[13px]" />
                    <span className="hidden sm:inline">موثّق</span>
                  </span>
                )}
              </p>
              <p className={`truncate text-[10px] font-bold sm:text-[11px] ${theme.categoryText}`}>
                {store.category}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {isOwner && (
              <Link
                href="/dashboard"
                className={`grid h-9 w-9 place-items-center rounded-xl border transition sm:flex sm:h-10 sm:w-auto sm:items-center sm:gap-1.5 sm:px-3 sm:text-xs sm:font-bold ${theme.primaryBtnSoft}`}
                title="لوحة التحكم"
              >
                <LayoutDashboard size={15} />
                <span className="hidden sm:inline">لوحة التحكم</span>
              </Link>
            )}

            <button
              type="button"
              onClick={() => {
                setTrackingInitialCode("");
                setTrackingOpen(true);
              }}
              className={`flex h-9 items-center gap-1 rounded-xl border px-2 transition cursor-pointer sm:h-10 sm:gap-1.5 sm:px-3 ${theme.primaryBtnSoft}`}
              title="تتبع حالة طلبك"
            >
              <PackageSearch size={15} />
              <span className="text-[11px] font-bold sm:text-xs">تتبع طلبك</span>
            </button>

            <button
              type="button"
              onClick={handleShareStore}
              className="grid h-9 w-9 place-items-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition cursor-pointer sm:flex sm:h-10 sm:w-auto sm:items-center sm:gap-1.5 sm:px-3"
              title="مشاركة رابط المتجر"
            >
              <Share2 size={15} />
              <span className="hidden text-xs font-bold sm:inline">مشاركة</span>
            </button>

            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="relative flex h-9 items-center gap-1.5 rounded-xl bg-slate-900 px-2.5 text-white shadow-sm hover:bg-slate-800 transition cursor-pointer sm:h-10 sm:gap-2 sm:px-3.5"
            >
              <ShoppingBag size={16} />
              <span className="hidden text-xs font-bold sm:inline">السلة</span>
              {cartCount > 0 && (
                <span
                  className={`grid h-4.5 min-w-4.5 place-items-center rounded-full px-1 text-[10px] font-black sm:h-5 sm:min-w-5 sm:px-1.5 ${theme.cartBadge}`}
                >
                  {cartCount}
                </span>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* واجهة المتجر الترحيبية (Hero) */}
      <section
        className={`relative overflow-hidden text-white ${
          effectiveCoverUrl ? "bg-slate-900" : theme.heroBg
        }`}
      >
        {effectiveCoverUrl ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={effectiveCoverUrl}
              alt={`غلاف ${store.name}`}
              className="absolute inset-0 h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/55 to-slate-950/35" />
            <div className={`absolute inset-0 ${theme.heroTintOverlay}`} />
          </>
        ) : (
          <>
            {/* زخارف ضوئية ناعمة */}
            <div
              className={`pointer-events-none absolute -top-24 -left-24 h-80 w-80 rounded-full blur-3xl ${theme.heroGlowA}`}
            />
            <div
              className={`pointer-events-none absolute -bottom-24 right-10 h-72 w-72 rounded-full blur-3xl ${theme.heroGlowB}`}
            />
          </>
        )}

        <div className="relative mx-auto max-w-7xl px-4 pb-12 pt-6 sm:pb-16 sm:pt-10 md:px-8 md:pb-20 md:pt-14">
          <div className="flex flex-col gap-4 sm:gap-6 md:flex-row md:items-end md:justify-between">
            <div className="max-w-2xl">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/15 px-2.5 py-0.5 text-[11px] font-bold text-white backdrop-blur-xs sm:px-3 sm:py-1 sm:text-xs">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse sm:h-2 sm:w-2" />
                  مفتوح للطلب الآن
                </span>
                <span className="rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[11px] font-bold text-slate-100 backdrop-blur-xs sm:px-3 sm:py-1 sm:text-xs">
                  {store.category}
                </span>
                {isVerifiedStore && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-sky-400/40 bg-sky-500/20 px-2.5 py-0.5 text-[11px] font-black text-sky-200 backdrop-blur-xs sm:px-3 sm:py-1 sm:text-xs">
                    <BadgeCheck size={13} className="text-sky-300 sm:h-3.5 sm:w-3.5" />
                    متجر موثّق
                  </span>
                )}
              </div>

              <div className="mt-3 flex items-center gap-3 sm:mt-4 sm:gap-4">
                {store.logo_url && (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={store.logo_url}
                    alt={store.name}
                    className="h-14 w-14 shrink-0 rounded-2xl object-cover bg-white/95 p-0.5 ring-2 ring-white/40 shadow-lg sm:h-16 sm:w-16"
                  />
                )}
                <h1 className="text-2xl font-black tracking-tight text-white sm:text-3xl md:text-5xl">
                  {store.name}
                </h1>
              </div>

              <p className="mt-2 text-xs leading-6 text-slate-100/90 sm:mt-3 sm:text-sm sm:leading-7 md:text-base">
                {store.description ||
                  "مرحباً بك في متجرنا! تصفّح أحدث المنتجات المختارة بعناية، أضف ما يعجبك إلى السلة، وأرسل طلبك بكل سهولة خلال ثوانٍ."}
              </p>

              {(store.city?.trim() || workingHoursDisplay) && (
                <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] font-bold text-slate-100/90 sm:mt-4 sm:gap-x-4 sm:text-xs">
                  {store.city?.trim() && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 backdrop-blur-xs sm:gap-1.5 sm:px-3">
                      <MapPin size={12} className="text-white/85 sm:h-[13px] sm:w-[13px]" />
                      {store.city.trim()}
                    </span>
                  )}
                  {workingHoursDisplay && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 backdrop-blur-xs sm:gap-1.5 sm:px-3">
                      <Clock size={12} className="text-white/85 sm:h-[13px] sm:w-[13px]" />
                      {workingHoursDisplay}
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* أزرار الإجراءات السريعة — صف متوازن ومضغوط في الهواتف */}
            <div
              className={`grid gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-2.5 ${
                directWhatsappUrl ? "grid-cols-3" : "grid-cols-2"
              }`}
            >
              {directWhatsappUrl && (
                <a
                  href={directWhatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-xl px-2.5 text-[11px] font-black shadow-md shadow-black/20 transition sm:h-11 sm:gap-2 sm:rounded-2xl sm:px-5 sm:text-sm ${theme.heroPrimaryBtn}`}
                >
                  <MessageCircle size={14} className="shrink-0 sm:h-[17px] sm:w-[17px]" />
                  <span className="sm:hidden">واتساب</span>
                  <span className="hidden sm:inline">تواصل عبر واتساب</span>
                </a>
              )}
              <button
                type="button"
                onClick={() => {
                  setTrackingInitialCode("");
                  setTrackingOpen(true);
                }}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-white/25 bg-white/10 px-2.5 text-[11px] font-bold text-white backdrop-blur hover:bg-white/20 transition cursor-pointer sm:h-11 sm:gap-2 sm:rounded-2xl sm:px-4 sm:text-sm"
              >
                <PackageSearch size={14} className="shrink-0 sm:h-4 sm:w-4" />
                <span>تتبع طلبك</span>
              </button>
              <button
                type="button"
                onClick={handleShareStore}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-white/25 bg-white/10 px-2.5 text-[11px] font-bold text-white backdrop-blur hover:bg-white/20 transition cursor-pointer sm:h-11 sm:gap-2 sm:rounded-2xl sm:px-4 sm:text-sm"
              >
                <Share2 size={14} className="shrink-0 sm:h-4 sm:w-4" />
                <span className="sm:hidden">مشاركة</span>
                <span className="hidden sm:inline">مشاركة المتجر</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* شريط المزايا والثقة المتداخل مع الهيرو — مريح ومتوازن في الهواتف */}
      <div className="relative z-10 mx-auto -mt-6 w-full max-w-7xl px-3 sm:-mt-8 sm:px-4 md:px-8">
        <div className="grid grid-cols-3 divide-x divide-x-reverse divide-slate-100 rounded-2xl border border-slate-200/80 bg-white py-3 shadow-lg shadow-slate-900/5 sm:divide-x-0 sm:gap-4 sm:rounded-3xl sm:p-5">
          <div className="flex flex-col items-center gap-1.5 px-2 text-center sm:flex-row sm:items-center sm:gap-3 sm:px-0 sm:text-right">
            <span
              className={`grid h-8 w-8 shrink-0 place-items-center rounded-xl sm:h-10 sm:w-10 sm:rounded-2xl ${theme.avatarSoftBg}`}
            >
              <Package size={16} className="sm:h-[19px] sm:w-[19px]" />
            </span>
            <div className="min-w-0">
              <p className="text-[11px] font-black leading-4 text-slate-900 sm:text-sm sm:leading-5">
                {inStockCount} منتج متوفر
              </p>
              <p className="hidden text-[11px] text-slate-400 sm:block">
                تشكيلة محدثة وجاهزة للطلب
              </p>
            </div>
          </div>

          <div className="flex flex-col items-center gap-1.5 px-2 text-center sm:flex-row sm:items-center sm:gap-3 sm:px-0 sm:text-right">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-amber-50 text-amber-600 sm:h-10 sm:w-10 sm:rounded-2xl">
              <Zap size={16} className="sm:h-[19px] sm:w-[19px]" />
            </span>
            <div className="min-w-0">
              <p className="text-[11px] font-black leading-4 text-slate-900 sm:text-sm sm:leading-5">
                طلب سريع وفوري
              </p>
              <p className="hidden text-[11px] text-slate-400 sm:block">
                أضف للسلة وأكّد بضغطة زر
              </p>
            </div>
          </div>

          <div className="flex flex-col items-center gap-1.5 px-2 text-center sm:flex-row sm:items-center sm:gap-3 sm:px-0 sm:text-right">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-sky-50 text-sky-600 sm:h-10 sm:w-10 sm:rounded-2xl">
              <MessageCircle size={16} className="sm:h-[19px] sm:w-[19px]" />
            </span>
            <div className="min-w-0">
              <p className="text-[11px] font-black leading-4 text-slate-900 sm:text-sm sm:leading-5">
                تواصل مباشر
              </p>
              <p className="hidden text-[11px] text-slate-400 sm:block">
                رد سريع من صاحب المتجر عبر واتساب
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* شريط الأقسام الأفقي المثبت للتصفح السريع */}
      {showCategoriesBar && (
        <nav
          aria-label="أقسام المتجر"
          className="sticky top-14 z-10 mt-6 border-y border-slate-200/70 bg-white/95 backdrop-blur-md shadow-xs sm:top-16"
        >
          <div className="mx-auto max-w-7xl px-3 py-2.5 sm:px-4 md:px-8">
            <div
              ref={categoriesScrollRef}
              className="no-scrollbar flex items-center gap-2 overflow-x-auto scroll-smooth snap-x"
            >
              <button
                type="button"
                onClick={() => handleSelectCategory(CATEGORY_ALL, true)}
                className={`snap-start inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-black transition cursor-pointer sm:px-4 sm:py-2 ${
                  activeCategory === CATEGORY_ALL
                    ? `${theme.activeChip} shadow-xs`
                    : "border-slate-200/90 bg-slate-50/80 text-slate-700 hover:bg-slate-100"
                }`}
              >
                <span>الكل</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-black ${
                    activeCategory === CATEGORY_ALL
                      ? "bg-white/20 text-white"
                      : "bg-slate-200/80 text-slate-600"
                  }`}
                >
                  {products.length}
                </span>
              </button>

              {dealsCount > 0 && (
                <button
                  type="button"
                  onClick={() => handleSelectCategory(CATEGORY_DEALS, true)}
                  className={`snap-start inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-black transition cursor-pointer sm:px-4 sm:py-2 ${
                    activeCategory === CATEGORY_DEALS
                      ? `${theme.activeChip} shadow-xs`
                      : "border-rose-200/90 bg-rose-50/70 text-rose-700 hover:bg-rose-100/70"
                  }`}
                >
                  <Tag
                    size={13}
                    className={
                      activeCategory === CATEGORY_DEALS
                        ? "text-white"
                        : "text-rose-500"
                    }
                  />
                  <span>العروض</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-black ${
                      activeCategory === CATEGORY_DEALS
                        ? "bg-white/20 text-white"
                        : "bg-rose-200/70 text-rose-800"
                    }`}
                  >
                    {dealsCount}
                  </span>
                </button>
              )}

              {bestSellersCount > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    handleSelectCategory(CATEGORY_BESTSELLERS, true)
                  }
                  className={`snap-start inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-black transition cursor-pointer sm:px-4 sm:py-2 ${
                    activeCategory === CATEGORY_BESTSELLERS
                      ? `${theme.activeChip} shadow-xs`
                      : "border-orange-200/90 bg-orange-50/70 text-orange-700 hover:bg-orange-100/70"
                  }`}
                >
                  <Flame
                    size={13}
                    className={
                      activeCategory === CATEGORY_BESTSELLERS
                        ? "text-white"
                        : "text-orange-500"
                    }
                  />
                  <span>الأكثر مبيعاً</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-black ${
                      activeCategory === CATEGORY_BESTSELLERS
                        ? "bg-white/20 text-white"
                        : "bg-orange-200/70 text-orange-800"
                    }`}
                  >
                    {bestSellersCount}
                  </span>
                </button>
              )}

              {storeCategories.map((cat) => {
                const isActive = activeCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => handleSelectCategory(cat.id, true)}
                    className={`snap-start inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-black transition cursor-pointer sm:px-4 sm:py-2 ${
                      isActive
                        ? `${theme.activeChip} shadow-xs`
                        : "border-slate-200/90 bg-white text-slate-700 hover:bg-slate-50 hover:border-slate-300"
                    }`}
                  >
                    <span>{cat.name}</span>
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-black ${
                        isActive
                          ? "bg-white/20 text-white"
                          : "bg-slate-100 text-slate-500"
                      }`}
                    >
                      {cat.count}
                    </span>
                  </button>
                );
              })}

              {storeCategories.length > 0 && uncategorizedCount > 0 && (
                <button
                  type="button"
                  onClick={() => handleSelectCategory(CATEGORY_OTHER, true)}
                  className={`snap-start inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-black transition cursor-pointer sm:px-4 sm:py-2 ${
                    activeCategory === CATEGORY_OTHER
                      ? `${theme.activeChip} shadow-xs`
                      : "border-slate-200/90 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  <span>أخرى</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-black ${
                      activeCategory === CATEGORY_OTHER
                        ? "bg-white/20 text-white"
                        : "bg-slate-100 text-slate-500"
                    }`}
                  >
                    {uncategorizedCount}
                  </span>
                </button>
              )}
            </div>
          </div>
        </nav>
      )}

      {/* قسم الكتالوج والمنتجات */}
      <section
        ref={catalogTopRef}
        className={`mx-auto w-full max-w-7xl flex-1 scroll-mt-32 px-4 pb-24 md:px-8 ${
          showCategoriesBar ? "pt-6 md:pt-7" : "pt-8 md:pt-10"
        }`}
      >
        {/* شريط تأكيد آخر طلب مع زر عرض الفاتورة والتتبع السريع */}
        {lastOrderReceipt && (
          <div className={`mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3.5 text-sm shadow-xs ${theme.cartQtyBg}`}>
            <div className="flex items-center gap-2.5 min-w-0">
              <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl text-white ${theme.avatarBg}`}>
                <CheckCircle2 size={18} />
              </span>
              <div className="min-w-0">
                <p className="font-black text-slate-900">
                  تم تسجيل طلبك رقم{" "}
                  <span dir="ltr" className={`font-mono ${theme.priceText}`}>
                    {lastOrderReceipt.orderCode}
                  </span>{" "}
                  بنجاح!
                </p>
                <p className="text-xs text-slate-600">
                  يمكنك عرض فاتورة طلبك أو حفظها كصورة أو متابعة حالتها في أي وقت.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveReceipt(lastOrderReceipt)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-black transition cursor-pointer ${theme.primaryBtn}`}
              >
                <Receipt size={15} />
                عرض الفاتورة
              </button>
              <button
                type="button"
                onClick={() => {
                  setTrackingInitialCode(lastOrderReceipt.orderCode);
                  setTrackingOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
              >
                <PackageSearch size={14} />
                تتبع الطلب
              </button>
              <button
                type="button"
                onClick={() => setLastOrderReceipt(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-white/70 hover:text-slate-800 cursor-pointer"
                aria-label="إخفاء الإشعار"
              >
                <X size={16} />
              </button>
            </div>
          </div>
        )}

        {/* شريط البحث والفلترة والترتيب */}
        <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/70 bg-white p-3.5 shadow-xs lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1 lg:max-w-md">
            <Search
              size={17}
              className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث باسم المنتج، رقمه (P-1001)، أو الوصف..."
              className={`h-11 w-full rounded-xl border border-slate-200 bg-slate-50 pr-10 pl-9 text-sm outline-none focus:bg-white transition ${theme.focusBorder}`}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute left-3 top-1/2 -translate-y-1/2 rounded-md p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-600 cursor-pointer"
                aria-label="مسح البحث"
              >
                <X size={15} />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-1.5 rounded-xl bg-slate-100 p-1 text-xs font-bold">
              <button
                type="button"
                onClick={() => setAvailability("all")}
                className={`rounded-lg px-3 py-1.5 transition cursor-pointer ${
                  availability === "all"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-500 hover:text-slate-800"
                }`}
              >
                الكل ({products.length})
              </button>
              <button
                type="button"
                onClick={() => setAvailability("in_stock")}
                className={`rounded-lg px-3 py-1.5 transition cursor-pointer ${
                  availability === "in_stock"
                    ? `bg-white shadow-xs ${theme.categoryText}`
                    : "text-slate-500 hover:text-slate-800"
                }`}
              >
                المتوفر فقط ({inStockCount})
              </button>
            </div>

            <div className="relative flex items-center">
              <ArrowUpDown
                size={14}
                className="pointer-events-none absolute right-3 text-slate-400"
              />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                className="h-9 rounded-xl border border-slate-200 bg-white pr-8 pl-3 text-xs font-bold text-slate-700 outline-emerald-500 cursor-pointer"
                aria-label="ترتيب المنتجات"
              >
                <option value="newest">الأحدث أولاً</option>
                {dealsCount > 0 && (
                <button
                  type="button"
                  onClick={() => handleSelectCategory(CATEGORY_DEALS, true)}
                  className={`snap-start inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-black transition cursor-pointer sm:px-4 sm:py-2 ${
                    activeCategory === CATEGORY_DEALS
                      ? `${theme.activeChip} shadow-xs`
                      : "border-rose-200/90 bg-rose-50/70 text-rose-700 hover:bg-rose-100/70"
                  }`}
                >
                  <Tag
                    size={13}
                    className={
                      activeCategory === CATEGORY_DEALS
                        ? "text-white"
                        : "text-rose-500"
                    }
                  />
                  <span>العروض</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-black ${
                      activeCategory === CATEGORY_DEALS
                        ? "bg-white/20 text-white"
                        : "bg-rose-200/70 text-rose-800"
                    }`}
                  >
                    {dealsCount}
                  </span>
                </button>
              )}

              {bestSellersCount > 0 && (
                  <option value="best_selling">الأكثر مبيعاً</option>
                )}
                <option value="price_asc">السعر: الأقل للأعلى</option>
                <option value="price_desc">السعر: الأعلى للأقل</option>
              </select>
            </div>
          </div>
        </div>

        {/* عنوان النتائج */}
        <div className="mt-7 flex items-center justify-between">
          <div className="flex items-center gap-2">
            {activeCategory === CATEGORY_DEALS && !searchQuery.trim() && (
              <Tag size={20} className="text-rose-500" />
            )}
            {activeCategory === CATEGORY_BESTSELLERS && !searchQuery.trim() && (
              <Flame size={20} className="text-orange-500" />
            )}
            <h2 className="text-xl font-black text-slate-900 sm:text-2xl">
              {searchQuery.trim()
                ? `نتائج البحث عن "${searchQuery.trim()}"`
                : activeCategoryLabel}
            </h2>
          </div>
          <span className="text-xs font-bold text-slate-400">
            عرض {displayedProducts.length} من {products.length}
          </span>
        </div>

        {/* شبكة المنتجات العصرية (عمودان في الجوال، 3 في التابلت، 4 في الشاشات الكبيرة) */}
        <div className="mt-5 grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">
          {displayedProducts.length > 0 ? (
            displayedProducts.map((p) => {
              const hasOptions = p.options.length > 0;
              const optionsAvailable = hasAvailableOptionCombination(p.options);
              const isOutOfStock = p.stock <= 0 || !optionsAvailable;
              const isLowStock = !isOutOfStock && p.stock > 0 && p.stock <= 5;
              const inCart = cartQtyByProductId[p.id] || 0;
              const minDisplayPrice = hasOptions
                ? getMinProductPrice(p.price, p.options)
                : p.price;
              const minOptionDelta = Math.max(0, minDisplayPrice - p.price);
              const minCompareAtPrice =
                p.compare_at_price !== null && p.compare_at_price > p.price
                  ? Math.round((p.compare_at_price + minOptionDelta) * 100) /
                    100
                  : null;
              const discountMeta = computeProductDiscount(
                minDisplayPrice,
                minCompareAtPrice
              );
              const variesByOption =
                hasOptions && hasOptionPriceVariation(p.options);
              const activePhotoIdx =
                p.images.length > 0
                  ? (cardImageIdx[p.id] || 0) % p.images.length
                  : 0;
              const activePhotoUrl =
                p.images[activePhotoIdx] || p.image_url || null;
              const hasMultiplePhotos = p.images.length > 1;

              return (
                <article
                  key={p.id}
                  className={`group flex flex-col overflow-hidden rounded-2xl border bg-white transition-all duration-300 ${
                    isOutOfStock
                      ? "border-slate-200/80 opacity-85"
                      : `border-slate-200/70 hover:-translate-y-1 hover:shadow-xl hover:shadow-slate-900/5 ${theme.cardHoverBorder}`
                  }`}
                >
                  {/* منطقة الصورة القابلة للنقر للمعاينة السريعة */}
                  <div
                    onClick={() => setQuickViewProduct(p)}
                    className="relative aspect-[4/3] w-full cursor-pointer overflow-hidden bg-gradient-to-br from-slate-50 to-emerald-50/40"
                  >
                    {activePhotoUrl ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={activePhotoUrl}
                        alt={p.name}
                        className={`h-full w-full object-cover transition-transform duration-500 ${
                          isOutOfStock
                            ? "opacity-50 grayscale-[45%]"
                            : "group-hover:scale-105"
                        }`}
                      />
                    ) : (
                      <div className="grid h-full w-full place-items-center text-emerald-300/80">
                        <Package size={42} />
                      </div>
                    )}

                    {/* شارات أعلى اليمين */}
                    <div className="absolute top-2.5 right-2.5 flex flex-col gap-1">
                      {discountMeta.hasDiscount && !isOutOfStock && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-rose-600/95 px-2.5 py-0.5 text-[10px] font-black text-white shadow-xs">
                          <Percent size={9} /> خصم {discountMeta.discountPercent}%
                        </span>
                      )}
                      {topBestSellerIds.has(p.id) && !isOutOfStock && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-orange-500/95 px-2.5 py-0.5 text-[10px] font-black text-white shadow-xs">
                          <Flame size={10} /> الأكثر مبيعاً
                        </span>
                      )}
                      {p.isNew && !isOutOfStock && (
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-black shadow-xs ${theme.badgeNew}`}
                        >
                          <Sparkles size={10} /> جديد
                        </span>
                      )}
                      {isLowStock && (
                        <span className="rounded-full bg-amber-500/95 px-2.5 py-0.5 text-[10px] font-black text-white shadow-xs">
                          باقي {p.stock}
                        </span>
                      )}
                    </div>

                    {/* زر معاينة سريعة أعلى اليسار */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setQuickViewProduct(p);
                      }}
                      className="absolute top-2.5 left-2.5 grid h-8 w-8 place-items-center rounded-full bg-white/90 text-slate-700 shadow-sm backdrop-blur opacity-90 sm:opacity-0 sm:group-hover:opacity-100 hover:bg-emerald-600 hover:text-white transition cursor-pointer"
                      title="عرض تفاصيل المنتج"
                      aria-label="عرض تفاصيل المنتج"
                    >
                      <Eye size={15} />
                    </button>

                    {/* تقليب سريع للصور المتعددة مباشرة من البطاقة */}
                    {hasMultiplePhotos && (
                      <>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setCardImageIdx((prev) => ({
                              ...prev,
                              [p.id]:
                                ((prev[p.id] || 0) - 1 + p.images.length) %
                                p.images.length,
                            }));
                          }}
                          className="absolute top-1/2 right-2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full bg-white/85 text-slate-700 shadow-xs backdrop-blur opacity-85 sm:opacity-0 sm:group-hover:opacity-100 hover:bg-white transition cursor-pointer"
                          aria-label="الصورة السابقة"
                        >
                          <ChevronRight size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setCardImageIdx((prev) => ({
                              ...prev,
                              [p.id]: ((prev[p.id] || 0) + 1) % p.images.length,
                            }));
                          }}
                          className="absolute top-1/2 left-2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full bg-white/85 text-slate-700 shadow-xs backdrop-blur opacity-85 sm:opacity-0 sm:group-hover:opacity-100 hover:bg-white transition cursor-pointer"
                          aria-label="الصورة التالية"
                        >
                          <ChevronLeft size={14} />
                        </button>

                        <div className="pointer-events-none absolute bottom-2 left-2 right-2 flex items-center justify-between">
                          <span className="inline-flex items-center gap-1 rounded-full bg-slate-900/65 px-2 py-0.5 text-[10px] font-black text-white backdrop-blur-xs">
                            <Images size={10} />
                            {p.images.length}
                          </span>
                          <span className="flex items-center gap-1 rounded-full bg-slate-900/45 px-2 py-1 backdrop-blur-xs">
                            {p.images.map((_, dotIdx) => (
                              <span
                                key={dotIdx}
                                className={`h-1.5 rounded-full transition-all ${
                                  dotIdx === activePhotoIdx
                                    ? "w-3 bg-white"
                                    : "w-1.5 bg-white/55"
                                }`}
                              />
                            ))}
                          </span>
                        </div>
                      </>
                    )}

                    {/* ختم منتهي الكمية */}
                    {isOutOfStock && (
                      <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-slate-900/15">
                        <span className="-rotate-12 rounded-xl border-2 border-rose-600 bg-rose-600/95 px-3.5 py-1 text-xs font-black text-white shadow-lg sm:text-sm">
                          منتهي الكمية
                        </span>
                      </div>
                    )}
                  </div>

                  {/* تفاصيل البطاقة */}
                  <div className="flex flex-1 flex-col justify-between p-3 sm:p-4">
                    <div>
                      {p.category_name &&
                        (activeCategory === CATEGORY_ALL ||
                          activeCategory === CATEGORY_BESTSELLERS) && (
                          <p
                            className={`mb-0.5 truncate text-[10px] font-bold ${theme.categoryText}`}
                          >
                            {p.category_name}
                          </p>
                        )}
                      <button
                        type="button"
                        onClick={() => setQuickViewProduct(p)}
                        className="text-right font-black text-slate-900 text-sm sm:text-base line-clamp-1 hover:text-emerald-700 transition cursor-pointer"
                      >
                        {p.name}
                      </button>
                      <p className="mt-1 line-clamp-2 min-h-[2rem] text-[11px] leading-4 text-slate-500 sm:text-xs sm:leading-5">
                        {p.description?.trim()
                          ? p.description.trim()
                          : hasOptions
                          ? `متوفر بخيارات: ${p.options.map((g) => g.name).join(" · ")}`
                          : ""}
                      </p>
                    </div>

                    <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                      <div className="min-w-0">
                        {variesByOption && (
                          <span className="block text-[10px] font-bold text-slate-400 leading-none mb-0.5">
                            يبدأ من
                          </span>
                        )}
                        <div className="flex flex-wrap items-baseline gap-1.5">
                          <b className={`block truncate text-sm font-black sm:text-base ${theme.priceText}`}>
                            {formatPrice(minDisplayPrice, p.currency)}
                          </b>
                          {discountMeta.hasDiscount &&
                            minCompareAtPrice !== null && (
                              <span className="text-[11px] font-bold text-slate-400 line-through">
                                {formatPrice(minCompareAtPrice, p.currency)}
                              </span>
                            )}
                        </div>
                      </div>

                      {isOutOfStock ? (
                        <span className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-[11px] font-bold text-slate-400">
                          غير متوفر
                        </span>
                      ) : hasOptions ? (
                        <button
                          type="button"
                          onClick={() => setQuickViewProduct(p)}
                          className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-black shadow-xs active:scale-95 transition cursor-pointer sm:px-3 sm:text-xs ${theme.primaryBtn}`}
                        >
                          <span>اختر الخيارات</span>
                          {inCart > 0 && (
                            <span className="rounded-full bg-white/20 px-1.5 py-0.5 text-[10px] font-black">
                              {inCart}
                            </span>
                          )}
                        </button>
                      ) : inCart > 0 ? (
                        <div className={`flex items-center gap-1.5 rounded-xl border p-1 ${theme.cartQtyBg}`}>
                          <button
                            type="button"
                            onClick={() => changeQty(p, -1)}
                            className="grid h-7 w-7 place-items-center rounded-lg bg-white text-slate-700 shadow-xs hover:bg-slate-100 cursor-pointer"
                            aria-label="إنقاص الكمية"
                          >
                            <Minus size={13} />
                          </button>
                          <span className={`min-w-5 text-center text-xs font-black ${theme.cartQtyText}`}>
                            {inCart}
                          </span>
                          <button
                            type="button"
                            onClick={() => changeQty(p, 1)}
                            className={`grid h-7 w-7 place-items-center rounded-lg cursor-pointer transition ${theme.primaryBtn}`}
                            aria-label="زيادة الكمية"
                          >
                            <Plus size={13} />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => changeQty(p, 1)}
                          className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-black shadow-xs active:scale-95 transition cursor-pointer ${theme.primaryBtn}`}
                        >
                          <Plus size={14} />
                          <span>أضف</span>
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })
          ) : (
            <div className="col-span-full flex flex-col items-center justify-center gap-3 rounded-3xl border border-dashed border-slate-200 bg-white py-16 px-4 text-center">
              <Package size={40} className="text-slate-200" />
              <p className="text-sm font-bold text-slate-500">
                {searchQuery.trim()
                  ? activeCategory !== CATEGORY_ALL
                    ? `لم نجد منتجات مطابقة داخل قسم "${activeCategoryLabel}".`
                    : "لم نجد منتجات مطابقة لكلمة البحث."
                  : "لا توجد منتجات معروضة حالياً في هذا القسم."}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {matchesAcrossAllCategories > 0 && (
                  <Button
                    size="sm"
                    onClick={() => handleSelectCategory(CATEGORY_ALL)}
                  >
                    عرض {matchesAcrossAllCategories} نتائج في كل الأقسام
                  </Button>
                )}
                {(searchQuery.trim() ||
                  availability !== "all" ||
                  activeCategory !== CATEGORY_ALL) && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setSearchQuery("");
                      setAvailability("all");
                      handleSelectCategory(CATEGORY_ALL);
                    }}
                  >
                    عرض جميع المنتجات
                  </Button>
                )}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* تذييل المتجر (الموقع، ساعات العمل، وحسابات التواصل) */}
      <footer className="border-t border-slate-200/80 bg-white">
        {hasFooterExtras && (
          <div className="mx-auto grid max-w-7xl gap-6 border-b border-slate-100 px-4 py-8 md:grid-cols-2 md:px-8">
            {/* الموقع وساعات العمل */}
            <div className="space-y-3">
              <div className="flex items-center gap-2.5">
                {store.logo_url ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={store.logo_url}
                    alt={store.name}
                    className="h-9 w-9 shrink-0 rounded-xl object-cover bg-white ring-1 ring-slate-200/80"
                  />
                ) : (
                  <span
                    className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl text-sm font-black text-white ${theme.avatarBg}`}
                  >
                    {storeInitial}
                  </span>
                )}
                <div>
                  <p className="text-sm font-black text-slate-900">
                    {store.name}
                  </p>
                  <p className={`text-[11px] font-bold ${theme.categoryText}`}>
                    {store.category}
                  </p>
                </div>
              </div>

              <div className="space-y-2 pt-1 text-xs text-slate-600">
                {locationDisplay && (
                  <p className="flex items-start gap-2">
                    <MapPin
                      size={15}
                      className={`mt-0.5 shrink-0 ${theme.accentIcon}`}
                    />
                    <span className="font-bold leading-5">
                      {locationDisplay}
                    </span>
                  </p>
                )}
                {workingHoursDisplay && (
                  <p className="flex items-start gap-2">
                    <Clock
                      size={15}
                      className={`mt-0.5 shrink-0 ${theme.accentIcon}`}
                    />
                    <span className="font-bold leading-5">
                      ساعات العمل: {workingHoursDisplay}
                    </span>
                  </p>
                )}
              </div>
            </div>

            {/* حسابات التواصل الاجتماعي */}
            <div className="flex flex-col justify-center md:items-end">
              <p className="mb-3 text-xs font-black text-slate-500">
                تواصل معنا وتابعنا
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {directWhatsappUrl && (
                  <a
                    href={directWhatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition ${theme.primaryBtnSoft}`}
                  >
                    <MessageCircle size={15} />
                    <span>واتساب</span>
                  </a>
                )}
                {instagramHref && (
                  <a
                    href={instagramHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-pink-200 bg-pink-50/80 px-3 py-2 text-xs font-bold text-pink-700 hover:bg-pink-100 transition"
                  >
                    <InstagramIcon size={15} />
                    <span>إنستغرام</span>
                  </a>
                )}
                {tiktokHref && (
                  <a
                    href={tiktokHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-200 transition"
                  >
                    <TikTokIcon size={15} />
                    <span>تيك توك</span>
                  </a>
                )}
                {facebookHref && (
                  <a
                    href={facebookHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50/80 px-3 py-2 text-xs font-bold text-blue-700 hover:bg-blue-100 transition"
                  >
                    <FacebookIcon size={15} />
                    <span>فيسبوك</span>
                  </a>
                )}
              </div>
            </div>
          </div>
        )}

        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 px-4 py-6 text-xs text-slate-500 sm:flex-row md:px-8">
          <div className="flex items-center gap-2">
            <span className="font-black text-slate-800">{store.name}</span>
            {isVerifiedStore && (
              <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-black text-sky-700">
                <BadgeCheck size={12} />
                متجر موثّق
              </span>
            )}
          </div>
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-slate-400 hover:text-slate-700 transition"
          >
            <span>مدعوم بواسطة</span>
            <BrandLogo size="sm" showEnglish={false} />
          </Link>
        </div>
      </footer>

      {/* شريط سلة عائم سريع */}
      {cartCount > 0 && !cartOpen && (
        <div className="fixed bottom-4 left-4 right-4 z-20 mx-auto max-w-md md:left-6 md:right-auto md:w-88">
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="flex w-full items-center justify-between rounded-2xl bg-slate-900 px-5 py-3.5 text-sm font-bold text-white shadow-2xl shadow-slate-900/30 ring-1 ring-white/10 hover:bg-slate-800 transition cursor-pointer"
          >
            <span className="flex items-center gap-2.5">
              <span
                className={`grid h-7 w-7 place-items-center rounded-xl text-xs font-black ${theme.cartBadge}`}
              >
                {cartCount}
              </span>
              <span>عرض سلة الطلب</span>
            </span>
            <span className="font-black text-white">
              {cartTotalsFormatted}
            </span>
          </button>
        </div>
      )}

      {/* درج السلة المطوّر */}
      {cartOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/45 backdrop-blur-xs"
          onClick={() => setCartOpen(false)}
        >
          <aside
            onClick={(e) => e.stopPropagation()}
            className="absolute left-0 top-0 flex h-full w-full max-w-md flex-col bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 p-5">
              <div>
                <h2 className="text-xl font-black text-slate-900">سلة الطلب</h2>
                <p className="text-xs text-slate-400">
                  {cartCount} {cartCount === 1 ? "قطعة" : "قطع"} في السلة
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                {cartCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setCart({})}
                    className="rounded-lg px-2.5 py-1 text-xs font-bold text-rose-500 hover:bg-rose-50 transition cursor-pointer"
                  >
                    إفراغ
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setCartOpen(false)}
                  className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                  aria-label="إغلاق السلة"
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            {cartCount === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-slate-400">
                <div className="grid h-16 w-16 place-items-center rounded-2xl bg-slate-50 text-slate-300">
                  <ShoppingBag size={32} />
                </div>
                <p className="text-sm font-bold text-slate-600">
                  السلة فارغة حالياً
                </p>
                <p className="text-xs text-slate-400">
                  أضف منتجات من المتجر للبدء في طلبك.
                </p>
              </div>
            ) : (
              <>
                <div className="flex-1 space-y-3 overflow-y-auto p-5">
                  {cartLines.map(({ entry, product: p, unitPrice }) => {
                    const qty = entry.quantity;
                    return (
                      <div
                        key={entry.lineKey}
                        className="flex items-center gap-3 rounded-2xl border border-slate-100 bg-slate-50/50 p-3"
                      >
                        <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-white ring-1 ring-slate-200/70">
                          {p.image_url ? (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img
                              src={p.image_url}
                              alt={p.name}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="grid h-full w-full place-items-center text-emerald-300">
                              <Package size={20} />
                            </div>
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <b className="block truncate text-sm text-slate-900">
                            {p.name}
                          </b>
                          {entry.optionsLabel && (
                            <p className="mt-0.5 truncate text-[11px] font-bold text-slate-500">
                              {entry.optionsLabel}
                            </p>
                          )}
                          <div className="mt-0.5 flex flex-wrap items-baseline gap-1.5">
                            <p className={`text-xs font-bold ${theme.priceText}`}>
                              {formatPrice(unitPrice * qty, p.currency)}
                            </p>
                            {p.compare_at_price !== null &&
                              p.compare_at_price > p.price && (
                                <span className="text-[10px] font-bold text-slate-400 line-through">
                                  {formatPrice(
                                    (p.compare_at_price +
                                      Math.max(0, unitPrice - p.price)) *
                                      qty,
                                    p.currency
                                  )}
                                </span>
                              )}
                          </div>
                          <p className="text-[10px] text-slate-400">
                            {formatPrice(unitPrice, p.currency)} للقطعة
                          </p>
                        </div>

                        <div className="flex flex-col items-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => removeFromCart(entry.lineKey)}
                            className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-500 cursor-pointer"
                            title="إزالة من السلة"
                          >
                            <Trash2 size={13} />
                          </button>
                          <div className="flex items-center gap-1.5 rounded-xl bg-white p-1 ring-1 ring-slate-200/80">
                            <button
                              type="button"
                              onClick={() =>
                                changeCartLineQty(entry.lineKey, -1)
                              }
                              className="grid h-6 w-6 place-items-center rounded-lg hover:bg-slate-100 cursor-pointer"
                            >
                              <Minus size={13} />
                            </button>
                            <b className="min-w-4 text-center text-xs">{qty}</b>
                            <button
                              type="button"
                              onClick={() =>
                                changeCartLineQty(entry.lineKey, 1)
                              }
                              className={`grid h-6 w-6 place-items-center rounded-lg cursor-pointer transition ${theme.primaryBtn}`}
                            >
                              <Plus size={13} />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="border-t border-slate-100 bg-white p-5">
                  <div className="mb-1 flex items-center justify-between text-base font-black">
                    <span>الإجمالي</span>
                    <span className={theme.priceText}>
                      {cartTotalsFormatted}
                    </span>
                  </div>
                  {cartSavingsFormatted && (
                    <div className="mb-2.5 flex items-center justify-between rounded-xl border border-rose-200/80 bg-rose-50/70 px-3 py-1.5 text-xs font-black text-rose-700">
                      <span className="inline-flex items-center gap-1">
                        <Tag size={13} />
                        وفّرت في هذا الطلب
                      </span>
                      <span>{cartSavingsFormatted}</span>
                    </div>
                  )}
                  <p className="mb-4 flex items-center gap-1 text-[11px] text-slate-400">
                    <CheckCircle2 size={12} className={theme.accentIcon} />
                    سيتم تسجيل طلبك فوراً وإصدار فاتورة إلكترونية باسم {store.name}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setCheckoutError("");
                      setCheckoutOpen(true);
                    }}
                    className={`flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-sm font-black shadow-sm transition cursor-pointer ${theme.primaryBtn}`}
                  >
                    <ShoppingBag size={18} /> إتمام الطلب الآن
                  </button>
                </div>
              </>
            )}
          </aside>
        </div>
      )}

      {/* نافذة المعاينة السريعة لتفاصيل المنتج */}
      <ProductQuickViewModal
        product={quickViewProduct}
        storeName={store.name}
        storeWhatsapp={store.whatsapp}
        themeColor={effectiveThemeColor}
        isBestSeller={
          quickViewProduct ? topBestSellerIds.has(quickViewProduct.id) : false
        }
        inCartQty={
          quickViewProduct ? cartQtyByProductId[quickViewProduct.id] || 0 : 0
        }
        initialImageIndex={
          quickViewProduct ? cardImageIdx[quickViewProduct.id] || 0 : 0
        }
        onClose={() => setQuickViewProduct(null)}
        onAddQuantity={handleQuickViewAdd}
        onSelectCategory={(catId) => handleSelectCategory(catId, true)}
      />

      {/* نافذة إتمام الطلب */}
      <CustomerCheckoutModal
        isOpen={checkoutOpen}
        onClose={() => setCheckoutOpen(false)}
        onSubmit={handleCheckoutSubmit}
        loading={isSubmitting}
        error={checkoutError}
        dialCode={store.dial_code}
        countries={countries}
        storeSlug={store.slug}
        storeName={store.name}
        storeWhatsapp={store.whatsapp}
        cartSummaryLines={cartLines.map((line) => {
          const optEntries = Object.entries(line.entry.selectedOptions || {});
          const optText =
            optEntries.length > 0
              ? ` (${optEntries.map(([k, v]) => `${k}: ${v}`).join("، ")})`
              : "";
          return `${line.entry.quantity} × ${line.product.name}${optText}`;
        })}
        totalFormatted={cartTotalsFormatted}
        themeColor={effectiveThemeColor}
      />

      {/* بطاقة تأكيد وفاتورة الطلب الرقمية */}
      <OrderReceiptModal
        receipt={activeReceipt}
        onClose={() => setActiveReceipt(null)}
        onTrackOrder={(orderCode) => {
          setActiveReceipt(null);
          setTrackingInitialCode(orderCode);
          setTrackingOpen(true);
        }}
      />

      {/* نافذة تتبع حالة الطلب */}
      <OrderTrackingModal
        isOpen={trackingOpen}
        onClose={() => setTrackingOpen(false)}
        storeSlug={store.slug}
        storeName={store.name}
        storeWhatsapp={store.whatsapp}
        storeCurrency={store.currency}
        dialCode={store.dial_code}
        countries={countries}
        initialOrderCode={trackingInitialCode}
      />
    </main>
  );
}
