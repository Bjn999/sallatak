"use client";

import React, { useState } from "react";
import {
  ArrowLeft,
  Eye,
  Hash,
  Loader2,
  Minus,
  Package,
  PackageMinus,
  PackagePlus,
  Plus,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import ConfirmationModal from "@/components/ui/confirmation";
import { PRODUCT_STOCK_MAX } from "@/components/products/ProductModal";

export interface StockAdjustTarget {
  id: string;
  product_code: string;
  name: string;
  stock: number;
  is_active: boolean;
  image_url?: string;
}

export interface StockAdjustPayload {
  productId: string;
  delta: number;
  note: string;
  activateIfHidden: boolean;
}

interface StockAdjustModalProps {
  product: StockAdjustTarget | null;
  isLoading?: boolean;
  error?: string;
  onClose: () => void;
  onConfirm: (payload: StockAdjustPayload) => Promise<void> | void;
}

function sanitizePositiveInt(raw: string): string {
  const ascii = raw
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[^0-9]/g, "")
    .slice(0, 6);
  if (!ascii) return "";
  return ascii.replace(/^0+(?=\d)/, "");
}

function StockAdjustModalBody({
  product,
  isLoading = false,
  error,
  onClose,
  onConfirm,
}: Omit<StockAdjustModalProps, "product"> & { product: StockAdjustTarget }) {
  const [mode, setMode] = useState<"add" | "deduct">("add");
  const [qtyStr, setQtyStr] = useState<string>("");
  const [note, setNote] = useState<string>("");
  const [activateIfHidden, setActivateIfHidden] = useState<boolean>(
    !product.is_active
  );
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [localError, setLocalError] = useState<string>("");

  const parsedQty = qtyStr ? Number.parseInt(qtyStr, 10) : 0;
  const hasValidQty = Number.isInteger(parsedQty) && parsedQty > 0;
  const delta = mode === "add" ? parsedQty : -parsedQty;
  const nextStock = hasValidQty ? product.stock + delta : product.stock;
  const canDeduct = product.stock > 0;

  const isExceedingDeduct = mode === "deduct" && parsedQty > product.stock;
  const isExceedingMax = mode === "add" && product.stock + parsedQty > PRODUCT_STOCK_MAX;

  const maxAllowedQty =
    mode === "add" ? PRODUCT_STOCK_MAX - product.stock : product.stock;

  const handleQuickAdd = (amount: number) => {
    setLocalError("");
    if (maxAllowedQty <= 0) return;
    const next = Math.min(maxAllowedQty, parsedQty + amount);
    setQtyStr(String(Math.max(1, next)));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError("");

    if (!hasValidQty) {
      setLocalError("يرجى إدخال كمية صحيحة أكبر من صفر.");
      return;
    }

    if (isExceedingDeduct) {
      setLocalError(
        `لا يمكن خصم أكثر من الرصيد الحالي (${product.stock} قطعة).`
      );
      return;
    }

    if (isExceedingMax) {
      setLocalError(
        `الرصيد الإجمالي للمنتج لا يمكن أن يتجاوز ${PRODUCT_STOCK_MAX.toLocaleString("en-US")} قطعة.`
      );
      return;
    }

    setConfirmOpen(true);
  };

  const handleConfirmExecute = async () => {
    setConfirmOpen(false);
    await onConfirm({
      productId: product.id,
      delta,
      note: note.trim(),
      activateIfHidden: mode === "add" && !product.is_active && activateIfHidden,
    });
  };

  const displayError = localError || error;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/55 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={() => !isLoading && onClose()}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        dir="rtl"
        className="flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:max-w-md sm:rounded-3xl"
      >
        {/* ترويسة النافذة */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-3 min-w-0">
            {product.image_url ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={product.image_url}
                alt={product.name}
                className="h-11 w-11 shrink-0 rounded-xl object-cover ring-1 ring-slate-200"
              />
            ) : (
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-600">
                <Package size={20} />
              </span>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span
                  dir="ltr"
                  className="inline-flex items-center gap-0.5 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-black text-slate-600"
                >
                  <Hash size={9} />
                  {product.product_code}
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    product.is_active
                      ? "bg-emerald-50 text-emerald-700"
                      : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {product.is_active ? "معروض بالمتجر" : "مخفي عن المتجر"}
                </span>
              </div>
              <h3 className="mt-0.5 truncate text-sm font-black text-slate-900">
                {product.name}
              </h3>
            </div>
          </div>

          <button
            type="button"
            disabled={isLoading}
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
            aria-label="إغلاق"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 overflow-y-auto p-5">
          {/* تبديل نوع الحركة: توريد (+) أو خصم/تسوية (-) */}
          <div className="grid grid-cols-2 gap-2 rounded-2xl bg-slate-100 p-1">
            <button
              type="button"
              disabled={isLoading}
              onClick={() => {
                setMode("add");
                setLocalError("");
              }}
              className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-black transition cursor-pointer ${
                mode === "add"
                  ? "bg-emerald-600 text-white shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <PackagePlus size={15} />
              توريد / زيادة (+)
            </button>
            <button
              type="button"
              disabled={isLoading || !canDeduct}
              onClick={() => {
                setMode("deduct");
                setQtyStr("");
                setLocalError("");
              }}
              className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-black transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                mode === "deduct"
                  ? "bg-rose-600 text-white shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <PackageMinus size={15} />
              خصم / تسوية (-)
            </button>
          </div>

          {/* حقل الكمية + أزرار سريعة */}
          <div>
            <label className="mb-1.5 block text-xs font-black text-slate-700">
              {mode === "add"
                ? "الكمية المراد إضافتها للمخزون"
                : "الكمية المراد خصمها (تالف / جرد / بيع خارجي)"}
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isLoading || parsedQty <= 1}
                onClick={() => {
                  setLocalError("");
                  setQtyStr(String(Math.max(1, parsedQty - 1)));
                }}
                className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                aria-label="إنقاص 1"
              >
                <Minus size={16} />
              </button>
              <input
                type="text"
                inputMode="numeric"
                dir="ltr"
                autoFocus
                disabled={isLoading}
                value={qtyStr}
                onChange={(e) => {
                  setLocalError("");
                  setQtyStr(sanitizePositiveInt(e.target.value));
                }}
                placeholder="0"
                className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-center font-mono text-lg font-black text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/15"
              />
              <button
                type="button"
                disabled={isLoading || parsedQty >= maxAllowedQty}
                onClick={() => handleQuickAdd(1)}
                className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                aria-label="زيادة 1"
              >
                <Plus size={16} />
              </button>
            </div>

            {/* أزرار كميات سريعة */}
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              {mode === "add" ? (
                [5, 10, 25, 50].map((val) => (
                  <button
                    key={val}
                    type="button"
                    disabled={isLoading}
                    onClick={() => handleQuickAdd(val)}
                    className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1 text-[11px] font-black text-emerald-700 hover:bg-emerald-100 transition cursor-pointer"
                  >
                    +{val}
                  </button>
                ))
              ) : (
                <>
                  {[1, 5, 10]
                    .filter((v) => v <= product.stock)
                    .map((val) => (
                      <button
                        key={val}
                        type="button"
                        disabled={isLoading}
                        onClick={() => handleQuickAdd(val)}
                        className="rounded-lg border border-rose-200 bg-rose-50/70 px-2.5 py-1 text-[11px] font-black text-rose-700 hover:bg-rose-100 transition cursor-pointer"
                      >
                        -{val}
                      </button>
                    ))}
                  <button
                    type="button"
                    disabled={isLoading}
                    onClick={() => {
                      setLocalError("");
                      setQtyStr(String(product.stock));
                    }}
                    className="rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-1 text-[11px] font-black text-slate-700 hover:bg-slate-200 transition cursor-pointer"
                  >
                    تصفير الكل ({product.stock})
                  </button>
                </>
              )}
            </div>
          </div>

          {/* معاينة الرصيد الحالي -> الرصيد الجديد */}
          <div
            className={`flex items-center justify-between rounded-2xl border px-4 py-3 text-xs ${
              isExceedingDeduct || isExceedingMax
                ? "border-rose-200 bg-rose-50/70"
                : mode === "add"
                ? "border-emerald-100 bg-emerald-50/60"
                : "border-amber-200 bg-amber-50/60"
            }`}
          >
            <div>
              <span className="text-slate-500">الرصيد الحالي</span>
              <p className="mt-0.5 text-base font-black text-slate-900">
                {product.stock} قطعة
              </p>
            </div>
            <ArrowLeft size={18} className="text-slate-400" />
            <div className="text-left">
              <span className="text-slate-500">الرصيد بعد الحركة</span>
              <p
                className={`mt-0.5 text-base font-black ${
                  isExceedingDeduct || isExceedingMax
                    ? "text-rose-600"
                    : mode === "add"
                    ? "text-emerald-700"
                    : "text-amber-700"
                }`}
              >
                {Math.max(0, nextStock)} قطعة
              </p>
            </div>
          </div>

          {/* خيار الإظهار التلقائي للمنتج المخفي عند التوريد */}
          {mode === "add" && !product.is_active && (
            <label className="flex cursor-pointer items-start gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50/50 p-3 text-xs">
              <input
                type="checkbox"
                checked={activateIfHidden}
                disabled={isLoading}
                onChange={(e) => setActivateIfHidden(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-emerald-600"
              />
              <div>
                <span className="flex items-center gap-1 font-black text-emerald-900">
                  <Eye size={13} className="text-emerald-600" />
                  إظهار المنتج في المتجر تلقائياً بعد التوريد
                </span>
                <p className="mt-0.5 text-[11px] leading-4 text-emerald-800/80">
                  أزل التحديد إذا كنت تجهّز المخزون فقط وتريد إبقاء المنتج مخفياً عن العملاء حالياً.
                </p>
              </div>
            </label>
          )}

          {/* ملاحظة اختيارية لسجل المخزون */}
          <div>
            <label className="mb-1.5 block text-xs font-bold text-slate-600">
              ملاحظة لسجل المخزون{" "}
              <span className="font-normal text-slate-400">(اختياري)</span>
            </label>
            <input
              type="text"
              maxLength={200}
              disabled={isLoading}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={
                mode === "add"
                  ? "مثال: توريد دفعة جديدة، فاتورة مورد..."
                  : "مثال: قطعة تالفة، تسوية جرد، بيع مباشر..."
              }
              className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-900 outline-none focus:border-emerald-500"
            />
          </div>

          {displayError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-bold text-rose-700">
              {displayError}
            </div>
          )}

          {/* أزرار الحفظ والإلغاء */}
          <div className="flex items-center justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              disabled={isLoading}
              onClick={onClose}
            >
              إلغاء
            </Button>
            <Button
              type="submit"
              disabled={
                isLoading || !hasValidQty || isExceedingDeduct || isExceedingMax
              }
              className={
                mode === "deduct" ? "bg-rose-600 hover:bg-rose-700" : ""
              }
            >
              {isLoading ? (
                <>
                  <Loader2 size={15} className="animate-spin" />
                  جارٍ الحفظ...
                </>
              ) : mode === "add" ? (
                <>
                  <PackagePlus size={15} />
                  تأكيد التوريد {hasValidQty ? `(+${parsedQty})` : ""}
                </>
              ) : (
                <>
                  <PackageMinus size={15} />
                  تأكيد الخصم {hasValidQty ? `(-${parsedQty})` : ""}
                </>
              )}
            </Button>
          </div>
        </form>
      </div>
      <ConfirmationModal
        isOpen={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => void handleConfirmExecute()}
        isLoading={isLoading}
        variant={mode === "deduct" ? "danger" : "success"}
        title={mode === "add" ? "تأكيد توريد المخزون" : "تأكيد خصم المخزون"}
        description={
          mode === "add"
            ? `سيتم إضافة +${parsedQty} قطعة إلى مخزون «${product.name}» ليصبح الرصيد الجديد ${nextStock} قطعة${
                !product.is_active && activateIfHidden
                  ? " وإظهار المنتج في المتجر تلقائياً"
                  : ""
              }. هل تريد المتابعة؟`
            : `سيتم خصم -${parsedQty} قطعة من مخزون «${product.name}» ليصبح الرصيد الجديد ${Math.max(0, nextStock)} قطعة. هل تريد المتابعة؟`
        }
        confirmText={mode === "add" ? "نعم، تأكيد التوريد" : "نعم، تأكيد الخصم"}
      />
    </div>
  );
}

export function StockAdjustModal({ product, ...rest }: StockAdjustModalProps) {
  if (!product) return null;
  return <StockAdjustModalBody key={product.id} product={product} {...rest} />;
}
