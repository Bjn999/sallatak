"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { AppShell } from "@/components/app-shell";
import { Card } from "@/components/ui/card";
import ProductFormModal, {
  type ProductFormData,
} from "@/components/products/ProductModal";
import {
  ProductCategoriesModal,
  type ProductCategoryItem,
} from "@/components/products/ProductCategoriesModal";
import { InventoryLogsModal } from "@/components/products/InventoryLogsModal";
import ConfirmationModal from "@/components/ui/confirmation";
import { Toast, type ToastMessage } from "@/components/ui/toast";
import { UpgradePlanModal } from "@/components/dashboard/UpgradePlanModal";
import { Button } from "@/components/ui/button";
import {
  Eye,
  EyeOff,
  FolderKanban,
  Hash,
  History,
  Images,
  Lock,
  Package,
  Plus,
  Search,
  Trash2,
  Edit3,
} from "lucide-react";
import { useMerchantStore } from "@/components/dashboard/store-context";
import {
  formatPrice,
  getCurrencySymbol,
  isUnspecifiedCurrency,
  resolveProductCurrency,
  type ProductCurrencyCode,
} from "@/lib/currency";
import {
  extractStoragePathFromPublicUrl,
  normalizeProductImages,
  PRODUCT_IMAGES_BUCKET,
} from "@/lib/upload";
import { normalizeProductOptions } from "@/lib/product-options";
import { computeProductDiscount } from "@/lib/store-utils";
import { getErrorMessage } from "@/lib/utils";

type RawProductRow = {
  id: string;
  product_code?: string | null;
  name: string;
  price: number | string | null;
  compare_at_price?: number | string | null;
  currency?: string | null;
  stock: number | null;
  category_id?: string | null;
  options?: unknown;
  description: string | null;
  image_url: string | null;
  images?: string[] | null;
  is_active?: boolean | null;
  created_at: string;
};

type ProductRow = ProductFormData & {
  product_code: string;
  is_active: boolean;
  created_at: string;
};

async function queryStoreInventory(storeId: string) {
  const supabase = createClient();
  const [productsRes, categoriesRes] = await Promise.all([
    supabase
      .from("products")
      .select(
        "id, product_code, name, price, compare_at_price, currency, stock, category_id, options, description, image_url, images, is_active, created_at"
      )
      .eq("store_id", storeId)
      .order("created_at", { ascending: false }),
    supabase
      .from("product_categories")
      .select("id, name, sort_order, is_active, created_at")
      .eq("store_id", storeId)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true }),
  ]);

  if (productsRes.error) {
    return {
      rows: [] as ProductRow[],
      categories: [] as ProductCategoryItem[],
      error: getErrorMessage(productsRes.error, "تعذر تحميل المنتجات."),
    };
  }

  const rows = ((productsRes.data || []) as RawProductRow[]).map((p) => {
    const normalizedImages = normalizeProductImages(p.images, p.image_url);
    return {
      id: p.id,
      product_code: p.product_code || "—",
      name: p.name,
      price: Number(p.price ?? 0),
      compare_at_price:
        p.compare_at_price !== null && p.compare_at_price !== undefined
          ? Number(p.compare_at_price)
          : null,
      currency: resolveProductCurrency("UNSPECIFIED", p.currency),
      stock: Number(p.stock ?? 0),
      category_id: p.category_id ?? null,
      options: normalizeProductOptions(p.options),
      description: p.description || "",
      image_url: normalizedImages[0] || "",
      images: normalizedImages,
      is_active: p.is_active !== false,
      created_at: p.created_at,
    };
  });

  const categories = (
    categoriesRes.error ? [] : (categoriesRes.data || [])
  ) as ProductCategoryItem[];

  return { rows, categories, error: "" };
}

