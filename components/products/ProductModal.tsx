"use client";

import React, { useRef, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  FolderKanban,
  Hash,
  ImagePlus,
  Loader2,
  Lock,
  Package,
  Percent,
  Plus,
  Star,
  Trash2,
  X,
} from "lucide-react";
import type { ProductCategoryItem } from "@/components/products/ProductCategoriesModal";
import { ProductOptionsEditor } from "@/components/products/ProductOptionsEditor";
import {
  DEFAULT_CURRENCY,
  formatPrice,
  getCurrencySymbol,
  PRODUCT_CURRENCIES,
  type ProductCurrencyCode,
} from "@/lib/currency";
import {
  normalizeProductOptions,
  type ProductOptionGroup,
} from "@/lib/product-options";
import { computeProductDiscount } from "@/lib/store-utils";
import { createClient } from "@/lib/supabase/client";
import {
  extractStoragePathFromPublicUrl,
  formatFileSize,
  MAX_PRODUCT_IMAGES,
  normalizeProductImages,
  prepareProductImageFile,
  PRODUCT_IMAGES_BUCKET,
} from "@/lib/upload";
import { getErrorMessage } from "@/lib/utils";

export const PRODUCT_NAME_MIN_LENGTH = 2;
export const PRODUCT_NAME_MAX_LENGTH = 100;
export const PRODUCT_DESCRIPTION_MAX_LENGTH = 600;
export const PRODUCT_PRICE_MAX = 99_999_999.99;
export const PRODUCT_STOCK_MAX = 999_999;

function normalizeArabicDigits(input: string): string {
  return input
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

function sanitizePriceInput(raw: string): string {
  const normalized = normalizeArabicDigits(raw).replace(/,/g, ".");
  let out = "";
  let hasDot = false;
  let intDigits = 0;
  let fracDigits = 0;

  for (const ch of normalized) {
    if (ch >= "0" && ch <= "9") {
      if (!hasDot) {
        if (intDigits >= 8) continue;
        intDigits += 1;
        out += ch;
      } else {
        if (fracDigits >= 2) continue;
        fracDigits += 1;
        out += ch;
      }
    } else if (ch === "." && !hasDot) {
      hasDot = true;
      out += out === "" ? "0." : ".";
    }
  }

  return out;
}

function sanitizeStockInput(raw: string): string {
  const digits = normalizeArabicDigits(raw).replace(/[^0-9]/g, "").slice(0, 6);
  if (!digits) return "";
  return digits.replace(/^0+(?=\d)/, "");
}

export interface ProductFormData {
  id: string;
  product_code?: string;
  name: string;
  price: number;
  compare_at_price: number | null;
  currency: ProductCurrencyCode;
  stock: number;
  category_id: string | null;
  options: ProductOptionGroup[];
  description: string;
  image_url: string;
  images: string[];
  created_at?: string;
}

interface ProductFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (data: ProductFormData) => void;
  initialData?: ProductFormData | null;
  userId: string;
  storeId: string;
  categories?: ProductCategoryItem[];
  maxCategories?: number;
  maxOptionGroups?: number;
  maxOptionValues?: number;
  allowsDiscounts?: boolean;
  planCode?: string;
  onQuickCreateCategory?: (name: string) => Promise<ProductCategoryItem | null>;
  onRequestUpgrade?: () => void;
  isLoading?: boolean;
  readOnly?: boolean;
  currencySymbol?: string;
  allowCurrencySelect?: boolean;
  defaultCurrency?: ProductCurrencyCode;
  error?: string;
}

