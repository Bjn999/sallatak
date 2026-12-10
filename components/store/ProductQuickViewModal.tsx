"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Flame,
  FolderKanban,
  Hash,
  MessageCircle,
  Minus,
  Package,
  Percent,
  Plus,
  ShoppingBag,
  Sparkles,
  X,
  ZoomIn,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatPrice, type ProductCurrencyCode } from "@/lib/currency";
import {
  computeOptionUnitPrice,
  formatSelectedOptionsLabel,
  getDefaultSelectedOptions,
  hasAvailableOptionCombination,
  type ProductOptionGroup,
  type SelectedOptionsMap,
} from "@/lib/product-options";
import { getStoreTheme } from "@/lib/store-theme";
import { computeProductDiscount } from "@/lib/store-utils";
import { normalizeProductImages } from "@/lib/upload";

export type StorefrontProduct = {
  id: string;
  product_code: string;
  name: string;
  price: number;
  compare_at_price: number | null;
  currency: ProductCurrencyCode;
  stock: number;
  description: string | null;
  image_url: string | null;
  images: string[];
  options: ProductOptionGroup[];
  category_id: string | null;
  category_name: string | null;
  category_sort_order: number | null;
  sold_count: number;
  created_at: string | null;
  isNew: boolean;
};

interface ProductQuickViewModalProps {
  product: StorefrontProduct | null;
  storeName: string;
  storeWhatsapp: string;
  themeColor?: string | null;
  isBestSeller?: boolean;
  inCartQty: number;
  initialImageIndex?: number;
  onClose: () => void;
  onAddQuantity: (
    product: StorefrontProduct,
    qtyToAdd: number,
    selectedOptions?: SelectedOptionsMap
  ) => void;
  onSelectCategory?: (categoryId: string) => void;
}