export default function ProductsPage() {
  const router = useRouter();
  const { user, store } = useMerchantStore();
  const [search, setSearch] = useState("");
  const [selectedCategoryFilter, setSelectedCategoryFilter] =
    useState<string>("all");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [categories, setCategories] = useState<ProductCategoryItem[]>([]);
  const [errorMsg, setErrorMsg] = useState("");
  const [modalError, setModalError] = useState("");
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // المودالات
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [isCategoriesModalOpen, setIsCategoriesModalOpen] = useState(false);
  const [isReadOnlyModal, setIsReadOnlyModal] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isLogsModalOpen, setIsLogsModalOpen] = useState(false);
  const [isRenewalDialogOpen, setIsRenewalDialogOpen] = useState(false);
  const [isUpgradeModalOpen, setIsUpgradeModalOpen] = useState(false);

  const [selectedProduct, setSelectedProduct] = useState<ProductRow | null>(null);
  const [deletingProductId, setDeletingProductId] = useState<string | null>(null);
  const [togglingActiveId, setTogglingActiveId] = useState<string | null>(null);
  const [overflowNoticeDismissed, setOverflowNoticeDismissed] = useState(false);
  const [proPlanSnapshot, setProPlanSnapshot] = useState({
    priceSar: 200,
    maxProducts: 50,
    extraSlotSize: store.extraSlotSize || 10,
    extraSlotPriceSar: store.extraSlotPriceSar || 5,
  });

  const showToast = useCallback(
    (
      text: string,
      variant: ToastMessage["variant"] = "info",
      action?: { label: string; onClick: () => void }
    ) => {
      setToast({
        id: Date.now(),
        text,
        variant,
        actionLabel: action?.label,
        onAction: action?.onClick,
      });
    },
    []
  );

  const reloadProducts = useCallback(async () => {
    setLoading(true);
    setErrorMsg("");
    const result = await queryStoreInventory(store.id);
    if (result.error) {
      setErrorMsg(result.error);
    } else {
      setProducts(result.rows);
      setCategories(result.categories);
    }
    setLoading(false);
  }, [store.id]);

  useEffect(() => {
    let active = true;
    const db = createClient();
    Promise.all([
      queryStoreInventory(store.id),
      db
        .from("plans")
        .select("price_sar, max_products, extra_slot_size, extra_slot_price_sar")
        .eq("code", "pro_annual")
        .maybeSingle(),
    ]).then(([result, planRes]) => {
      if (!active) return;
      if (result.error) {
        setErrorMsg(result.error);
      } else {
        setProducts(result.rows);
        setCategories(result.categories);
      }
      if (planRes.data) {
        const p = planRes.data as {
          price_sar?: number | null;
          max_products?: number | null;
          extra_slot_size?: number | null;
          extra_slot_price_sar?: number | null;
        };
        setProPlanSnapshot((prev) => ({
          priceSar: Number(p.price_sar) > 0 ? Number(p.price_sar) : prev.priceSar,
          maxProducts:
            Number(p.max_products) > 0 ? Number(p.max_products) : prev.maxProducts,
          extraSlotSize:
            Number(p.extra_slot_size) > 0
              ? Number(p.extra_slot_size)
              : prev.extraSlotSize,
          extraSlotPriceSar:
            Number(p.extra_slot_price_sar) > 0
              ? Number(p.extra_slot_price_sar)
              : prev.extraSlotPriceSar,
        }));
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [store.id]);

  const handleQuickCreateCategory = useCallback(
    async (rawName: string): Promise<ProductCategoryItem | null> => {
      if (store.isExpired) {
        throw new Error(
          "انتهت صلاحية اشتراك المتجر. يرجى تجديد الاشتراك لإدارة الأقسام."
        );
      }
      const clean = rawName.trim();
      const duplicate = categories.some(
        (c) => c.name.trim().toLowerCase() === clean.toLowerCase()
      );
      if (duplicate) {
        throw new Error("يوجد قسم بهذا الاسم بالفعل.");
      }

      const nextSort =
        categories.length > 0
          ? Math.max(...categories.map((c) => c.sort_order)) + 1
          : 0;

      const supabase = createClient();
      const { data, error } = await supabase
        .from("product_categories")
        .insert([
          {
            store_id: store.id,
            name: clean,
            sort_order: nextSort,
            is_active: true,
          },
        ])
        .select("id, name, sort_order, is_active, created_at")
        .single();

      if (error) {
        throw error;
      }

      const created = data as ProductCategoryItem;
      setCategories((prev) => [...prev, created]);
      showToast(`تم إنشاء القسم "${created.name}" واختياره للمنتج.`, "success");
      return created;
    },
    [categories, showToast, store.id, store.isExpired]
  );

  // تحديد المنتجات المقيدة (عند انتهاء اشتراك مدفوع)
  const lockedProductIds = useMemo(() => {
    if (!store.isExpired) return new Set<string>();
    const byOldest = [...products].sort((a, b) => {
      const diff =
        new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
      return diff !== 0 ? diff : a.id.localeCompare(b.id);
    });
    return new Set(byOldest.slice(store.baseMaxProducts).map((p) => p.id));
  }, [products, store.isExpired, store.baseMaxProducts]);

  // المنتجات النشطة الزائدة عن حد الباقة المجانية (بعد انتهاء التجربة بدون ترقية)
  const freeOverflowProductIds = useMemo(() => {
    if (store.isProActive || store.isExpired) return new Set<string>();
    const activeByOldest = products
      .filter((p) => p.is_active)
      .sort((a, b) => {
        const diff =
          new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
        return diff !== 0 ? diff : a.id.localeCompare(b.id);
      });
    return new Set(
      activeByOldest.slice(store.effectiveProductLimit).map((p) => p.id)
    );
  }, [products, store.isProActive, store.isExpired, store.effectiveProductLimit]);

  const atProductLimit =
    !store.isExpired && products.length >= store.effectiveProductLimit;

  const handleOpenAddModal = () => {
    if (store.isExpired) {
      setIsRenewalDialogOpen(true);
      return;
    }

    if (atProductLimit) {
      showToast(
        !store.isPaidProActive
          ? `وصلت إلى الحد الأقصى لعدد المنتجات (${store.effectiveProductLimit} منتجاً). قم بالترقية للباقة الاحترافية لرفع الحد إلى ${proPlanSnapshot.maxProducts} منتجاً.`
          : `وصلت إلى الحد الأقصى لعدد المنتجات (${store.effectiveProductLimit} منتج). يمكنك زيادة حصة المنتجات من الإعدادات.`,
        "warning",
        !store.isPaidProActive
          ? {
              label: "ترقية الباقة الآن ←",
              onClick: () => setIsUpgradeModalOpen(true),
            }
          : {
              label: "زيادة حصة المنتجات ←",
              onClick: () => router.push("/dashboard/settings?tab=subscription"),
            }
      );
      return;
    }

    setErrorMsg("");
    setModalError("");
    setSelectedProduct(null);
    setIsReadOnlyModal(false);
    setIsProductModalOpen(true);
  };

  const handleOpenEditModal = (product: ProductRow) => {
    if (store.isExpired) {
      setIsRenewalDialogOpen(true);
      return;
    }
    setErrorMsg("");
    setModalError("");
    setSelectedProduct(product);
    setIsReadOnlyModal(false);
    setIsProductModalOpen(true);
  };

  const handleOpenViewReadOnly = (product: ProductRow) => {
    setModalError("");
    setSelectedProduct(product);
    setIsReadOnlyModal(true);
    setIsProductModalOpen(true);
  };

  const handleToggleProductActive = async (product: ProductRow) => {
    if (store.isExpired) {
      setIsRenewalDialogOpen(true);
      return;
    }
    const nextActive = !product.is_active;
    setTogglingActiveId(product.id);
    try {
      const supabase = createClient();
      const { error } = await supabase
        .from("products")
        .update({ is_active: nextActive })
        .eq("id", product.id)
        .eq("store_id", store.id);
      if (error) throw error;
      setProducts((prev) =>
        prev.map((item) =>
          item.id === product.id ? { ...item, is_active: nextActive } : item
        )
      );
      showToast(
        nextActive
          ? `تم إظهار المنتج "${product.name}" في المتجر.`
          : `تم إخفاء المنتج "${product.name}" عن المتجر.`,
        "success"
      );
    } catch (err: unknown) {
      showToast(getErrorMessage(err, "تعذر تحديث حالة عرض المنتج."), "error");
    } finally {
      setTogglingActiveId(null);
    }
  };

  const handleOpenDeleteModal = (id: string) => {
    if (store.isExpired) {
      setIsRenewalDialogOpen(true);
      return;
    }
    setDeletingProductId(id);
    setIsDeleteModalOpen(true);
  };

  const handleSaveProduct = async (data: ProductFormData) => {
    if (store.isExpired) {
      setIsProductModalOpen(false);
      setIsRenewalDialogOpen(true);
      return;
    }

    const cleanName = data.name.trim();
    const normalized = cleanName.toLowerCase();

    // منع تكرار اسم المنتج داخل نفس المتجر
    const hasDuplicate = products.some(
      (p) => p.id !== data.id && p.name.trim().toLowerCase() === normalized
    );
    if (hasDuplicate) {
      setModalError(
        "يوجد منتج بنفس الاسم بالفعل في متجرك. يرجى استخدام اسم مميز لكل منتج (مثلاً بإضافة اللون أو المقاس)."
      );
      return;
    }

    setSaving(true);
    setModalError("");
    const supabase = createClient();

    const effectiveCurrency: ProductCurrencyCode = isUnspecifiedCurrency(
      store.currency
    )
      ? data.currency
      : resolveProductCurrency(store.currency, data.currency);

    const cleanImages = normalizeProductImages(data.images, data.image_url);
    const primaryImageUrl = cleanImages[0] || null;
    const previousProduct = data.id
      ? products.find((p) => p.id === data.id) || null
      : null;

    try {
      if (data.id) {
        const { error } = await supabase
          .from("products")
          .update({
            name: cleanName,
            price: data.price,
            compare_at_price: store.allowsDiscounts
              ? data.compare_at_price
              : null,
            currency: effectiveCurrency,
            stock: data.stock,
            category_id: data.category_id || null,
            options: data.options,
            description: data.description.trim() || null,
            image_url: primaryImageUrl,
            images: cleanImages,
          })
          .eq("id", data.id)
          .eq("store_id", store.id);

        if (error) throw error;

        // حذف الصور القديمة التي أزالها التاجر من التخزين بعد نجاح الحفظ
        if (previousProduct) {
          const nextSet = new Set(cleanImages);
          const removedPaths = previousProduct.images
            .filter((url) => !nextSet.has(url))
            .map((url) =>
              extractStoragePathFromPublicUrl(url, PRODUCT_IMAGES_BUCKET)
            )
            .filter(
              (p): p is string =>
                typeof p === "string" && p.startsWith(`${user.id}/`)
            );
          if (removedPaths.length > 0) {
            void supabase.storage
              .from(PRODUCT_IMAGES_BUCKET)
              .remove(removedPaths);
          }
        }

        setIsProductModalOpen(false);
        await reloadProducts();
        showToast("تم حفظ تعديلات المنتج بنجاح.", "success");
      } else {
        const { error } = await supabase.from("products").insert([
          {
            store_id: store.id,
            name: cleanName,
            price: data.price,
            compare_at_price: store.allowsDiscounts
              ? data.compare_at_price
              : null,
            currency: effectiveCurrency,
            stock: data.stock,
            category_id: data.category_id || null,
            options: data.options,
            description: data.description.trim() || null,
            image_url: primaryImageUrl,
            images: cleanImages,
          },
        ]);

        if (error) throw error;
        setIsProductModalOpen(false);
        await reloadProducts();
        showToast("تمت إضافة المنتج بنجاح.", "success");
      }
    } catch (e: unknown) {
      const pgCode =
        typeof e === "object" && e !== null && "code" in e
          ? (e as { code?: string }).code
          : undefined;

      if (pgCode === "23505") {
        setModalError(
          "يوجد منتج بنفس الاسم بالفعل في متجرك. يرجى اختيار اسم آخر."
        );
      } else {
        setModalError(getErrorMessage(e, "تعذر حفظ المنتج."));
      }
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingProductId) return;
    if (store.isExpired) {
      setIsDeleteModalOpen(false);
      setIsRenewalDialogOpen(true);
      return;
    }

    const targetProduct = products.find((p) => p.id === deletingProductId);
    const supabase = createClient();
    const { error } = await supabase
      .from("products")
      .delete()
      .eq("id", deletingProductId)
      .eq("store_id", store.id);

    if (error) {
      showToast(getErrorMessage(error, "تعذر حذف المنتج."), "error");
    } else {
      if (targetProduct && targetProduct.images.length > 0) {
        const pathsToDelete = targetProduct.images
          .map((url) =>
            extractStoragePathFromPublicUrl(url, PRODUCT_IMAGES_BUCKET)
          )
          .filter(
            (p): p is string =>
              typeof p === "string" && p.startsWith(`${user.id}/`)
          );
        if (pathsToDelete.length > 0) {
          void supabase.storage
            .from(PRODUCT_IMAGES_BUCKET)
            .remove(pathsToDelete);
        }
      }
      await reloadProducts();
      showToast("تم حذف المنتج بنجاح.", "success");
    }

    setIsDeleteModalOpen(false);
  };

  const categoryNameMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const c of categories) {
      map[c.id] = c.name;
    }
    return map;
  }, [categories]);

  const productCountByCategory = useMemo(() => {
    const map: Record<string, number> = {};
    let uncategorized = 0;
    for (const p of products) {
      if (p.category_id && categoryNameMap[p.category_id]) {
        map[p.category_id] = (map[p.category_id] || 0) + 1;
      } else {
        uncategorized += 1;
      }
    }
    return { map, uncategorized };
  }, [products, categoryNameMap]);

  const effectiveCategoryFilter =
    selectedCategoryFilter === "all" ||
    selectedCategoryFilter === "uncategorized" ||
    Boolean(categoryNameMap[selectedCategoryFilter])
      ? selectedCategoryFilter
      : "all";

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (effectiveCategoryFilter === "uncategorized") {
        if (p.category_id && categoryNameMap[p.category_id]) return false;
      } else if (effectiveCategoryFilter !== "all") {
        if (p.category_id !== effectiveCategoryFilter) return false;
      }

      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.product_code.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q)
      );
    });
  }, [products, search, effectiveCategoryFilter, categoryNameMap]);

  return (
    <AppShell active="/dashboard/products">
      <Toast toast={toast} onClose={() => setToast(null)} />

      <div className="p-5 pb-24 md:p-9">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-3xl font-black">المخزون</h1>
            <p className="mt-2 text-sm text-slate-500">
              أدر أصناف وكميات مخزون متجرك ({products.length} / {store.effectiveProductLimit} منتج).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsCategoriesModalOpen(true)}
            >
              <FolderKanban size={16} />
              إدارة الأقسام
              {categories.length > 0 && (
                <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-black text-emerald-700">
                  {categories.length}
                </span>
              )}
            </Button>

            <Button
              type="button"
              variant="outline"
              onClick={() => setIsLogsModalOpen(true)}
            >
              <History size={16} />
              سجل المخزون (صادر / وارد)
            </Button>

            <Button
              onClick={handleOpenAddModal}
              variant={store.isExpired || atProductLimit ? "outline" : "default"}
              className={
                store.isExpired || atProductLimit
                  ? "border-amber-300 text-amber-700 bg-amber-50 hover:bg-amber-100"
                  : ""
              }
            >
              {store.isExpired || atProductLimit ? (
                <Lock size={16} />
              ) : (
                <Plus size={18} />
              )}
              إضافة منتج
            </Button>
          </div>
        </div>

        {freeOverflowProductIds.size > 0 && !overflowNoticeDismissed && (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs font-bold text-slate-700">
            <span className="leading-5">
              يظهر لعملائك حالياً أول <b>{store.effectiveProductLimit} منتجات مفعّلة</b>{" "}
              (ضمن حد الباقة المجانية، وهناك {freeOverflowProductIds.size} منتج مخفي
              مؤقتاً دون حذف). يمكنك إخفاء منتج قديم وتفعيل آخر لاختيار المنتجات
              الظاهرة، أو الترقية لإظهار الكل فوراً.
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setIsUpgradeModalOpen(true)}
                className="rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-black text-white hover:bg-emerald-700 cursor-pointer"
              >
                ترقية الآن
              </button>
              <button
                type="button"
                onClick={() => setOverflowNoticeDismissed(true)}
                className="rounded-lg px-2 py-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 cursor-pointer"
              >
                إخفاء
              </button>
            </div>
          </div>
        )}

        {atProductLimit && freeOverflowProductIds.size === 0 && (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm font-bold text-amber-900">
            <span>
              وصلت إلى الحد الأقصى المسموح به ({store.effectiveProductLimit} منتج).{" "}
              {!store.isPaidProActive
                ? `اشترك في الباقة الاحترافية السنوية (${proPlanSnapshot.priceSar} ر.س) لرفع الحد إلى ${proPlanSnapshot.maxProducts} منتجاً.`
                : `يمكنك زيادة ${proPlanSnapshot.extraSlotSize} منتجات إضافية بـ ${proPlanSnapshot.extraSlotPriceSar} ر.س من إعدادات المتجر.`}
            </span>
            {!store.isPaidProActive ? (
              <button
                type="button"
                onClick={() => setIsUpgradeModalOpen(true)}
                className="rounded-xl bg-amber-600 px-3.5 py-2 text-xs text-white hover:bg-amber-700 cursor-pointer"
              >
                الترقية الآن
              </button>
            ) : (
              <button
                type="button"
                onClick={() => router.push("/dashboard/settings?tab=subscription")}
                className="rounded-xl bg-amber-600 px-3.5 py-2 text-xs text-white hover:bg-amber-700 cursor-pointer"
              >
                زيادة حصة المنتجات
              </button>
            )}
          </div>
        )}

        {errorMsg && (
          <div className="mt-5 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm font-bold text-rose-700">
            {errorMsg}
          </div>
        )}

        <div className="mt-6 flex max-w-md items-center gap-2 rounded-xl border border-slate-200 bg-white px-3">
          <Search size={18} className="text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ابحث باسم المنتج أو رقمه (مثل P-1001)..."
            className="h-11 w-full text-sm outline-none"
          />
        </div>

        {/* شريط فلترة سريع بالأقسام داخل لوحة المخزون */}
        {categories.length > 0 && (
          <div className="mt-4 flex items-center gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setSelectedCategoryFilter("all")}
              className={`shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                effectiveCategoryFilter === "all"
                  ? "border-emerald-600 bg-emerald-600 text-white shadow-xs"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              الكل ({products.length})
            </button>
            {categories.map((cat) => {
              const active = effectiveCategoryFilter === cat.id;
              const count = productCountByCategory.map[cat.id] || 0;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategoryFilter(cat.id)}
                  className={`shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                    active
                      ? "border-emerald-600 bg-emerald-600 text-white shadow-xs"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  {cat.name}
                  {!cat.is_active ? " · مخفي" : ""} ({count})
                </button>
              );
            })}
            {productCountByCategory.uncategorized > 0 && (
              <button
                type="button"
                onClick={() => setSelectedCategoryFilter("uncategorized")}
                className={`shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                  effectiveCategoryFilter === "uncategorized"
                    ? "border-slate-800 bg-slate-800 text-white shadow-xs"
                    : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50"
                }`}
              >
                بدون قسم ({productCountByCategory.uncategorized})
              </button>
            )}
          </div>
        )}

        {loading ? (
          <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-64 animate-pulse rounded-2xl bg-white" />
            ))}
          </div>
        ) : filteredProducts.length === 0 ? (
          <Card className="mt-6 p-12 text-center text-slate-400">
            <Package size={40} className="mx-auto text-slate-200" />
            <p className="mt-3 text-sm font-bold">
              {products.length === 0
                ? "لم تضف أي منتجات بعد."
                : "لا توجد منتجات مطابقة للبحث."}
            </p>
          </Card>
        ) : (
          <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {filteredProducts.map((p) => {
              const isLockedForRenewal = lockedProductIds.has(p.id);
              const isHiddenByFreeLimit = freeOverflowProductIds.has(p.id);
              const isManuallyHidden = !p.is_active;
              const isOutOfStock = p.stock <= 0;

              return (
                <Card
                  key={p.id}
                  className={`overflow-hidden p-4 ${
                    isLockedForRenewal
                      ? "border-amber-200 bg-amber-50/20"
                      : isHiddenByFreeLimit || isManuallyHidden
                      ? "border-slate-200 bg-slate-50/50"
                      : ""
                  }`}
                >
                  <div className="relative h-40 w-full overflow-hidden rounded-xl bg-slate-50">
                    {p.image_url ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={p.image_url}
                        alt={p.name}
                        className={`h-full w-full object-cover ${
                          isLockedForRenewal ||
                          isOutOfStock ||
                          isHiddenByFreeLimit ||
                          isManuallyHidden
                            ? "opacity-55 grayscale-[35%]"
                            : ""
                        }`}
                      />
                    ) : (
                      <div className="grid h-full w-full place-items-center bg-emerald-50/50 text-emerald-300">
                        <Package size={40} />
                      </div>
                    )}

                    {p.images.length > 1 && (
                      <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full bg-slate-900/75 px-2 py-0.5 text-[10px] font-black text-white backdrop-blur-xs">
                        <Images size={11} />
                        {p.images.length}
                      </span>
                    )}

                    {/* ختم مائل: مقيد للتجديد / مخفي مؤقتاً / منتهي الكمية */}
                    {isLockedForRenewal ? (
                      <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-slate-900/20">
                        <span className="-rotate-12 rounded-xl border-2 border-amber-500 bg-amber-600/95 px-4 py-1.5 text-xs font-black text-white shadow-lg">
                          مقيد للتجديد
                        </span>
                      </div>
                    ) : isManuallyHidden ? (
                      <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-slate-900/15">
                        <span className="-rotate-12 rounded-xl border-2 border-slate-500 bg-slate-700/95 px-3.5 py-1.5 text-xs font-black text-white shadow-lg">
                          مخفي عن المتجر
                        </span>
                      </div>
                    ) : isHiddenByFreeLimit ? (
                      <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-slate-900/15">
                        <span className="-rotate-12 rounded-xl border-2 border-slate-500 bg-slate-800/95 px-3.5 py-1.5 text-[11px] font-black text-white shadow-lg">
                          مخفي مؤقتاً (فوق حد المجانية)
                        </span>
                      </div>
                    ) : isOutOfStock ? (
                      <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-slate-900/15">
                        <span className="-rotate-12 rounded-xl border-2 border-rose-600 bg-rose-600/95 px-4 py-1.5 text-xs font-black text-white shadow-lg">
                          منتهي الكمية
                        </span>
                      </div>
                    ) : null}
                  </div>

                  <div className="mt-4 flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                        <span
                          dir="ltr"
                          className="inline-flex items-center gap-0.5 rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-black text-slate-700"
                          title="رقم المنتج"
                        >
                          <Hash size={10} className="text-slate-400" />
                          {p.product_code}
                        </span>
                        {p.category_id && categoryNameMap[p.category_id] && (
                          <span className="truncate rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                            {categoryNameMap[p.category_id]}
                          </span>
                        )}
                        {p.options.length > 0 && (
                          <span className="truncate rounded-full bg-violet-50 border border-violet-100 px-2 py-0.5 text-[10px] font-bold text-violet-700">
                            {p.options.map((g) => g.name).join(" · ")}
                          </span>
                        )}
                      </div>
                      <h2 className="truncate font-black text-slate-900">
                        {p.name}
                      </h2>
                      {(() => {
                        const effCurr = resolveProductCurrency(
                          store.currency,
                          p.currency
                        );
                        const discount = computeProductDiscount(
                          p.price,
                          p.compare_at_price
                        );
                        return (
                          <div className="mt-1 flex flex-wrap items-center gap-2">
                            <p className="text-base font-black text-emerald-600">
                              {formatPrice(p.price, effCurr)}
                            </p>
                            {discount.hasDiscount &&
                              p.compare_at_price !== null && (
                                <>
                                  <span className="text-xs font-bold text-slate-400 line-through">
                                    {formatPrice(p.compare_at_price, effCurr)}
                                  </span>
                                  <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-black text-rose-600">
                                    خصم {discount.discountPercent}%
                                  </span>
                                </>
                              )}
                          </div>
                        );
                      })()}
                    </div>
                  </div>

                  {p.description && (
                    <p className="mt-2 line-clamp-2 text-xs leading-5 text-slate-500">
                      {p.description}
                    </p>
                  )}

                  <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                    <span className="text-xs text-slate-500">
                      المخزون:{" "}
                      <b
                        className={
                          isOutOfStock
                            ? "text-rose-600"
                            : p.stock < 4
                            ? "text-amber-600"
                            : "text-slate-800"
                        }
                      >
                        {p.stock} قطعة
                      </b>
                    </span>

                    <div className="flex items-center gap-1.5">
                      {!store.isExpired && (
                        <button
                          type="button"
                          disabled={togglingActiveId === p.id}
                          onClick={() => void handleToggleProductActive(p)}
                          title={
                            p.is_active
                              ? "إخفاء المنتج عن واجهة المتجر"
                              : "إظهار المنتج في واجهة المتجر"
                          }
                          className={`inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-bold transition cursor-pointer disabled:opacity-60 ${
                            p.is_active
                              ? "bg-slate-100 text-slate-600 hover:bg-slate-200"
                              : "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                          }`}
                        >
                          {p.is_active ? <EyeOff size={12} /> : <Eye size={12} />}
                          {p.is_active ? "إخفاء" : "إظهار"}
                        </button>
                      )}

                      {isLockedForRenewal && (
                        <button
                          type="button"
                          onClick={() => handleOpenViewReadOnly(p)}
                          className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-200 cursor-pointer"
                        >
                          <Eye size={13} /> عرض
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handleOpenEditModal(p)}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold cursor-pointer ${
                          store.isExpired
                            ? "bg-slate-100 text-slate-400"
                            : "bg-blue-50 text-blue-600 hover:bg-blue-100"
                        }`}
                      >
                        {store.isExpired ? <Lock size={12} /> : <Edit3 size={12} />}
                        تعديل
                      </button>

                      <button
                        type="button"
                        onClick={() => handleOpenDeleteModal(p.id)}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold cursor-pointer ${
                          store.isExpired
                            ? "bg-slate-100 text-slate-400"
                            : "bg-rose-50 text-rose-600 hover:bg-rose-100"
                        }`}
                      >
                        {store.isExpired ? <Lock size={12} /> : <Trash2 size={12} />}
                        حذف
                      </button>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )}

        <ProductFormModal
          isOpen={isProductModalOpen}
          onClose={() => {
            setIsProductModalOpen(false);
            setModalError("");
          }}
          onSubmit={handleSaveProduct}
          initialData={selectedProduct}
          userId={user.id}
          storeId={store.id}
          categories={categories}
          maxCategories={store.maxCategories}
          maxOptionGroups={store.maxOptionGroups}
          maxOptionValues={store.maxOptionValues}
          allowsDiscounts={store.allowsDiscounts}
          planCode={store.planCode}
          onQuickCreateCategory={handleQuickCreateCategory}
          onRequestUpgrade={() => setIsUpgradeModalOpen(true)}
          isLoading={saving}
          readOnly={isReadOnlyModal}
          currencySymbol={getCurrencySymbol(store.currency)}
          allowCurrencySelect={isUnspecifiedCurrency(store.currency)}
          defaultCurrency={resolveProductCurrency(store.currency)}
          error={modalError}
        />

        <ProductCategoriesModal
          isOpen={isCategoriesModalOpen}
          onClose={() => setIsCategoriesModalOpen(false)}
          storeId={store.id}
          storeCategory={store.category}
          planCode={store.planCode}
          maxCategories={store.maxCategories}
          isExpired={store.isExpired}
          categories={categories}
          products={products}
          onChanged={reloadProducts}
          onRequestUpgrade={() => setIsUpgradeModalOpen(true)}
          onRequestRenewal={() => {
            setIsCategoriesModalOpen(false);
            setIsRenewalDialogOpen(true);
          }}
        />

        <InventoryLogsModal
          isOpen={isLogsModalOpen}
          onClose={() => setIsLogsModalOpen(false)}
          storeId={store.id}
          storeTimezone={store.timezone}
        />

        <ConfirmationModal
          isOpen={isDeleteModalOpen}
          onClose={() => setIsDeleteModalOpen(false)}
          onConfirm={handleConfirmDelete}
          title="تأكيد حذف المنتج"
          description="هل أنت متأكد من حذف هذا المنتج؟ لن تتمكن من استرجاع بياناته بعد الحذف."
          confirmText="نعم، احذف"
          variant="danger"
        />

        {/* ديالوق تنبيه انتهاء الاشتراك ورفع القيد */}
        {isRenewalDialogOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
            onClick={() => setIsRenewalDialogOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-2xl bg-white p-6 text-right shadow-2xl"
              dir="rtl"
            >
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-600">
                <Lock size={24} />
              </div>
              <h3 className="mt-4 text-lg font-black text-slate-900">
                يلزم تجديد الاشتراك لرفع القيد
              </h3>
              <p className="mt-2 text-sm leading-6 text-slate-600">
                انتهت صلاحية اشتراكك السنوي، لذلك تم تعطيل إضافة وتعديل وحذف المنتجات وتقييد المنتجات الإضافية ما بعد الـ {store.baseMaxProducts} منتجاً الأساسية. جدّد اشتراكك الآن لرفع القيد فوراً دون فقدان أي بيانات.
              </p>
              <div className="mt-6 flex items-center justify-end gap-3">
                <Button
                  variant="outline"
                  onClick={() => setIsRenewalDialogOpen(false)}
                >
                  لاحقاً
                </Button>
                <Button
                  onClick={() => {
                    setIsRenewalDialogOpen(false);
                    setIsUpgradeModalOpen(true);
                  }}
                >
                  تجديد الاشتراك الآن
                </Button>
              </div>
            </div>
          </div>
        )}

        <UpgradePlanModal
          isOpen={isUpgradeModalOpen}
          onClose={() => setIsUpgradeModalOpen(false)}
          userId={user.id}
          storeId={store.id}
          storeName={store.name}
          isRenewal={store.isExpired}
          currentPlanCode={store.planCode}
          currentSubscriptionStatus={store.subscriptionStatus}
          currentSubscriptionExpiresAt={store.subscriptionExpiresAt}
          defaultSenderName={user.fullName}
          defaultSenderPhone={store.whatsapp}
          onSuccess={(created) => {
            showToast(
              created.payment_method === "whatsapp_request"
                ? "تم استلام طلب الترقية بنجاح. يمكنك متابعته من إعدادات المتجر."
                : "تم إرسال سند الإيداع للمراجعة. يمكنك متابعة حالته من إعدادات المتجر.",
              "success"
            );
          }}
        />
      </div>
    </AppShell>
  );
}
