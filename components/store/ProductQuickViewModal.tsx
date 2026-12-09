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
  Plus,
  ShoppingBag,
  Sparkles,
  X,
  ZoomIn,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatPrice, type ProductCurrencyCode } from "@/lib/currency";
import { getStoreTheme } from "@/lib/store-theme";
import { normalizeProductImages } from "@/lib/upload";

export type StorefrontProduct = {
  id: string;
  product_code: string;
  name: string;
  price: number;
  currency: ProductCurrencyCode;
  stock: number;
  description: string | null;
  image_url: string | null;
  images: string[];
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
  onAddQuantity: (product: StorefrontProduct, qtyToAdd: number) => void;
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
  onAddQuantity: (product: StorefrontProduct, qtyToAdd: number) => void;
  onSelectCategory?: (categoryId: string) => void;
}) {
  const theme = getStoreTheme(themeColor);
  const [copiedCode, setCopiedCode] = useState(false);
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

  const isOutOfStock = product.stock <= 0;
  const isLowStock = product.stock > 0 && product.stock <= 5;
  const cleanWhatsapp = storeWhatsapp.replace(/\D/g, "");

  const codeSnippet = product.product_code ? ` (رقم: ${product.product_code})` : "";
  const inquiryText = `مرحباً ${storeName}، أريد الاستفسار عن المنتج: ${product.name}${codeSnippet} — السعر: ${formatPrice(
    product.price,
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

  function handleAdd() {
    if (isOutOfStock) return;
    onAddQuantity(product, qty);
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
          className="relative flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl md:grid md:grid-cols-2"
        >
          <button
            type="button"
            onClick={onClose}
            className="absolute top-4 left-4 z-20 grid h-9 w-9 place-items-center rounded-full bg-white/90 text-slate-600 shadow-md backdrop-blur hover:bg-white hover:text-slate-900 transition cursor-pointer"
            aria-label="إغلاق المعاينة"
          >
            <X size={18} />
          </button>

          {/* معرض صور المنتج التفاعلي */}
          <div className="flex flex-col bg-slate-50/70">
            <div
              onTouchStart={handleTouchStart}
              onTouchEnd={handleTouchEnd}
              className="relative h-72 w-full select-none overflow-hidden bg-gradient-to-br from-slate-100 to-emerald-50/50 md:flex-1 md:min-h-[360px]"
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

          {/* تفاصيل المنتج والإضافة للسلة */}
          <div className="flex flex-col justify-between overflow-y-auto p-6">
            <div>
              <div className="flex flex-wrap items-center gap-2">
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

              <h2 className="mt-4 text-2xl font-black leading-snug text-slate-900">
                {product.name}
              </h2>

              {/* رقم المنتج والقسم */}
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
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

              <p className={`mt-3 text-2xl font-black ${theme.priceText}`}>
                {formatPrice(product.price, product.currency)}
              </p>

              <div className="mt-4 border-t border-slate-100 pt-4">
                <p className="text-xs font-bold text-slate-400">تفاصيل المنتج</p>
                <p className="mt-2 whitespace-pre-line text-sm leading-7 text-slate-600">
                  {product.description ||
                    "منتج مختار بعناية ومتاح للطلب السريع مباشرة عبر السلة والواتساب."}
                </p>
              </div>
            </div>

            <div className="mt-6 space-y-3 border-t border-slate-100 pt-5">
              {!isOutOfStock && (
                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-1">
                    <button
                      type="button"
                      onClick={() => setQty((q) => Math.max(1, q - 1))}
                      className="grid h-9 w-9 place-items-center rounded-lg bg-white text-slate-700 shadow-xs hover:bg-slate-100 cursor-pointer"
                      aria-label="إنقاص الكمية"
                    >
                      <Minus size={15} />
                    </button>
                    <span className="min-w-7 text-center text-sm font-black text-slate-900">
                      {qty}
                    </span>
                    <button
                      type="button"
                      onClick={() => setQty((q) => q + 1)}
                      className="grid h-9 w-9 place-items-center rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
                      aria-label="زيادة الكمية"
                    >
                      <Plus size={15} />
                    </button>
                  </div>

                  <Button
                    type="button"
                    size="lg"
                    onClick={handleAdd}
                    className="flex-1"
                  >
                    <ShoppingBag size={17} />
                    أضف للسلة ·{" "}
                    {formatPrice(product.price * qty, product.currency)}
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