function ProductQuickViewBody({
  product,
  storeName,
  storeWhatsapp,
  themeColor,
  isBestSeller = false,
  inCartQty,
  initialImageIndex = 0,
  onClose,
  onAddQuantity,
  onSelectCategory,
}: {
  product: StorefrontProduct;
  storeName: string;
  storeWhatsapp: string;
  themeColor?: string | null;
  isBestSeller?: boolean;
  inCartQty: number;
  initialImageIndex?: number;
  onClose: () => void;
  onAddQuantity: (
    product: StorefrontProduct,
    qtyToAdd: number,
    selectedOptions?: SelectedOptionsMap
  ) => void;
  onSelectCategory?: (categoryId: string) => void;
}) {
  const theme = getStoreTheme(themeColor);
  const [copiedCode, setCopiedCode] = useState(false);
  const [selectedOptions, setSelectedOptions] = useState<SelectedOptionsMap>(
    () => getDefaultSelectedOptions(product.options || [])
  );
  const [optionError, setOptionError] = useState("");
  const gallery = useMemo(
    () => normalizeProductImages(product.images, product.image_url),
    [product.images, product.image_url]
  );

  const [activeIdx, setActiveIdx] = useState(() =>
    gallery.length > 0
      ? Math.min(Math.max(0, initialImageIndex), gallery.length - 1)
      : 0
  );
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [qty, setQty] = useState(1);

  const touchStartXRef = useRef<number | null>(null);

  const hasMultiple = gallery.length > 1;
  const currentImage = gallery[activeIdx] || null;

  const goNext = useCallback(() => {
    if (gallery.length <= 1) return;
    setActiveIdx((prev) => (prev + 1) % gallery.length);
  }, [gallery.length]);

  const goPrev = useCallback(() => {
    if (gallery.length <= 1) return;
    setActiveIdx((prev) => (prev - 1 + gallery.length) % gallery.length);
  }, [gallery.length]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (lightboxOpen) {
          setLightboxOpen(false);
        } else {
          onClose();
        }
      } else if (e.key === "ArrowLeft") {
        // في الواجهة العربية (RTL)، السهم الأيسر ينتقل للصورة التالية
        goNext();
      } else if (e.key === "ArrowRight") {
        goPrev();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [lightboxOpen, onClose, goNext, goPrev]);

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartXRef.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartXRef.current === null || gallery.length <= 1) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartXRef.current;
    const deltaX = endX - touchStartXRef.current;
    touchStartXRef.current = null;

    if (Math.abs(deltaX) < 35) return;
    // سحب من اليسار لليمين في RTL يذهب للصورة التالية، والعكس للسابقة
    if (deltaX > 0) {
      goNext();
    } else {
      goPrev();
    }
  };

  const productOptions = product.options || [];
  const hasOptions = productOptions.length > 0;
  const optionsAvailable = hasAvailableOptionCombination(productOptions);
  const isOutOfStock = product.stock <= 0 || !optionsAvailable;
  const isLowStock = !isOutOfStock && product.stock > 0 && product.stock <= 5;
  const cleanWhatsapp = storeWhatsapp.replace(/\D/g, "");

  const effectiveUnitPrice = computeOptionUnitPrice(
    product.price,
    productOptions,
    selectedOptions
  );
  const optionDelta = Math.max(0, effectiveUnitPrice - product.price);
  const effectiveCompareAtPrice =
    product.compare_at_price !== null &&
    product.compare_at_price > product.price
      ? Math.round((product.compare_at_price + optionDelta) * 100) / 100
      : null;
  const discountMeta = computeProductDiscount(
    effectiveUnitPrice,
    effectiveCompareAtPrice
  );
  const chosenOptionsLabel = formatSelectedOptionsLabel(
    selectedOptions,
    productOptions
  );

  const codeSnippet = product.product_code ? ` (رقم: ${product.product_code})` : "";
  const optSnippet = chosenOptionsLabel ? ` — الخيارات: ${chosenOptionsLabel}` : "";
  const inquiryText = `مرحباً ${storeName}، أريد الاستفسار عن المنتج: ${product.name}${codeSnippet}${optSnippet} — السعر: ${formatPrice(
    effectiveUnitPrice,
    product.currency
  )}`;
  const whatsappInquiryUrl = cleanWhatsapp
    ? `https://wa.me/${cleanWhatsapp}?text=${encodeURIComponent(inquiryText)}`
    : null;

  const handleCopyCode = async () => {
    if (!product.product_code) return;
    try {
      await navigator.clipboard.writeText(product.product_code);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // تجاهل
    }
  };

  const handleSelectOption = (groupName: string, valueLabel: string) => {
    setOptionError("");
    setSelectedOptions((prev) => ({ ...prev, [groupName]: valueLabel }));
  };

  function handleAdd() {
    if (isOutOfStock) return;
    if (hasOptions) {
      const missingGroup = productOptions.find(
        (g) => !selectedOptions[g.name]?.trim()
      );
      if (missingGroup) {
        setOptionError(`يرجى اختيار "${missingGroup.name}" قبل الإضافة للسلة.`);
        return;
      }
    }
    onAddQuantity(product, qty, hasOptions ? selectedOptions : undefined);
    onClose();
  }

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-xs md:p-6"
        dir="rtl"
        onClick={onClose}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="relative flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl md:grid md:h-[min(86vh,620px)] md:grid-cols-[1fr_1.15fr]"
        >
          <button
            type="button"
            onClick={onClose}
            className="absolute top-3.5 left-3.5 z-20 grid h-9 w-9 place-items-center rounded-full bg-white/90 text-slate-600 shadow-md backdrop-blur hover:bg-white hover:text-slate-900 transition cursor-pointer"
            aria-label="إغلاق المعاينة"
          >
            <X size={18} />
          </button>

          {/* معرض صور المنتج التفاعلي */}
          <div className="flex shrink-0 flex-col bg-slate-50/70 md:min-h-0 md:overflow-hidden">
            <div
              onTouchStart={handleTouchStart}
              onTouchEnd={handleTouchEnd}
              className="relative h-44 w-full select-none overflow-hidden bg-gradient-to-br from-slate-100 to-emerald-50/50 sm:h-56 md:h-auto md:flex-1 md:min-h-0"
            >
              {currentImage ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={currentImage}
                  alt={`${product.name} - صورة ${activeIdx + 1}`}
                  onClick={() => setLightboxOpen(true)}
                  className={`h-full w-full cursor-zoom-in object-cover transition-opacity duration-200 ${
                    isOutOfStock ? "opacity-55 grayscale-[40%]" : ""
                  }`}
                />
              ) : (
                <div className="grid h-full w-full place-items-center text-emerald-300">
                  <Package size={64} />
                </div>
              )}

              {/* الشارات فوق الصورة */}
              <div className="pointer-events-none absolute top-4 right-4 z-10 flex flex-wrap gap-1.5">
                {discountMeta.hasDiscount && !isOutOfStock && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-3 py-1 text-[11px] font-black text-white shadow-sm">
                    <Percent size={11} /> خصم {discountMeta.discountPercent}%
                  </span>
                )}
                {isBestSeller && !isOutOfStock && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-orange-500 px-3 py-1 text-[11px] font-black text-white shadow-sm">
                    <Flame size={12} /> الأكثر مبيعاً
                  </span>
                )}
                {product.isNew && !isOutOfStock && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-3 py-1 text-[11px] font-black text-white shadow-sm">
                    <Sparkles size={12} /> جديد
                  </span>
                )}
                {isLowStock && (
                  <span className="rounded-full bg-amber-500 px-3 py-1 text-[11px] font-black text-white shadow-sm">
                    باقي {product.stock} فقط
                  </span>
                )}
              </div>

              {/* أسهم التنقل بين الصور */}
              {hasMultiple && (
                <>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      goPrev();
                    }}
                    className="absolute top-1/2 right-3 z-10 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-slate-800 shadow-md backdrop-blur hover:bg-white hover:scale-105 transition cursor-pointer"
                    aria-label="الصورة السابقة"
                  >
                    <ChevronRight size={19} />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      goNext();
                    }}
                    className="absolute top-1/2 left-3 z-10 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-slate-800 shadow-md backdrop-blur hover:bg-white hover:scale-105 transition cursor-pointer"
                    aria-label="الصورة التالية"
                  >
                    <ChevronLeft size={19} />
                  </button>
                </>
              )}

              {/* شريط المؤشر والتكبير أسفل الصورة */}
              {currentImage && (
                <div className="absolute bottom-3 left-3 right-3 z-10 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setLightboxOpen(true)}
                    className="inline-flex items-center gap-1 rounded-full bg-slate-900/65 px-2.5 py-1 text-[11px] font-bold text-white backdrop-blur-xs hover:bg-slate-900/85 transition cursor-pointer"
                    aria-label="تكبير الصورة"
                  >
                    <ZoomIn size={13} />
                    <span>تكبير</span>
                  </button>

                  {hasMultiple && (
                    <span
                      dir="ltr"
                      className="rounded-full bg-slate-900/65 px-2.5 py-1 text-[11px] font-black text-white backdrop-blur-xs"
                    >
                      {activeIdx + 1} / {gallery.length}
                    </span>
                  )}
                </div>
              )}

              {isOutOfStock && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-slate-900/20">
                  <span className="-rotate-12 rounded-xl border-2 border-rose-600 bg-rose-600/95 px-5 py-1.5 text-sm font-black text-white shadow-lg">
                    منتهي الكمية
                  </span>
                </div>
              )}
            </div>

            {/* شريط المصغّرات للتنقل المريح بين الصور */}
            {hasMultiple && (
              <div className="flex items-center gap-2 overflow-x-auto border-t border-slate-200/80 bg-white px-3.5 py-2.5">
                {gallery.map((imgUrl, idx) => {
                  const isActive = idx === activeIdx;
                  return (
                    <button
                      key={`${imgUrl}-${idx}`}
                      type="button"
                      onClick={() => setActiveIdx(idx)}
                      className={`relative h-14 w-14 shrink-0 overflow-hidden rounded-xl border-2 transition cursor-pointer ${
                        isActive
                          ? "border-emerald-600 ring-2 ring-emerald-500/20"
                          : "border-slate-200 opacity-70 hover:opacity-100 hover:border-slate-300"
                      }`}
                      aria-label={`عرض الصورة ${idx + 1}`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={imgUrl}
                        alt={`${product.name} مصغرة ${idx + 1}`}
                        className="h-full w-full object-cover"
                      />
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* تفاصيل المنتج والإضافة للسلة (تخطيط ثابت للرأس والأزرار مع منطقة وصف مريحة قابلة للتمرير) */}
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            {/* الجزء العلوي الثابت: الحالة + الاسم + الرقم والقسم + السعر */}
            <div className="shrink-0 px-5 pt-4 pb-3.5 sm:px-6 sm:pt-6 sm:pb-4">
              <div className="flex flex-wrap items-center gap-2 pl-9 md:pl-10">
                {isOutOfStock ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-1 text-xs font-black text-rose-600">
                    غير متوفر حالياً
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-black text-emerald-700">
                    <CheckCircle2 size={13} />
                    {isLowStock
                      ? `متوفر (الكمية محدودة: ${product.stock})`
                      : "متوفر للطلب الفوري"}
                  </span>
                )}
                {inCartQty > 0 && (
                  <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-600">
                    في السلة: {inCartQty}
                  </span>
                )}
              </div>

              <h2 className="mt-3 break-words text-xl font-black leading-snug text-slate-900 sm:text-2xl">
                {product.name}
              </h2>

              {/* رقم المنتج والقسم */}
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {product.product_code && (
                  <button
                    type="button"
                    onClick={() => void handleCopyCode()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-100 transition cursor-pointer"
                    title="اضغط لنسخ رقم المنتج"
                  >
                    <Hash size={12} className="text-slate-400" />
                    <span className="text-slate-500">رقم المنتج:</span>
                    <span dir="ltr" className="font-mono font-black text-slate-900">
                      {product.product_code}
                    </span>
                    {copiedCode ? (
                      <Check size={12} className="text-emerald-600" />
                    ) : (
                      <Copy size={11} className="text-slate-400" />
                    )}
                  </button>
                )}

                {product.category_id && product.category_name && (
                  <button
                    type="button"
                    onClick={() => {
                      if (onSelectCategory && product.category_id) {
                        onSelectCategory(product.category_id);
                        onClose();
                      }
                    }}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-bold transition ${
                      onSelectCategory ? "cursor-pointer" : "cursor-default"
                    } ${theme.primaryBtnSoft}`}
                  >
                    <FolderKanban size={12} />
                    <span>{product.category_name}</span>
                  </button>
                )}
              </div>

              <div className="mt-3 flex flex-wrap items-baseline gap-2.5">
                <p className={`text-xl font-black sm:text-2xl ${theme.priceText}`}>
                  {formatPrice(effectiveUnitPrice, product.currency)}
                </p>
                {discountMeta.hasDiscount &&
                  effectiveCompareAtPrice !== null && (
                    <>
                      <span className="text-sm font-bold text-slate-400 line-through">
                        {formatPrice(effectiveCompareAtPrice, product.currency)}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 border border-rose-200 px-2.5 py-0.5 text-[11px] font-black text-rose-700">
                        وفّرت{" "}
                        {formatPrice(
                          discountMeta.savingsAmount,
                          product.currency
                        )}{" "}
                        ({discountMeta.discountPercent}%)
                      </span>
                    </>
                  )}
              </div>
            </div>

            {/* منطقة الخيارات والوصف القابلة للتمرير */}
            {hasOptions || product.description?.trim() ? (
              <div className="thin-scrollbar min-h-[96px] max-h-[240px] flex-1 space-y-4 overflow-y-auto border-y border-slate-100 bg-slate-50/45 px-5 py-3.5 sm:min-h-[120px] sm:px-6 md:max-h-none">
                {hasOptions && (
                  <div className="space-y-3">
                    {productOptions.map((group) => {
                      const chosen = selectedOptions[group.name] || "";
                      return (
                        <div key={group.name}>
                          <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
                            <span className="font-black text-slate-800">
                              {group.name}{" "}
                              <span className="text-rose-500">*</span>
                            </span>
                            {chosen ? (
                              <span className={`font-bold ${theme.categoryText}`}>
                                {chosen}
                              </span>
                            ) : (
                              <span className="text-[11px] font-medium text-slate-400">
                                اختر {group.name}
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {group.values.map((val) => {
                              const isSelected = chosen === val.label;
                              return (
                                <button
                                  key={val.label}
                                  type="button"
                                  disabled={!val.available}
                                  onClick={() =>
                                    handleSelectOption(group.name, val.label)
                                  }
                                  className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                                    !val.available
                                      ? "cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400 line-through opacity-70"
                                      : isSelected
                                      ? `${theme.activeChip} shadow-xs cursor-pointer`
                                      : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 cursor-pointer"
                                  }`}
                                >
                                  <span>{val.label}</span>
                                  {val.available && val.price_delta > 0 && (
                                    <span
                                      className={`text-[10px] font-black ${
                                        isSelected
                                          ? "text-white/90"
                                          : theme.priceText
                                      }`}
                                    >
                                      +
                                      {formatPrice(
                                        val.price_delta,
                                        product.currency
                                      )}
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}

                    {optionError && (
                      <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] font-bold text-rose-700">
                        {optionError}
                      </p>
                    )}
                  </div>
                )}

                {product.description?.trim() && (
                  <div
                    className={
                      hasOptions ? "border-t border-slate-200/70 pt-3" : ""
                    }
                  >
                    <p className="text-[11px] font-black text-slate-400">
                      تفاصيل المنتج
                    </p>
                    <p className="mt-1.5 whitespace-pre-line break-words text-sm leading-7 text-slate-600">
                      {product.description.trim()}
                    </p>
                  </div>
                )}
              </div>
            ) : (
              <div className="border-t border-slate-100 md:flex-1" />
            )}

            {/* الشريط السفلي الثابت دوماً: العداد + زر الإضافة للسلة + واتساب */}
            <div className="shrink-0 space-y-2.5 bg-white px-5 py-4 sm:px-6">
              {!isOutOfStock && (
                <div className="flex items-center gap-2 sm:gap-3">
                  <div className="flex shrink-0 items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1 sm:gap-1.5">
                    <button
                      type="button"
                      onClick={() => setQty((q) => Math.max(1, q - 1))}
                      className="grid h-9 w-8 place-items-center rounded-lg bg-white text-slate-700 shadow-xs hover:bg-slate-100 cursor-pointer sm:w-9"
                      aria-label="إنقاص الكمية"
                    >
                      <Minus size={15} />
                    </button>
                    <span className="min-w-6 text-center text-sm font-black text-slate-900 sm:min-w-7">
                      {qty}
                    </span>
                    <button
                      type="button"
                      onClick={() => setQty((q) => Math.min(9999, q + 1))}
                      className={`grid h-9 w-8 place-items-center rounded-lg transition cursor-pointer sm:w-9 ${theme.primaryBtn}`}
                      aria-label="زيادة الكمية"
                    >
                      <Plus size={15} />
                    </button>
                  </div>

                  <Button
                    type="button"
                    size="lg"
                    onClick={handleAdd}
                    className={`h-12 min-w-0 flex-1 overflow-hidden px-3 sm:px-4 ${theme.primaryBtn}`}
                  >
                    <ShoppingBag size={16} className="shrink-0" />
                    <span className="flex min-w-0 flex-col items-start leading-tight sm:flex-row sm:items-center sm:gap-1.5">
                      <span className="shrink-0 text-xs font-black sm:text-sm">
                        أضف للسلة
                      </span>
                      <span className="max-w-full truncate text-[11px] font-bold opacity-95 sm:text-sm sm:font-black sm:opacity-100">
                        <span className="hidden sm:inline">· </span>
                        {formatPrice(effectiveUnitPrice * qty, product.currency)}
                      </span>
                    </span>
                  </Button>
                </div>
              )}

              {whatsappInquiryUrl && (
                <a
                  href={whatsappInquiryUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 py-2.5 text-xs font-black text-emerald-800 hover:bg-emerald-100 transition"
                >
                  <MessageCircle size={16} />
                  استفسر عن هذا المنتج عبر واتساب
                </a>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* عرض مكبّر كامل الشاشة للتقليب المريح بين الصور */}
      {lightboxOpen && currentImage && (
        <div
          className="fixed inset-0 z-[60] flex flex-col items-center justify-center bg-slate-950/95 p-4 backdrop-blur-sm"
          dir="rtl"
          onClick={() => setLightboxOpen(false)}
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
        >
          <div className="absolute top-4 left-4 right-4 flex items-center justify-between">
            <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-bold text-white/90">
              {product.name}
              {hasMultiple ? ` (${activeIdx + 1} / ${gallery.length})` : ""}
            </span>
            <button
              type="button"
              onClick={() => setLightboxOpen(false)}
              className="grid h-10 w-10 place-items-center rounded-full bg-white/15 text-white hover:bg-white/25 transition cursor-pointer"
              aria-label="إغلاق العرض المكبّر"
            >
              <X size={20} />
            </button>
          </div>

          <div
            className="relative flex max-h-[78vh] w-full max-w-4xl items-center justify-center"
            onClick={(e) => e.stopPropagation()}
          >
            {hasMultiple && (
              <button
                type="button"
                onClick={goPrev}
                className="absolute right-2 z-10 grid h-11 w-11 place-items-center rounded-full bg-white/15 text-white backdrop-blur hover:bg-white/30 transition cursor-pointer"
                aria-label="الصورة السابقة"
              >
                <ChevronRight size={24} />
              </button>
            )}

            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={currentImage}
              alt={`${product.name} - عرض مكبر ${activeIdx + 1}`}
              className="max-h-[78vh] max-w-full rounded-2xl object-contain shadow-2xl"
            />

            {hasMultiple && (
              <button
                type="button"
                onClick={goNext}
                className="absolute left-2 z-10 grid h-11 w-11 place-items-center rounded-full bg-white/15 text-white backdrop-blur hover:bg-white/30 transition cursor-pointer"
                aria-label="الصورة التالية"
              >
                <ChevronLeft size={24} />
              </button>
            )}
          </div>

          {hasMultiple && (
            <div
              className="mt-4 flex max-w-full items-center gap-2 overflow-x-auto px-2 py-1"
              onClick={(e) => e.stopPropagation()}
            >
              {gallery.map((imgUrl, idx) => (
                <button
                  key={`lb-${imgUrl}-${idx}`}
                  type="button"
                  onClick={() => setActiveIdx(idx)}
                  className={`h-14 w-14 shrink-0 overflow-hidden rounded-xl border-2 transition cursor-pointer ${
                    idx === activeIdx
                      ? "border-emerald-400 scale-105"
                      : "border-white/20 opacity-55 hover:opacity-100"
                  }`}
                  aria-label={`الصورة ${idx + 1}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={imgUrl}
                    alt={`${product.name} ${idx + 1}`}
                    className="h-full w-full object-cover"
                  />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
}

export function ProductQuickViewModal({
  product,
  ...rest
}: ProductQuickViewModalProps) {
  if (!product) return null;
  return (
    <ProductQuickViewBody
      key={`${product.id}-${rest.initialImageIndex ?? 0}`}
      product={product}
      {...rest}
    />
  );
}
