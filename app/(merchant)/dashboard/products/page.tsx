"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { AppShell } from "@/components/app-shell";
import { Card } from "@/components/ui/card";
import ProductFormModal, {
  type ProductFormData,
} from "@/components/products/ProductModal";
import { InventoryLogsModal } from "@/components/products/InventoryLogsModal";
import ConfirmationModal from "@/components/ui/confirmation";
import { Toast, type ToastMessage } from "@/components/ui/toast";
import { UpgradePlanModal } from "@/components/dashboard/UpgradePlanModal";
import { Button } from "@/components/ui/button";
import {
  Eye,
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
import { getErrorMessage } from "@/lib/utils";

type RawProductRow = {
  id: string;
  name: string;
  price: number | string | null;
  currency?: string | null;
  stock: number | null;
  description: string | null;
  image_url: string | null;
  images?: string[] | null;
  created_at: string;
};

type ProductRow = ProductFormData & {
  created_at: string;
};

async function queryStoreProducts(storeId: string) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("products")
    .select(
      "id, name, price, currency, stock, description, image_url, images, created_at"
    )
    .eq("store_id", storeId)
    .order("created_at", { ascending: false });

  if (error) {
    return { rows: [] as ProductRow[], error: error.message };
  }

  const rows = ((data || []) as RawProductRow[]).map((p) => {
    const normalizedImages = normalizeProductImages(p.images, p.image_url);
    return {
      id: p.id,
      name: p.name,
      price: Number(p.price ?? 0),
      currency: resolveProductCurrency("UNSPECIFIED", p.currency),
      stock: Number(p.stock ?? 0),
      description: p.description || "",
      image_url: normalizedImages[0] || "",
      images: normalizedImages,
      created_at: p.created_at,
    };
  });

  return { rows, error: "" };
}

export default function ProductsPage() {
  const router = useRouter();
  const { user, store } = useMerchantStore();
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [errorMsg, setErrorMsg] = useState("");
  const [modalError, setModalError] = useState("");
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // المودالات
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [isReadOnlyModal, setIsReadOnlyModal] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isLogsModalOpen, setIsLogsModalOpen] = useState(false);
  const [isRenewalDialogOpen, setIsRenewalDialogOpen] = useState(false);
  const [isUpgradeModalOpen, setIsUpgradeModalOpen] = useState(false);

  const [selectedProduct, setSelectedProduct] = useState<ProductRow | null>(null);
  const [deletingProductId, setDeletingProductId] = useState<string | null>(null);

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
    const result = await queryStoreProducts(store.id);
    if (result.error) {
      setErrorMsg(result.error);
    } else {
      setProducts(result.rows);
    }
    setLoading(false);
  }, [store.id]);

  useEffect(() => {
    let active = true;
    queryStoreProducts(store.id).then((result) => {
      if (!active) return;
      if (result.error) {
        setErrorMsg(result.error);
      } else {
        setProducts(result.rows);
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [store.id]);

  // تحديد المنتجات المقيدة (أكثر من أول 50 منتجاً حسب تاريخ الإنشاء عند انتهاء الاشتراك)
  const lockedProductIds = useMemo(() => {
    if (!store.isExpired) return new Set<string>();
    const byOldest = [...products].sort((a, b) => {
      const diff =
        new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
      return diff !== 0 ? diff : a.id.localeCompare(b.id);
    });
    return new Set(byOldest.slice(50).map((p) => p.id));
  }, [products, store.isExpired]);

  const atProductLimit =
    !store.isExpired && products.length >= store.effectiveProductLimit;

  const handleOpenAddModal = () => {
    if (store.isExpired) {
      setIsRenewalDialogOpen(true);
      return;
    }

    if (atProductLimit) {
      showToast(
        store.planCode === "free"
          ? `وصلت إلى الحد الأقصى لعدد المنتجات في الباقة المجانية (${store.effectiveProductLimit} منتجات). قم بالترقية للباقة السنوية لرفع الحد إلى 50 منتجاً.`
          : `وصلت إلى الحد الأقصى لعدد المنتجات (${store.effectiveProductLimit} منتج). يمكنك زيادة حصة المنتجات من الإعدادات.`,
        "warning",
        store.planCode === "free"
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
            currency: effectiveCurrency,
            stock: data.stock,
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
            currency: effectiveCurrency,
            stock: data.stock,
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
      showToast(error.message, "error");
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

  const filteredProducts = products.filter((p) =>
    p.name.toLowerCase().includes(search.trim().toLowerCase())
  );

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

        {atProductLimit && (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm font-bold text-amber-900">
            <span>
              وصلت إلى الحد الأقصى المسموح به ({store.effectiveProductLimit} منتج).{" "}
              {store.planCode === "free"
                ? "اشترك في الباقة السنوية (100 ر.س أو ما يعادله بالعملة المحلية) لرفع الحد إلى 50 منتجاً."
                : "يمكنك زيادة 10 منتجات إضافية بـ 5 ر.س (أو ما يعادله بالعملة المحلية) من إعدادات المتجر."}
            </span>
            {store.planCode === "free" ? (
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
            placeholder="ابحث عن منتج..."
            className="h-11 w-full text-sm outline-none"
          />
        </div>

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
              const isOutOfStock = p.stock <= 0;

              return (
                <Card
                  key={p.id}
                  className={`overflow-hidden p-4 ${
                    isLockedForRenewal ? "border-amber-200 bg-amber-50/20" : ""
                  }`}
                >
                  <div className="relative h-40 w-full overflow-hidden rounded-xl bg-slate-50">
                    {p.image_url ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={p.image_url}
                        alt={p.name}
                        className={`h-full w-full object-cover ${
                          isLockedForRenewal || isOutOfStock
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

                    {/* ختم مائل: مقيد للتجديد */}
                    {isLockedForRenewal ? (
                      <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-slate-900/20">
                        <span className="-rotate-12 rounded-xl border-2 border-amber-500 bg-amber-600/95 px-4 py-1.5 text-xs font-black text-white shadow-lg">
                          مقيد للتجديد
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
                    <div className="min-w-0">
                      <h2 className="truncate font-black text-slate-900">
                        {p.name}
                      </h2>
                      <p className="mt-1 text-base font-black text-emerald-600">
                        {formatPrice(
                          p.price,
                          resolveProductCurrency(store.currency, p.currency)
                        )}
                      </p>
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

                    <div className="flex items-center gap-2">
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
          isLoading={saving}
          readOnly={isReadOnlyModal}
          currencySymbol={getCurrencySymbol(store.currency)}
          allowCurrencySelect={isUnspecifiedCurrency(store.currency)}
          defaultCurrency={resolveProductCurrency(store.currency)}
          error={modalError}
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
                انتهت صلاحية اشتراكك السنوي، لذلك تم تعطيل إضافة وتعديل وحذف المنتجات وتقييد المنتجات الإضافية ما بعد الـ 50 منتجاً الأساسية. جدّد اشتراكك الآن لرفع القيد فوراً دون فقدان أي بيانات.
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
          isRenewal={store.isExpired}
          defaultSenderName={user.fullName}
          defaultSenderPhone={store.whatsapp}
          onSuccess={() => {
            showToast(
              "تم إرسال سند الإيداع للمراجعة. يمكنك متابعة حالته من إعدادات المتجر.",
              "success"
            );
          }}
        />
      </div>
    </AppShell>
  );
}