function ProductFormBody({
  onClose,
  onSubmit,
  initialData = null,
  userId,
  storeId,
  categories = [],
  maxCategories = 3,
  maxOptionGroups = 1,
  maxOptionValues = 8,
  allowsDiscounts = false,
  planCode = "free",
  onQuickCreateCategory,
  onRequestUpgrade,
  isLoading = false,
  readOnly = false,
  currencySymbol = "ر.ي",
  allowCurrencySelect = false,
  defaultCurrency = DEFAULT_CURRENCY,
  error,
}: Omit<ProductFormModalProps, "isOpen">) {
  const [name, setName] = useState(() => initialData?.name || "");
  const [priceStr, setPriceStr] = useState(() =>
    initialData ? String(initialData.price ?? "") : ""
  );
  const [compareAtPriceStr, setCompareAtPriceStr] = useState(() =>
    initialData?.compare_at_price !== null &&
    initialData?.compare_at_price !== undefined
      ? String(initialData.compare_at_price)
      : ""
  );
  const [currency, setCurrency] = useState<ProductCurrencyCode>(
    () => initialData?.currency || defaultCurrency
  );
  const [stockStr, setStockStr] = useState(() =>
    initialData ? String(initialData.stock ?? "") : "1"
  );
  const [categoryId, setCategoryId] = useState<string>(
    () => initialData?.category_id || ""
  );
  const [quickCatOpen, setQuickCatOpen] = useState(false);
  const [quickCatName, setQuickCatName] = useState("");
  const [quickCatSaving, setQuickCatSaving] = useState(false);
  const [quickCatError, setQuickCatError] = useState("");
  const [description, setDescription] = useState(
    () => initialData?.description || ""
  );
  const [options, setOptions] = useState<ProductOptionGroup[]>(() =>
    normalizeProductOptions(initialData?.options)
  );
  const [images, setImages] = useState<string[]>(() =>
    normalizeProductImages(initialData?.images, initialData?.image_url)
  );
  const [selectedImageIdx, setSelectedImageIdx] = useState(0);
  const [uploadingImages, setUploadingImages] = useState(false);
  const [uploadHint, setUploadHint] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [localError, setLocalError] = useState("");

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  // تتبّع الصور المرفوعة خلال هذه الجلسة لتنظيفها تلقائياً إذا ألغى التاجر الحفظ
  const sessionUploadedPathsRef = useRef<string[]>([]);

  const handleCancelClose = () => {
    if (uploadingImages || isLoading) return;
    const orphanPaths = [...sessionUploadedPathsRef.current];
    sessionUploadedPathsRef.current = [];
    if (orphanPaths.length > 0) {
      const supabase = createClient();
      void supabase.storage.from(PRODUCT_IMAGES_BUCKET).remove(orphanPaths);
    }
    onClose();
  };

  const handleFilesSelected = async (incoming: FileList | File[] | null) => {
    if (!incoming || readOnly) return;
    const selectedFiles = Array.from(incoming);
    if (selectedFiles.length === 0) return;

    const remainingSlots = MAX_PRODUCT_IMAGES - images.length;
    if (remainingSlots <= 0) {
      setLocalError(
        `الحد الأقصى لصور المنتج هو ${MAX_PRODUCT_IMAGES} صور. احذف صورة أولاً لإضافة غيرها.`
      );
      return;
    }

    const filesToProcess = selectedFiles.slice(0, remainingSlots);
    const truncated = selectedFiles.length > remainingSlots;

    setUploadingImages(true);
    setLocalError("");
    setUploadHint("");

    const supabase = createClient();
    const newlyAddedUrls: string[] = [];
    const errors: string[] = [];
    let compressedCount = 0;

    try {
      for (const rawFile of filesToProcess) {
        try {
          const { file: readyFile, wasCompressed } =
            await prepareProductImageFile(rawFile);
          if (wasCompressed) compressedCount += 1;

          const extFromName =
            readyFile.name.split(".").pop()?.toLowerCase() || "webp";
          const safeExt = /^[a-z0-9]{2,5}$/.test(extFromName)
            ? extFromName
            : "webp";
          const randomPart = Math.random().toString(36).slice(2, 8);
          const storagePath = `${userId}/${storeId}/${Date.now()}-${randomPart}.${safeExt}`;

          const { error: uploadErr } = await supabase.storage
            .from(PRODUCT_IMAGES_BUCKET)
            .upload(storagePath, readyFile, {
              contentType: readyFile.type || undefined,
              upsert: false,
            });

          if (uploadErr) {
            throw uploadErr;
          }

          const { data: pub } = supabase.storage
            .from(PRODUCT_IMAGES_BUCKET)
            .getPublicUrl(storagePath);

          if (!pub?.publicUrl) {
            throw new Error("تعذر الحصول على رابط الصورة المرفوعة.");
          }

          sessionUploadedPathsRef.current.push(storagePath);
          newlyAddedUrls.push(pub.publicUrl);
        } catch (fileErr: unknown) {
          errors.push(
            `${rawFile.name}: ${getErrorMessage(fileErr, "تعذر رفع الصورة.")}`
          );
        }
      }

      if (newlyAddedUrls.length > 0) {
        const nextFocusIdx = images.length;
        setImages((prev) =>
          [...prev, ...newlyAddedUrls].slice(0, MAX_PRODUCT_IMAGES)
        );
        setSelectedImageIdx(Math.min(nextFocusIdx, MAX_PRODUCT_IMAGES - 1));
        const lastInfo =
          compressedCount > 0
            ? `تم رفع ${newlyAddedUrls.length} ${
                newlyAddedUrls.length === 1 ? "صورة" : "صور"
              } وضغطها تلقائياً.`
            : `تم رفع ${newlyAddedUrls.length} ${
                newlyAddedUrls.length === 1 ? "صورة" : "صور"
              } بنجاح.`;
        setUploadHint(
          truncated
            ? `${lastInfo} (أُضيفت ${remainingSlots} فقط لبلوغ الحد الأقصى).`
            : lastInfo
        );
      }

      if (errors.length > 0) {
        setLocalError(errors.join(" — "));
      }
    } finally {
      setUploadingImages(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const handleRemoveImage = (index: number) => {
    if (readOnly) return;
    const urlToRemove = images[index];
    const nextLength = Math.max(0, images.length - 1);
    setImages((prev) => prev.filter((_, idx) => idx !== index));
    setSelectedImageIdx((curr) =>
      nextLength === 0 ? 0 : Math.min(curr, nextLength - 1)
    );
    setUploadHint("");

    const path = extractStoragePathFromPublicUrl(
      urlToRemove,
      PRODUCT_IMAGES_BUCKET
    );
    if (path && sessionUploadedPathsRef.current.includes(path)) {
      sessionUploadedPathsRef.current = sessionUploadedPathsRef.current.filter(
        (p) => p !== path
      );
      const supabase = createClient();
      void supabase.storage.from(PRODUCT_IMAGES_BUCKET).remove([path]);
    }
  };

  const handleSetPrimary = (index: number) => {
    if (readOnly || index <= 0 || index >= images.length) return;
    setImages((prev) => {
      const next = [...prev];
      const [chosen] = next.splice(index, 1);
      next.unshift(chosen);
      return next;
    });
    setSelectedImageIdx(0);
  };

  const handleMoveImage = (index: number, delta: -1 | 1) => {
    if (readOnly) return;
    const target = index + delta;
    if (target < 0 || target >= images.length) return;
    setImages((prev) => {
      const next = [...prev];
      const temp = next[index];
      next[index] = next[target];
      next[target] = temp;
      return next;
    });
    setSelectedImageIdx(target);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly || uploadingImages) return;
    setLocalError("");

    const cleanName = name.trim();
    if (cleanName.length < PRODUCT_NAME_MIN_LENGTH) {
      setLocalError("يرجى إدخال اسم منتج من حرفين على الأقل.");
      return;
    }
    if (cleanName.length > PRODUCT_NAME_MAX_LENGTH) {
      setLocalError(
        `الحد الأقصى لاسم المنتج هو ${PRODUCT_NAME_MAX_LENGTH} حرف.`
      );
      return;
    }

    const cleanDescription = description.trim();
    if (cleanDescription.length > PRODUCT_DESCRIPTION_MAX_LENGTH) {
      setLocalError(
        `الحد الأقصى لوصف المنتج هو ${PRODUCT_DESCRIPTION_MAX_LENGTH} حرف.`
      );
      return;
    }

    const parsedPrice = priceStr.trim() === "" ? NaN : Number(priceStr);
    if (
      !Number.isFinite(parsedPrice) ||
      parsedPrice < 0 ||
      parsedPrice > PRODUCT_PRICE_MAX
    ) {
      setLocalError("السعر يجب أن يكون رقماً صحيحاً بين 0 و 99,999,999.");
      return;
    }

    let parsedCompareAt: number | null = null;
    if (allowsDiscounts && compareAtPriceStr.trim() !== "") {
      const numCompare = Number(compareAtPriceStr);
      if (
        !Number.isFinite(numCompare) ||
        numCompare <= 0 ||
        numCompare > PRODUCT_PRICE_MAX
      ) {
        setLocalError(
          "السعر قبل الخصم يجب أن يكون رقماً صحيحاً ولا يتجاوز 99,999,999."
        );
        return;
      }
      if (numCompare <= parsedPrice) {
        setLocalError(
          "السعر قبل الخصم يجب أن يكون أكبر من سعر البيع الحالي."
        );
        return;
      }
      parsedCompareAt = Math.round(numCompare * 100) / 100;
    }

    const parsedStock =
      stockStr.trim() === "" ? NaN : Number.parseInt(stockStr, 10);
    if (
      !Number.isInteger(parsedStock) ||
      parsedStock < 0 ||
      parsedStock > PRODUCT_STOCK_MAX
    ) {
      setLocalError("الكمية يجب أن تكون عدداً صحيحاً بين 0 و 999,999.");
      return;
    }

    const cleanImages = normalizeProductImages(images);

    // التحقق من صحة مجموعات الخيارات إن وُجدت
    const sanitizedOptions: ProductOptionGroup[] = [];
    const seenGroups = new Set<string>();
    for (const g of options) {
      const gName = g.name.trim();
      if (!gName) {
        setLocalError("يرجى إدخال اسم لكل مجموعة خيارات أو حذف المجموعة الفارغة.");
        return;
      }
      if (seenGroups.has(gName.toLowerCase())) {
        setLocalError(`لا يمكن تكرار اسم مجموعة الخيارات "${gName}".`);
        return;
      }
      seenGroups.add(gName.toLowerCase());
      if (g.values.length === 0) {
        setLocalError(`يرجى إضافة قيمة واحدة على الأقل داخل خيار "${gName}".`);
        return;
      }
      sanitizedOptions.push({
        name: gName,
        values: g.values.map((v) => ({
          label: v.label.trim(),
          price_delta: Math.max(0, Math.round(Number(v.price_delta || 0) * 100) / 100),
          available: Boolean(v.available),
        })),
      });
    }

    onSubmit({
      id: initialData?.id || "",
      product_code: initialData?.product_code,
      name: cleanName,
      price: Math.round(parsedPrice * 100) / 100,
      compare_at_price: parsedCompareAt,
      currency: allowCurrencySelect ? currency : defaultCurrency,
      stock: parsedStock,
      category_id: categoryId || null,
      options: sanitizedOptions,
      description: cleanDescription,
      image_url: cleanImages[0] || "",
      images: cleanImages,
    });
  };

  const atCategoryLimit = categories.length >= maxCategories;

  const handleQuickCreateCategory = async () => {
    if (!onQuickCreateCategory || readOnly || quickCatSaving) return;
    setQuickCatError("");
    const clean = quickCatName.trim();
    if (!clean) {
      setQuickCatError("أدخل اسم القسم أولاً.");
      return;
    }
    if (clean.length > 40) {
      setQuickCatError("الحد الأقصى لاسم القسم 40 حرفاً.");
      return;
    }
    if (atCategoryLimit) {
      setQuickCatError(
        planCode === "free"
          ? `وصلت للحد الأقصى للأقسام في الباقة المجانية (${maxCategories} أقسام).`
          : `وصلت للحد الأقصى للأقسام (${maxCategories} قسماً).`
      );
      return;
    }

    setQuickCatSaving(true);
    try {
      const created = await onQuickCreateCategory(clean);
      if (created) {
        setCategoryId(created.id);
        setQuickCatName("");
        setQuickCatOpen(false);
      }
    } catch (err: unknown) {
      setQuickCatError(getErrorMessage(err, "تعذر إنشاء القسم."));
    } finally {
      setQuickCatSaving(false);
    }
  };

  const displayError = localError || error;
  const canAddMore = !readOnly && images.length < MAX_PRODUCT_IMAGES;
  const activeImgIdx =
    images.length > 0 ? Math.min(selectedImageIdx, images.length - 1) : 0;
  const activeImageUrl = images[activeImgIdx] || null;
  const descLen = description.length;
  const nameLen = name.length;
  const activeCurrencyCode = allowCurrencySelect ? currency : defaultCurrency;
  const liveDiscountMeta = computeProductDiscount(
    priceStr.trim() === "" ? NaN : Number(priceStr),
    compareAtPriceStr.trim() === "" ? null : Number(compareAtPriceStr)
  );
  const compareAtNotHigher =
    compareAtPriceStr.trim() !== "" &&
    priceStr.trim() !== "" &&
    Number.isFinite(Number(compareAtPriceStr)) &&
    Number.isFinite(Number(priceStr)) &&
    Number(compareAtPriceStr) <= Number(priceStr);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-3 sm:p-5"
      onClick={handleCancelClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl text-right"
        dir="rtl"
      >
        {/* الرأس الثابت */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-emerald-50 text-emerald-600">
              <Package size={20} />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-lg font-black text-slate-900 sm:text-xl">
                  {readOnly
                    ? "بيانات المنتج"
                    : initialData
                    ? "تعديل منتج"
                    : "إضافة منتج جديد"}
                </h3>
                {initialData?.product_code && (
                  <span
                    dir="ltr"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 px-2 py-0.5 font-mono text-xs font-black text-slate-700"
                  >
                    <Hash size={11} className="text-slate-400" />
                    {initialData.product_code}
                  </span>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={handleCancelClose}
            disabled={uploadingImages || isLoading}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition cursor-pointer disabled:opacity-40"
            aria-label="إغلاق"
          >
            <X size={20} />
          </button>
        </div>

        {/* جسم النموذج القابل للتمرير بتصميم متوازن من عمودين في الشاشات الكبيرة */}
        <form
          id="product-form"
          onSubmit={handleSubmit}
          className="flex flex-1 flex-col overflow-hidden"
        >
          <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-6">
            {readOnly && (
              <div className="mb-4 flex items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-bold text-amber-800">
                <Lock size={15} className="shrink-0 text-amber-600" />
                <span>
                  هذا المنتج مقيد لانتهاء الاشتراك السنوي. جدّد الاشتراك لرفع
                  القيد وتفعيله مجدداً.
                </span>
              </div>
            )}

            {displayError && !readOnly && (
              <div className="mb-4 rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-bold text-rose-700">
                {displayError}
              </div>
            )}

            <div className="grid gap-5 lg:grid-cols-[1.15fr_0.85fr] lg:items-start">
              {/* العمود الأيمن: البيانات الأساسية */}
              <div className="space-y-4">
                {/* اسم المنتج */}
                <div>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <label className="text-xs font-black text-slate-700">
                      اسم المنتج <span className="text-rose-500">*</span>
                    </label>
                    <span
                      className={`text-[11px] font-bold ${
                        nameLen >= PRODUCT_NAME_MAX_LENGTH
                          ? "text-rose-600"
                          : nameLen >= 85
                          ? "text-amber-600"
                          : "text-slate-400"
                      }`}
                    >
                      {nameLen} / {PRODUCT_NAME_MAX_LENGTH}
                    </span>
                  </div>
                  <input
                    type="text"
                    required
                    maxLength={PRODUCT_NAME_MAX_LENGTH}
                    disabled={readOnly}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-medium text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/15 disabled:bg-slate-50 disabled:text-slate-500 transition"
                    placeholder="مثلاً: عباية كريب أسود مطرزة"
                  />
                </div>

                {/* القسم */}
                <div>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <label className="flex items-center gap-1.5 text-xs font-black text-slate-700">
                      <FolderKanban size={13} className="text-slate-400" />
                      القسم{" "}
                      <span className="font-medium text-slate-400">
                        (اختياري)
                      </span>
                    </label>
                    {!readOnly && onQuickCreateCategory && (
                      <button
                        type="button"
                        disabled={atCategoryLimit}
                        onClick={() => {
                          setQuickCatError("");
                          setQuickCatOpen((prev) => !prev);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-bold text-emerald-700 hover:bg-emerald-50 disabled:text-slate-400 disabled:hover:bg-transparent transition cursor-pointer disabled:cursor-not-allowed"
                      >
                        <Plus size={12} />
                        {atCategoryLimit
                          ? `الحد الأقصى (${maxCategories})`
                          : quickCatOpen
                          ? "إغلاق"
                          : "قسم جديد"}
                      </button>
                    )}
                  </div>

                  <select
                    disabled={readOnly}
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-800 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/15 disabled:bg-slate-50 disabled:text-slate-500 transition"
                  >
                    <option value="">بدون قسم</option>
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                        {!cat.is_active ? " (مخفي)" : ""}
                      </option>
                    ))}
                  </select>

                  {quickCatOpen && !readOnly && onQuickCreateCategory && (
                    <div className="mt-2 rounded-xl border border-emerald-200 bg-emerald-50/50 p-2.5">
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          maxLength={40}
                          value={quickCatName}
                          onChange={(e) => setQuickCatName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              void handleQuickCreateCategory();
                            }
                          }}
                          placeholder="اسم القسم الجديد..."
                          className="h-9 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold outline-none focus:border-emerald-500"
                        />
                        <button
                          type="button"
                          disabled={quickCatSaving || !quickCatName.trim()}
                          onClick={() => void handleQuickCreateCategory()}
                          className="inline-flex h-9 shrink-0 items-center gap-1 rounded-lg bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                        >
                          {quickCatSaving ? (
                            <Loader2 size={13} className="animate-spin" />
                          ) : (
                            <Check size={13} />
                          )}
                          إضافة
                        </button>
                      </div>
                      {quickCatError && (
                        <p className="mt-1.5 text-[11px] font-bold text-rose-600">
                          {quickCatError}
                        </p>
                      )}
                    </div>
                  )}
                </div>

                {/* السعر والكمية */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-xs font-black text-slate-700">
                      {allowCurrencySelect
                        ? "السعر والعملة"
                        : `السعر (${currencySymbol})`}{" "}
                      <span className="text-rose-500">*</span>
                    </label>
                    <div className={allowCurrencySelect ? "flex gap-1.5" : ""}>
                      <input
                        type="text"
                        inputMode="decimal"
                        dir="ltr"
                        required
                        disabled={readOnly}
                        value={priceStr}
                        onChange={(e) =>
                          setPriceStr(sanitizePriceInput(e.target.value))
                        }
                        className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-left font-mono text-sm font-bold text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/15 disabled:bg-slate-50 disabled:text-slate-500 transition"
                        placeholder="0.00"
                      />
                      {allowCurrencySelect && (
                        <select
                          aria-label="عملة المنتج"
                          disabled={readOnly}
                          value={currency}
                          onChange={(e) =>
                            setCurrency(e.target.value as ProductCurrencyCode)
                          }
                          className="h-11 w-24 shrink-0 rounded-xl border border-slate-200 bg-white px-2 text-xs font-bold text-slate-800 outline-none focus:border-emerald-500 disabled:bg-slate-50 disabled:text-slate-500"
                        >
                          {PRODUCT_CURRENCIES.map((cur) => (
                            <option key={cur.code} value={cur.code}>
                              {cur.symbol}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-black text-slate-700">
                      الكمية (المخزون) <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      dir="ltr"
                      required
                      disabled={readOnly}
                      value={stockStr}
                      onChange={(e) =>
                        setStockStr(sanitizeStockInput(e.target.value))
                      }
                      className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-left font-mono text-sm font-bold text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/15 disabled:bg-slate-50 disabled:text-slate-500 transition"
                      placeholder="10"
                    />
                  </div>
                </div>

                {/* السعر قبل الخصم (حصري للباقة الاحترافية السنوية) */}
                {allowsDiscounts ? (
                  <div>
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                      <label className="flex items-center gap-1.5 text-xs font-black text-slate-700">
                        <Percent size={13} className="text-rose-500" />
                        السعر قبل الخصم{" "}
                        <span className="font-medium text-slate-400">
                          (اختياري)
                        </span>
                      </label>
                      {liveDiscountMeta.hasDiscount && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 border border-rose-200 px-2 py-0.5 text-[10px] font-black text-rose-700">
                          خصم {liveDiscountMeta.discountPercent}% · توفير{" "}
                          {formatPrice(
                            liveDiscountMeta.savingsAmount,
                            activeCurrencyCode
                          )}
                        </span>
                      )}
                    </div>
                    <div className="relative">
                      <input
                        type="text"
                        inputMode="decimal"
                        dir="ltr"
                        disabled={readOnly}
                        value={compareAtPriceStr}
                        onChange={(e) =>
                          setCompareAtPriceStr(
                            sanitizePriceInput(e.target.value)
                          )
                        }
                        className={`h-11 w-full rounded-xl border bg-white pl-3.5 pr-9 text-left font-mono text-sm font-bold text-slate-900 outline-none focus:ring-2 disabled:bg-slate-50 disabled:text-slate-500 transition ${
                          compareAtNotHigher
                            ? "border-rose-300 focus:border-rose-500 focus:ring-rose-500/15"
                            : "border-slate-200 focus:border-emerald-500 focus:ring-emerald-500/15"
                        }`}
                        placeholder="اتركه فارغاً إذا لم يوجد خصم"
                      />
                      {compareAtPriceStr && !readOnly && (
                        <button
                          type="button"
                          onClick={() => setCompareAtPriceStr("")}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
                          title="إزالة الخصم"
                          aria-label="إزالة الخصم"
                        >
                          <X size={14} />
                        </button>
                      )}
                    </div>
                    {compareAtNotHigher && (
                      <p className="mt-1 text-[11px] font-bold text-rose-600">
                        يجب أن يكون السعر قبل الخصم أكبر من سعر البيع الحالي.
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200/80 bg-amber-50/60 px-3 py-2.5 text-xs">
                    <span className="flex items-center gap-1.5 font-bold text-amber-900">
                      <Lock size={13} className="shrink-0 text-amber-600" />
                      الخصومات والسعر قبل التخفيض (للباقة الأساسية والاحترافية)
                    </span>
                    {onRequestUpgrade && !readOnly && (
                      <button
                        type="button"
                        onClick={() => {
                          handleCancelClose();
                          onRequestUpgrade();
                        }}
                        className="rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-black text-white hover:bg-amber-700 transition cursor-pointer"
                      >
                        ترقية الآن
                      </button>
                    )}
                  </div>
                )}

                {/* وصف المنتج */}
                <div>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <label className="text-xs font-black text-slate-700">
                      وصف المنتج{" "}
                      <span className="font-medium text-slate-400">
                        (اختياري)
                      </span>
                    </label>
                    <span
                      className={`text-[11px] font-bold ${
                        descLen >= PRODUCT_DESCRIPTION_MAX_LENGTH
                          ? "text-rose-600"
                          : descLen >= 520
                          ? "text-amber-600"
                          : "text-slate-400"
                      }`}
                    >
                      {descLen} / {PRODUCT_DESCRIPTION_MAX_LENGTH}
                    </span>
                  </div>
                  <textarea
                    rows={4}
                    maxLength={PRODUCT_DESCRIPTION_MAX_LENGTH}
                    disabled={readOnly}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="w-full resize-none rounded-xl border border-slate-200 bg-white p-3 text-sm leading-6 text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/15 disabled:bg-slate-50 disabled:text-slate-500 transition"
                    placeholder="اكتب أهم التفاصيل (المقاسات، الألوان، الخامة...)"
                  />
                </div>
              </div>

              {/* العمود الأيسر: صور المنتج بتصميم مدمج ونظيف */}
              <div className="rounded-2xl border border-slate-200/80 bg-slate-50/60 p-4">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <span className="text-xs font-black text-slate-700">
                    صور المنتج{" "}
                    <span className="font-medium text-slate-400">(اختياري)</span>
                  </span>
                  <span className="rounded-full bg-white border border-slate-200 px-2 py-0.5 text-[11px] font-black text-slate-600">
                    {images.length} / {MAX_PRODUCT_IMAGES}
                  </span>
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  multiple
                  disabled={readOnly || uploadingImages}
                  className="hidden"
                  onChange={(e) => void handleFilesSelected(e.target.files)}
                />

                {images.length === 0 ? (
                  canAddMore ? (
                    <div
                      onDragOver={(e) => {
                        e.preventDefault();
                        setIsDragging(true);
                      }}
                      onDragLeave={() => setIsDragging(false)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setIsDragging(false);
                        void handleFilesSelected(e.dataTransfer.files);
                      }}
                      onClick={() =>
                        !uploadingImages && fileInputRef.current?.click()
                      }
                      className={`flex min-h-[220px] cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed p-5 text-center transition ${
                        isDragging
                          ? "border-emerald-500 bg-emerald-50/70"
                          : "border-slate-200 bg-white hover:border-emerald-400 hover:bg-emerald-50/20"
                      } ${uploadingImages ? "pointer-events-none opacity-70" : ""}`}
                    >
                      {uploadingImages ? (
                        <>
                          <Loader2
                            size={24}
                            className="animate-spin text-emerald-600"
                          />
                          <span className="text-xs font-black text-emerald-700">
                            جارٍ رفع الصور...
                          </span>
                        </>
                      ) : (
                        <>
                          <span className="grid h-12 w-12 place-items-center rounded-2xl bg-emerald-50 text-emerald-600">
                            <ImagePlus size={22} />
                          </span>
                          <span className="text-xs font-black text-slate-700">
                            اضغط لاختيار الصور أو اسحبها هنا
                          </span>
                          <span className="text-[11px] text-slate-400">
                            حتى {MAX_PRODUCT_IMAGES} صور · حد أقصى{" "}
                            {formatFileSize(1024 * 1024)} للصورة
                          </span>
                        </>
                      )}
                    </div>
                  ) : (
                    <div className="grid min-h-[160px] place-items-center rounded-2xl border border-slate-200 bg-white p-4 text-xs text-slate-400">
                      لا توجد صور لهذا المنتج.
                    </div>
                  )
                ) : (
                  <div className="space-y-2.5">
                    {/* معاينة الصورة المختارة حالياً */}
                    <div
                      className={`relative aspect-[16/11] w-full overflow-hidden rounded-2xl border bg-white ${
                        activeImgIdx === 0
                          ? "border-emerald-300"
                          : "border-slate-200"
                      }`}
                    >
                      {activeImageUrl && (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={activeImageUrl}
                          alt={`صورة المنتج ${activeImgIdx + 1}`}
                          className="h-full w-full object-cover"
                        />
                      )}
                      {activeImgIdx === 0 ? (
                        <span className="absolute top-2.5 right-2.5 inline-flex items-center gap-1 rounded-lg bg-emerald-600/95 px-2.5 py-1 text-[10px] font-black text-white shadow-xs">
                          <Star size={10} className="fill-white" />
                          الصورة الرئيسية
                        </span>
                      ) : (
                        <span className="absolute top-2.5 right-2.5 rounded-lg bg-slate-900/70 px-2.5 py-1 text-[10px] font-bold text-white backdrop-blur-xs">
                          صورة {activeImgIdx + 1} من {images.length}
                        </span>
                      )}
                    </div>

                    {/* شريط تحكم واحد واسع ومريح للصورة المعروضة حالياً (صف واحد ثابت دائماً) */}
                    {!readOnly && (
                      <div className="flex items-center justify-between gap-1.5 rounded-xl border border-slate-200/80 bg-white px-2 py-1.5">
                        {activeImgIdx === 0 ? (
                          <span className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-emerald-50 px-2.5 text-[11px] font-black text-emerald-700">
                            <Star size={12} className="fill-emerald-600" />
                            الرئيسية
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleSetPrimary(activeImgIdx)}
                            className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-amber-200 bg-amber-50 px-2 text-[11px] font-black text-amber-800 hover:bg-amber-100 transition cursor-pointer"
                          >
                            <Star size={12} />
                            تعيين كرئيسية
                          </button>
                        )}

                        <div className="flex shrink-0 items-center gap-1.5">
                          {images.length > 1 && (
                            <div className="flex items-center gap-0.5 rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                              <button
                                type="button"
                                disabled={activeImgIdx === 0}
                                onClick={() =>
                                  handleMoveImage(activeImgIdx, -1)
                                }
                                className="grid h-7 w-7 place-items-center rounded-md bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-30 cursor-pointer"
                                title="تقديم الصورة"
                                aria-label="تقديم الصورة"
                              >
                                <ChevronRight size={14} />
                              </button>
                              <button
                                type="button"
                                disabled={activeImgIdx === images.length - 1}
                                onClick={() => handleMoveImage(activeImgIdx, 1)}
                                className="grid h-7 w-7 place-items-center rounded-md bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-30 cursor-pointer"
                                title="تأخير الصورة"
                                aria-label="تأخير الصورة"
                              >
                                <ChevronLeft size={14} />
                              </button>
                            </div>
                          )}

                          <button
                            type="button"
                            onClick={() => handleRemoveImage(activeImgIdx)}
                            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100 transition cursor-pointer"
                            title="حذف هذه الصورة"
                            aria-label="حذف هذه الصورة"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    )}

                    {/* صف المصغّرات النظيف بدون أزرار مزدحمة */}
                    {images.length > 1 && (
                      <div className="grid grid-cols-5 gap-2">
                        {images.map((url, idx) => {
                          const isPrimary = idx === 0;
                          const isSelected = idx === activeImgIdx;
                          return (
                            <button
                              key={`${url}-${idx}`}
                              type="button"
                              onClick={() => setSelectedImageIdx(idx)}
                              className={`relative aspect-square w-full overflow-hidden rounded-xl border-2 bg-white transition cursor-pointer ${
                                isSelected
                                  ? "border-emerald-600 ring-2 ring-emerald-500/25"
                                  : "border-slate-200 opacity-75 hover:opacity-100 hover:border-slate-300"
                              }`}
                              aria-label={`معاينة الصورة ${idx + 1}`}
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={url}
                                alt={`صورة ${idx + 1}`}
                                className="h-full w-full object-cover"
                              />
                              {isPrimary && (
                                <span
                                  className="absolute top-1 right-1 grid h-4 w-4 place-items-center rounded-full bg-emerald-600 text-white shadow-xs"
                                  title="الصورة الرئيسية"
                                >
                                  <Star size={9} className="fill-white" />
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* زر إضافة صور إضافية بشكل مدمج */}
                    {canAddMore && (
                      <button
                        type="button"
                        disabled={uploadingImages}
                        onDragOver={(e) => {
                          e.preventDefault();
                          setIsDragging(true);
                        }}
                        onDragLeave={() => setIsDragging(false)}
                        onDrop={(e) => {
                          e.preventDefault();
                          setIsDragging(false);
                          void handleFilesSelected(e.dataTransfer.files);
                        }}
                        onClick={() => fileInputRef.current?.click()}
                        className={`flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-dashed text-xs font-bold transition cursor-pointer disabled:opacity-60 ${
                          isDragging
                            ? "border-emerald-500 bg-emerald-50 text-emerald-700"
                            : "border-slate-300 bg-white text-slate-700 hover:border-emerald-400 hover:text-emerald-700"
                        }`}
                      >
                        {uploadingImages ? (
                          <>
                            <Loader2 size={14} className="animate-spin" />
                            <span>جارٍ الرفع...</span>
                          </>
                        ) : (
                          <>
                            <ImagePlus size={14} />
                            <span>إضافة صورة أخرى</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                )}

                {uploadHint && (
                  <p className="mt-2.5 rounded-xl bg-emerald-50 px-2.5 py-1.5 text-[11px] font-bold text-emerald-700">
                    {uploadHint}
                  </p>
                )}
              </div>
            </div>

            {/* خيارات المنتج الاختيارية (مقاسات / ألوان / أحجام عبوات) */}
            <ProductOptionsEditor
              options={options}
              onChange={setOptions}
              maxGroups={maxOptionGroups}
              maxValuesPerGroup={maxOptionValues}
              planCode={planCode}
              currencySymbol={
                allowCurrencySelect
                  ? getCurrencySymbol(currency)
                  : currencySymbol
              }
              readOnly={readOnly}
            />
          </div>

          {/* الشريط السفلي الثابت */}
          <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 bg-slate-50/70 px-5 py-3.5 sm:px-6">
            <button
              type="button"
              onClick={handleCancelClose}
              disabled={uploadingImages || isLoading}
              className="h-10 rounded-xl border border-slate-200 bg-white px-4 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer disabled:opacity-50 transition"
            >
              {readOnly ? "إغلاق" : "إلغاء"}
            </button>
            {!readOnly && (
              <button
                type="submit"
                disabled={isLoading || uploadingImages}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-5 text-xs font-black text-white shadow-xs hover:bg-emerald-700 disabled:opacity-50 cursor-pointer transition"
              >
                {uploadingImages ? (
                  <>
                    <Loader2 size={14} className="animate-spin" />
                    جارٍ رفع الصور...
                  </>
                ) : isLoading ? (
                  <>
                    <Loader2 size={14} className="animate-spin" />
                    جارٍ الحفظ...
                  </>
                ) : initialData ? (
                  "حفظ التعديلات"
                ) : (
                  "إضافة المنتج"
                )}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}

export default function ProductFormModal({
  isOpen,
  initialData = null,
  ...rest
}: ProductFormModalProps) {
  if (!isOpen) return null;
  return (
    <ProductFormBody
      key={initialData?.id || "new-product"}
      initialData={initialData}
      {...rest}
    />
  );
}
