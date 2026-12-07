"use client";

import { useState } from "react";
import {
  CheckCircle2,
  MessageCircle,
  Minus,
  Package,
  Plus,
  ShoppingBag,
  Sparkles,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatPrice, type ProductCurrencyCode } from "@/lib/currency";

export type StorefrontProduct = {
  id: string;
  name: string;
  price: number;
  currency: ProductCurrencyCode;
  stock: number;
  description: string | null;
  image_url: string | null;
  created_at: string | null;
  isNew: boolean;
};

interface ProductQuickViewModalProps {
  product: StorefrontProduct | null;
  storeName: string;
  storeWhatsapp: string;
  inCartQty: number;
  onClose: () => void;
  onAddQuantity: (product: StorefrontProduct, qtyToAdd: number) => void;
}

function ProductQuickViewBody({
  product,
  storeName,
  storeWhatsapp,
  inCartQty,
  onClose,
  onAddQuantity,
}: {
  product: StorefrontProduct;
  storeName: string;
  storeWhatsapp: string;
  inCartQty: number;
  onClose: () => void;
  onAddQuantity: (product: StorefrontProduct, qtyToAdd: number) => void;
}) {
  const [qty, setQty] = useState(1);
  const isOutOfStock = product.stock <= 0;
  const isLowStock = product.stock > 0 && product.stock <= 5;
  const cleanWhatsapp = storeWhatsapp.replace(/\D/g, "");

  const inquiryText = `مرحباً ${storeName}، أريد الاستفسار عن المنتج: ${product.name} (${formatPrice(
    product.price,
    product.currency
  )})`;
  const whatsappInquiryUrl = cleanWhatsapp
    ? `https://wa.me/${cleanWhatsapp}?text=${encodeURIComponent(inquiryText)}`
    : null;

  function handleAdd() {
    if (isOutOfStock) return;
    onAddQuantity(product, qty);
    onClose();
  }

  return (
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
          className="absolute top-4 left-4 z-10 grid h-9 w-9 place-items-center rounded-full bg-white/90 text-slate-600 shadow-md backdrop-blur hover:bg-white hover:text-slate-900 transition cursor-pointer"
          aria-label="إغلاق المعاينة"
        >
          <X size={18} />
        </button>

        {/* صورة المنتج */}
        <div className="relative h-64 w-full bg-gradient-to-br from-slate-100 to-emerald-50/50 md:h-full md:min-h-[380px]">
          {product.image_url ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={product.image_url}
              alt={product.name}
              className={`h-full w-full object-cover ${
                isOutOfStock ? "opacity-55 grayscale-[40%]" : ""
              }`}
            />
          ) : (
            <div className="grid h-full w-full place-items-center text-emerald-300">
              <Package size={64} />
            </div>
          )}

          {/* الشارات فوق الصورة */}
          <div className="absolute top-4 right-4 flex flex-wrap gap-1.5">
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

          {isOutOfStock && (
            <div className="absolute inset-0 flex items-center justify-center bg-slate-900/20">
              <span className="-rotate-12 rounded-xl border-2 border-rose-600 bg-rose-600/95 px-5 py-1.5 text-sm font-black text-white shadow-lg">
                منتهي الكمية
              </span>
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

            <p className="mt-3 text-2xl font-black text-emerald-600">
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
                  أضف للسلة · {formatPrice(product.price * qty, product.currency)}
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
  );
}

export function ProductQuickViewModal({
  product,
  ...rest
}: ProductQuickViewModalProps) {
  if (!product) return null;
  return <ProductQuickViewBody key={product.id} product={product} {...rest} />;
}
