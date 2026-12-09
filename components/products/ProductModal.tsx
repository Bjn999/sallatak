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
  Plus,
  Star,
  Trash2,
} from "lucide-react";
import type { ProductCategoryItem } from "@/components/products/ProductCategoriesModal";
import {
  DEFAULT_CURRENCY,
  PRODUCT_CURRENCIES,
  type ProductCurrencyCode,
} from "@/lib/currency";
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

export interface ProductFormData {
  id: string;
  product_code?: string;
  name: string;
  price: number;
  currency: ProductCurrencyCode;
  stock: number;
  category_id: string | null;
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
  planCode?: string;
  onQuickCreateCategory?: (name: string) => Promise<ProductCategoryItem | null>;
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
  planCode = "free",
  onQuickCreateCategory,
  isLoading = false,
  readOnly = false,
  currencySymbol = "ر.ي",
  allowCurrencySelect = false,
  defaultCurrency = DEFAULT_CURRENCY,
  error,
}: Omit<ProductFormModalProps, "isOpen">) {
  const [name, setName] = useState(() => initialData?.name || "");
  const [priceStr, setPriceStr] = useState(() =>
    initialData ? String(initialData.price ?? "") : "100"
  );
  const [currency, setCurrency] = useState<ProductCurrencyCode>(
    () => initialData?.currency || defaultCurrency
  );
  const [stockStr, setStockStr] = useState(() =>
    initialData ? String(initialData.stock ?? "") : "10"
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
  const [images, setImages] = useState<string[]>(() =>
    normalizeProductImages(initialData?.images, initialData?.image_url)
  );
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
        setImages((prev) =>
          [...prev, ...newlyAddedUrls].slice(0, MAX_PRODUCT_IMAGES)
        );
        const lastInfo =
          compressedCount > 0
            ? `تم رفع ${newlyAddedUrls.length} ${
                newlyAddedUrls.length === 1 ? "صورة" : "صور"
              } وضغطها تلقائياً لتكون خفيفة وسريعة التحميل.`
            : `تم رفع ${newlyAddedUrls.length} ${
                newlyAddedUrls.length === 1 ? "صورة" : "صور"
              } بنجاح.`;
        setUploadHint(
          truncated
            ? `${lastInfo} (تمت إضافة ${remainingSlots} فقط لبلوغ الحد الأقصى ${MAX_PRODUCT_IMAGES} صور).`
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
    setImages((prev) => prev.filter((_, idx) => idx !== index));
    setUploadHint("");

    // إذا كانت الصورة مرفوعة في هذه الجلسة فقط ولم تُحفظ بعد، نحذفها فوراً من التخزين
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
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly || uploadingImages) return;
    setLocalError("");

    const parsedPrice = priceStr.trim() === "" ? NaN : Number(priceStr);
    const parsedStock = stockStr.trim() === "" ? NaN : parseInt(stockStr, 10);

    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      setLocalError("يرجى إدخال سعر صحيح للمنتج.");
      return;
    }

    if (!Number.isFinite(parsedStock) || parsedStock < 0) {
      setLocalError("يرجى إدخال كمية مخزون صحيحة.");
      return;
    }

    const cleanImages = normalizeProductImages(images);

    onSubmit({
      id: initialData?.id || "",
      product_code: initialData?.product_code,
      name,
      price: parsedPrice,
      currency: allowCurrencySelect ? currency : defaultCurrency,
      stock: parsedStock,
      category_id: categoryId || null,
      description,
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
      onClick={handleCancelClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-2xl shadow-xl max-w-xl w-full p-6 text-right max-h-[92vh] overflow-y-auto"
        dir="rtl"
      >
        <div className="flex justify-between items-center mb-4 border-b pb-3">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-xl font-black text-slate-900">
              {readOnly
                ? "عرض بيانات المنتج (للقراءة فقط)"
                : initialData
                ? "تعديل منتج"
                : "إضافة منتج جديد"}
            </h3>
            {initialData?.product_code && (
              <span
                dir="ltr"
                title="رقم المنتج التلقائي الثابت (غير قابل للتعديل)"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 px-2 py-0.5 font-mono text-xs font-black text-slate-700"
              >
                <Hash size={11} className="text-slate-400" />
                {initialData.product_code}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={handleCancelClose}
            disabled={uploadingImages || isLoading}
            className="text-slate-400 hover:text-slate-600 font-bold text-xl cursor-pointer disabled:opacity-40"
            aria-label="إغلاق"
          >
            ✕
          </button>
        </div>

        {readOnly && (
          <div className="mb-4 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-bold text-amber-800">
            <Lock size={16} className="shrink-0 text-amber-600" />
            <span>
              هذا المنتج مقيد لانتهاء الاشتراك السنوي. يمكنك معاينة البيانات فقط، وجدّد الاشتراك لرفع القيد وتفعيله مجدداً.
            </span>
          </div>
        )}

        {displayError && !readOnly && (
          <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-bold text-rose-700">
            {displayError}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {!initialData && !readOnly && (
            <div className="flex items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50 px-3 py-2 text-[11px] font-bold text-slate-500">
              <Hash size={13} className="shrink-0 text-emerald-600" />
              <span>
                سيُخصَّص للمنتج رقم مميز تلقائي ثابت (مثل{" "}
                <span dir="ltr" className="font-mono text-slate-700">
                  P-1001
                </span>
                ) فور الحفظ لاعتماده في السجلات وحركات المخزون.
              </span>
            </div>
          )}

          <div>
            <label className="block text-sm font-bold text-slate-700 mb-1">
              اسم المنتج
            </label>
            <input
              type="text"
              required
              disabled={readOnly}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full border border-slate-200 rounded-xl p-2.5 text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none disabled:bg-slate-50 disabled:text-slate-500"
              placeholder="أدخل اسم المنتج"
            />
          </div>

          {/* قسم المنتج (اختياري) مع إنشاء فوري بدون مغادرة النافذة */}
          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 text-sm font-bold text-slate-700">
                <FolderKanban size={14} className="text-slate-400" />
                القسم (اختياري)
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
                  title={
                    atCategoryLimit
                      ? `وصلت للحد الأقصى للأقسام (${maxCategories})`
                      : "إنشاء قسم جديد فوراً"
                  }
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
              className="w-full border border-slate-200 bg-white rounded-xl p-2.5 text-sm font-medium text-slate-800 focus:ring-2 focus:ring-emerald-500 focus:outline-none disabled:bg-slate-50 disabled:text-slate-500"
            >
              <option value="">بدون قسم (يظهر في الكل)</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                  {!cat.is_active ? " (مخفي في المتجر)" : ""}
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
                    placeholder="اكتب اسم القسم الجديد..."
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

          <div
            className={
              allowCurrencySelect
                ? "grid grid-cols-1 gap-4 sm:grid-cols-2"
                : "grid grid-cols-2 gap-4"
            }
          >
            <div>
              <label className="block text-sm font-bold text-slate-700 mb-1">
                {allowCurrencySelect ? "السعر والعملة" : `السعر (${currencySymbol})`}
              </label>
              <div className={allowCurrencySelect ? "flex gap-2" : ""}>
                <input
                  type="number"
                  required
                  min="0"
                  step="0.01"
                  disabled={readOnly}
                  value={priceStr}
                  onChange={(e) => setPriceStr(e.target.value)}
                  className="w-full border border-slate-200 rounded-xl p-2.5 text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none disabled:bg-slate-50 disabled:text-slate-500"
                  placeholder="100"
                />
                {allowCurrencySelect && (
                  <select
                    aria-label="عملة المنتج"
                    disabled={readOnly}
                    value={currency}
                    onChange={(e) =>
                      setCurrency(e.target.value as ProductCurrencyCode)
                    }
                    className="w-28 shrink-0 border border-slate-200 bg-white rounded-xl px-2 text-xs font-bold text-slate-800 focus:ring-2 focus:ring-emerald-500 focus:outline-none disabled:bg-slate-50 disabled:text-slate-500"
                  >
                    {PRODUCT_CURRENCIES.map((cur) => (
                      <option key={cur.code} value={cur.code}>
                        {cur.symbol} ({cur.code})
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>

            <div>
              <label className="block text-sm font-bold text-slate-700 mb-1">
                الكمية المتوفرة (المخزون)
              </label>
              <input
                type="number"
                required
                min="0"
                step="1"
                disabled={readOnly}
                value={stockStr}
                onChange={(e) => setStockStr(e.target.value)}
                className="w-full border border-slate-200 rounded-xl p-2.5 text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none disabled:bg-slate-50 disabled:text-slate-500"
                placeholder="10"
              />
            </div>
          </div>

          {/* قسم رفع صور المنتج (حتى 5 صور بحد أقصى 1 ميجابايت للصورة) */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="block text-sm font-bold text-slate-700">
                صور المنتج (اختياري)
              </label>
              <span className="text-[11px] font-bold text-slate-400">
                {images.length} / {MAX_PRODUCT_IMAGES} صور
              </span>
            </div>

            {canAddMore && (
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
                onClick={() => !uploadingImages && fileInputRef.current?.click()}
                className={`flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed p-4 text-center transition ${
                  isDragging
                    ? "border-emerald-500 bg-emerald-50/70"
                    : "border-slate-200 bg-slate-50/60 hover:border-emerald-400 hover:bg-emerald-50/30"
                } ${uploadingImages ? "pointer-events-none opacity-70" : ""}`}
              >
                {uploadingImages ? (
                  <>
                    <Loader2
                      size={22}
                      className="animate-spin text-emerald-600"
                    />
                    <span className="text-xs font-black text-emerald-700">
                      جارٍ ضغط ورفع الصور...
                    </span>
                  </>
                ) : (
                  <>
                    <span className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-50 text-emerald-600">
                      <ImagePlus size={20} />
                    </span>
                    <span className="text-xs font-black text-slate-700">
                      اضغط لاختيار صور من جهازك أو اسحبها هنا
                    </span>
                    <span className="text-[11px] text-slate-400">
                      حتى {MAX_PRODUCT_IMAGES} صور · الحد الأقصى{" "}
                      {formatFileSize(1024 * 1024)} لكل صورة (يتم ضغط الصور
                      الكبيرة تلقائياً)
                    </span>
                  </>
                )}

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  multiple
                  disabled={readOnly || uploadingImages}
                  className="hidden"
                  onChange={(e) => void handleFilesSelected(e.target.files)}
                />
              </div>
            )}

            {uploadHint && (
              <p className="mt-2 rounded-xl bg-emerald-50 px-3 py-1.5 text-[11px] font-bold text-emerald-700">
                {uploadHint}
              </p>
            )}

            {images.length > 0 ? (
              <div className="mt-3 grid grid-cols-3 gap-2.5 sm:grid-cols-5">
                {images.map((url, idx) => {
                  const isPrimary = idx === 0;
                  return (
                    <div
                      key={`${url}-${idx}`}
                      className={`group relative overflow-hidden rounded-xl border bg-slate-50 ${
                        isPrimary
                          ? "border-emerald-400 ring-2 ring-emerald-500/20"
                          : "border-slate-200"
                      }`}
                    >
                      <div className="aspect-square w-full overflow-hidden bg-slate-100">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={url}
                          alt={`صورة المنتج ${idx + 1}`}
                          className="h-full w-full object-cover"
                        />
                      </div>

                      {isPrimary && (
                        <span className="absolute top-1 right-1 rounded-md bg-emerald-600/95 px-1.5 py-0.5 text-[9px] font-black text-white shadow-xs">
                          الرئيسية
                        </span>
                      )}

                      {!readOnly && (
                        <div className="flex items-center justify-between gap-0.5 border-t border-slate-200/80 bg-white px-1 py-1">
                          <div className="flex items-center gap-0.5">
                            {!isPrimary ? (
                              <button
                                type="button"
                                onClick={() => handleSetPrimary(idx)}
                                className="rounded p-1 text-amber-500 hover:bg-amber-50 cursor-pointer"
                                title="تعيين كصورة رئيسية"
                                aria-label="تعيين كصورة رئيسية"
                              >
                                <Star size={12} />
                              </button>
                            ) : (
                              <span
                                className="rounded p-1 text-emerald-600"
                                title="الصورة الرئيسية"
                              >
                                <Star size={12} className="fill-emerald-600" />
                              </span>
                            )}

                            {images.length > 1 && (
                              <>
                                <button
                                  type="button"
                                  disabled={idx === 0}
                                  onClick={() => handleMoveImage(idx, -1)}
                                  className="rounded p-0.5 text-slate-500 hover:bg-slate-100 disabled:opacity-25 cursor-pointer"
                                  title="تقديم"
                                  aria-label="تقديم الصورة"
                                >
                                  <ChevronRight size={12} />
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === images.length - 1}
                                  onClick={() => handleMoveImage(idx, 1)}
                                  className="rounded p-0.5 text-slate-500 hover:bg-slate-100 disabled:opacity-25 cursor-pointer"
                                  title="تأخير"
                                  aria-label="تأخير الصورة"
                                >
                                  <ChevronLeft size={12} />
                                </button>
                              </>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => handleRemoveImage(idx)}
                            className="rounded p-1 text-rose-500 hover:bg-rose-50 cursor-pointer"
                            title="حذف الصورة"
                            aria-label="حذف الصورة"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              readOnly && (
                <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-400">
                  لا توجد صور مضافة لهذا المنتج.
                </p>
              )
            )}

            {images.length > 1 && !readOnly && (
              <p className="mt-1.5 text-[11px] text-slate-400">
                الصورة الأولى هي صورة الغلاف الرئيسية في المتجر، ويمكنك تغيير الترتيب أو الضغط على النجمة لتعيين الصورة الرئيسية.
              </p>
            )}
          </div>

          <div>
            <label className="block text-sm font-bold text-slate-700 mb-1">
              وصف المنتج
            </label>
            <textarea
              rows={3}
              disabled={readOnly}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full border border-slate-200 rounded-xl p-2.5 text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none disabled:bg-slate-50 disabled:text-slate-500"
              placeholder="تفاصيل المنتج..."
            />
          </div>

          <div className="flex justify-end gap-3 pt-4 border-t mt-6">
            <button
              type="button"
              onClick={handleCancelClose}
              disabled={uploadingImages || isLoading}
              className="px-4 py-2 text-sm font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer disabled:opacity-50"
            >
              {readOnly ? "إغلاق" : "إلغاء"}
            </button>
            {!readOnly && (
              <button
                type="submit"
                disabled={isLoading || uploadingImages}
                className="px-5 py-2 text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl disabled:opacity-50 cursor-pointer"
              >
                {uploadingImages
                  ? "جارٍ رفع الصور..."
                  : isLoading
                  ? "جارٍ الحفظ..."
                  : initialData
                  ? "حفظ التعديلات"
                  : "إضافة المنتج"}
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
