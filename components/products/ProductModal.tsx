"use client";

import React, { useState } from "react";
import { Lock } from "lucide-react";
import {
  DEFAULT_CURRENCY,
  PRODUCT_CURRENCIES,
  type ProductCurrencyCode,
} from "@/lib/currency";

export interface ProductFormData {
  id: string;
  name: string;
  price: number;
  currency: ProductCurrencyCode;
  stock: number;
  description: string;
  image_url: string;
  created_at?: string;
}

interface ProductFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (data: ProductFormData) => void;
  initialData?: ProductFormData | null;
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
  const [description, setDescription] = useState(
    () => initialData?.description || ""
  );
  const [imageUrl, setImageUrl] = useState(() => initialData?.image_url || "");
  const [localError, setLocalError] = useState("");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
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

    onSubmit({
      id: initialData?.id || "",
      name,
      price: parsedPrice,
      currency: allowCurrencySelect ? currency : defaultCurrency,
      stock: parsedStock,
      description,
      image_url: imageUrl,
    });
  };

  const displayError = localError || error;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-2xl shadow-xl max-w-lg w-full p-6 text-right max-h-[90vh] overflow-y-auto"
        dir="rtl"
      >
        <div className="flex justify-between items-center mb-4 border-b pb-3">
          <h3 className="text-xl font-black text-slate-900">
            {readOnly
              ? "عرض بيانات المنتج (للقراءة فقط)"
              : initialData
              ? "تعديل منتج"
              : "إضافة منتج جديد"}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 font-bold text-xl cursor-pointer"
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

          <div>
            <label className="block text-sm font-bold text-slate-700 mb-1">
              رابط الصورة (اختياري)
            </label>
            <input
              type="url"
              dir="ltr"
              disabled={readOnly}
              value={imageUrl}
              onChange={(e) => setImageUrl(e.target.value)}
              className="w-full border border-slate-200 rounded-xl p-2.5 text-sm text-left focus:ring-2 focus:ring-emerald-500 focus:outline-none disabled:bg-slate-50 disabled:text-slate-500"
              placeholder="https://example.com/image.jpg"
            />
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
              onClick={onClose}
              className="px-4 py-2 text-sm font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer"
            >
              {readOnly ? "إغلاق" : "إلغاء"}
            </button>
            {!readOnly && (
              <button
                type="submit"
                disabled={isLoading}
                className="px-5 py-2 text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl disabled:opacity-50 cursor-pointer"
              >
                {isLoading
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
