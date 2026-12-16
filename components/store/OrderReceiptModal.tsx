"use client";

import React, { useState } from "react";
import {
  Check,
  Copy,
  FileDown,
  ImageDown,
  Loader2,
  MessageCircle,
  PackageSearch,
  Share2,
  X,
} from "lucide-react";
import { formatPrice } from "@/lib/currency";
import {
  buildFinalInvoiceWhatsappText,
  downloadInvoicePdf,
  downloadInvoicePng,
  formatReceiptDateTime,
  isFinalInvoice,
  shareInvoiceFile,
  type OrderReceiptData,
  type ReceiptLineItem,
} from "@/lib/invoice-generator";

export type { OrderReceiptData, ReceiptLineItem };

interface OrderReceiptModalProps {
  receipt: OrderReceiptData | null;
  onClose: () => void;
  onTrackOrder?: (orderCode: string) => void;
}

export function OrderReceiptModal({
  receipt,
  onClose,
  onTrackOrder,
}: OrderReceiptModalProps) {
  const [copiedCode, setCopiedCode] = useState(false);
  const [busyAction, setBusyAction] = useState<"pdf" | "png" | "share" | null>(
    null
  );
  const [feedbackMsg, setFeedbackMsg] = useState<string>("");

  if (!receipt) return null;

  const finalDoc = isFinalInvoice(receipt);
  const totalUnits = receipt.items.reduce(
    (sum, item) => sum + Number(item.quantity || 0),
    0
  );
  const hasDiscount = Boolean(receipt.discountDisplay);
  const hasReturns = Boolean(
    receipt.returnedTotalDisplay && receipt.netTotalDisplay
  );
  const grandTotalText =
    hasReturns && receipt.netTotalDisplay
      ? receipt.netTotalDisplay
      : receipt.totalDisplay;

  const cleanCustomerPhone = (receipt.customerPhoneRaw || "").replace(/\D/g, "");
  const merchantWhatsappCustomerUrl =
    finalDoc && cleanCustomerPhone
      ? `https://wa.me/${cleanCustomerPhone}?text=${encodeURIComponent(
          buildFinalInvoiceWhatsappText(receipt)
        )}`
      : null;

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(receipt.orderCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // تجاهل
    }
  };

  const handleDownloadPdf = async () => {
    setBusyAction("pdf");
    setFeedbackMsg("");
    try {
      await downloadInvoicePdf(receipt);
      setFeedbackMsg("تم تحميل الفاتورة بصيغة PDF بنجاح.");
    } catch {
      setFeedbackMsg("تعذر تحميل ملف PDF حالياً، جرّب حفظها كصورة.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadPng = async () => {
    setBusyAction("png");
    setFeedbackMsg("");
    try {
      await downloadInvoicePng(receipt);
      setFeedbackMsg("تم حفظ الفاتورة كصورة PNG بنجاح.");
    } catch {
      setFeedbackMsg("تعذر حفظ الصورة تلقائياً، يمكنك أخذ لقطة شاشة.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleSharePdf = async () => {
    setBusyAction("share");
    setFeedbackMsg("");
    try {
      const result = await shareInvoiceFile(receipt, "pdf");
      if (result === "shared") {
        setFeedbackMsg("تمت مشاركة ملف الفاتورة (PDF) بنجاح.");
      } else if (result === "unsupported") {
        await downloadInvoicePdf(receipt);
        setFeedbackMsg(
          "تم تحميل ملف الفاتورة (PDF) على جهازك لإرفاقه وإرساله للعميل."
        );
      }
    } catch {
      setFeedbackMsg("تعذر مشاركة الفاتورة حالياً.");
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        dir="rtl"
        className="flex max-h-[94vh] w-full flex-col overflow-hidden bg-white text-black shadow-2xl sm:max-w-md sm:border sm:border-neutral-300"
      >
        {/* شريط علوي محايد للإغلاق فقط */}
        <div className="flex shrink-0 items-center justify-between border-b border-neutral-200 bg-white px-4 py-2.5">
          <span className="text-xs font-bold text-neutral-600">
            {finalDoc ? "معاينة الفاتورة النهائية" : "معاينة الفاتورة"}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-neutral-600 hover:bg-neutral-100 hover:text-black transition cursor-pointer"
            aria-label="إغلاق الفاتورة"
          >
            <X size={18} />
          </button>
        </div>

        {/* ورقة الفاتورة القياسية (أبيض وأسود بالكامل — بدون هوامش خارجية) */}
        <div className="flex-1 overflow-y-auto bg-white px-5 py-5 text-black">
          {/* أ. الهيدر: اسم المتجر + التاريخ والوقت + رقم الفاتورة */}
          <div className="text-center">
            <h2 className="text-xl font-black tracking-tight text-black">
              {receipt.storeName}
            </h2>
            <p className="mt-1 text-xs font-bold text-neutral-700">
              {finalDoc ? "فاتورة بيع نهائية" : "فاتورة طلب إلكترونية"}
            </p>
            {receipt.storeWhatsapp?.trim() && (
              <p className="mt-0.5 text-[11px] font-medium text-neutral-600">
                هاتف المتجر:{" "}
                <span dir="ltr" className="font-mono">
                  {receipt.storeWhatsapp.trim()}
                </span>
              </p>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-1.5">
              <span className="font-bold text-neutral-700">رقم الفاتورة:</span>
              <span dir="ltr" className="font-mono font-black text-black">
                {receipt.orderCode}
              </span>
              <button
                type="button"
                onClick={handleCopyCode}
                className="inline-flex items-center gap-0.5 border border-neutral-300 px-1.5 py-0.5 text-[10px] font-bold text-neutral-700 hover:bg-neutral-100 cursor-pointer"
                title="نسخ رقم الفاتورة"
              >
                {copiedCode ? <Check size={10} /> : <Copy size={10} />}
                {copiedCode ? "نُسخ" : "نسخ"}
              </button>
            </div>
            <span className="text-[11px] font-medium text-neutral-700">
              {formatReceiptDateTime(receipt.createdAt, receipt.storeTimezone)}
            </span>
          </div>

          <hr className="my-3.5 border-0 border-t border-dashed border-black" />

          {/* ب. قسم العميل وبياناته */}
          <div className="space-y-1 text-xs">
            <p className="font-black text-black">بيانات العميل</p>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-neutral-900">
                الاسم: {receipt.customerName}
              </span>
              <span dir="ltr" className="font-mono font-bold text-neutral-900">
                {receipt.customerPhoneDisplay}
              </span>
            </div>
            {receipt.customerAddress?.trim() && (
              <p className="text-neutral-700 leading-5">
                العنوان: {receipt.customerAddress.trim()}
              </p>
            )}
          </div>

          <hr className="my-3.5 border-0 border-t border-dashed border-black" />

          {/* ج. تفاصيل الطلب مع الكمية والأسعار */}
          <div>
            <div className="grid grid-cols-[1fr_44px_76px_84px] items-center gap-1 border-b border-black pb-1.5 text-[11px] font-black text-black">
              <span>الصنف</span>
              <span className="text-center">الكمية</span>
              <span className="text-center">السعر</span>
              <span className="text-left">الإجمالي</span>
            </div>

            <div className="divide-y divide-neutral-200">
              {receipt.items.map((item, idx) => (
                <div
                  key={`${item.name}-${idx}`}
                  className="grid grid-cols-[1fr_44px_76px_84px] items-center gap-1 py-2 text-xs"
                >
                  <div className="min-w-0 pr-0.5">
                    <p className="font-bold text-black leading-5 break-words">
                      {item.name}
                    </p>
                    {item.optionsLabel && (
                      <p className="text-[10.5px] text-neutral-600">
                        {item.optionsLabel}
                      </p>
                    )}
                    {item.returnedQuantity && item.returnedQuantity > 0 ? (
                      <p className="text-[10.5px] font-bold text-neutral-700">
                        (مرتجع: {item.returnedQuantity})
                      </p>
                    ) : null}
                  </div>
                  <span className="text-center font-bold text-black">
                    {item.quantity}
                  </span>
                  <span className="text-center text-[11px] font-medium text-neutral-800">
                    {formatPrice(item.price, item.currency)}
                  </span>
                  <span className="text-left font-black text-black">
                    {formatPrice(item.lineTotal, item.currency)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <hr className="my-3.5 border-0 border-t border-dashed border-black" />

          {/* د. الخصم (إن وجد حسب العروض) والمرتجعات (إن وجدت) */}
          {(hasDiscount || hasReturns) && (
            <div className="mb-3 space-y-1.5 text-xs">
              {hasDiscount && receipt.subtotalBeforeDiscountDisplay && (
                <div className="flex items-center justify-between text-neutral-700">
                  <span className="font-semibold">المجموع قبل الخصم</span>
                  <span className="font-bold text-black">
                    {receipt.subtotalBeforeDiscountDisplay}
                  </span>
                </div>
              )}
              {hasDiscount && receipt.discountDisplay && (
                <div className="flex items-center justify-between font-bold text-black">
                  <span>الخصم (العروض)</span>
                  <span>- {receipt.discountDisplay}</span>
                </div>
              )}
              {hasReturns && (
                <>
                  <div className="flex items-center justify-between text-neutral-700">
                    <span className="font-semibold">الإجمالي قبل المرتجعات</span>
                    <span className="font-bold text-black">
                      {receipt.totalDisplay}
                    </span>
                  </div>
                  <div className="flex items-center justify-between font-bold text-black">
                    <span>المرتجعات</span>
                    <span>- {receipt.returnedTotalDisplay}</span>
                  </div>
                </>
              )}
            </div>
          )}

          {/* هـ. الإجمالي الكلي للفاتورة */}
          <div className="border-y-2 border-black py-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-black text-black">
                {hasReturns ? "الإجمالي الكلي (الصافي)" : "الإجمالي الكلي"}
              </span>
              <span className="text-lg font-black text-black">
                {grandTotalText}
              </span>
            </div>
            <p className="mt-1 text-[11px] font-medium text-neutral-600">
              عدد الأصناف: {receipt.items.length} &nbsp;|&nbsp; إجمالي القطع:{" "}
              {totalUnits}
            </p>
          </div>

          <p className="mt-4 text-center text-[11px] font-bold text-neutral-700">
            شكراً لتسوقكم من {receipt.storeName}
          </p>

          {feedbackMsg && (
            <p className="mt-3 border border-neutral-300 bg-neutral-50 px-3 py-2 text-center text-[11px] font-bold text-neutral-800">
              {feedbackMsg}
            </p>
          )}
        </div>

        {/* شريط الإجراءات السفلي (تحميل PDF / صورة / واتساب / تتبع) */}
        <div className="shrink-0 space-y-2 border-t border-neutral-200 bg-neutral-50 p-3.5">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={busyAction !== null}
              className="flex h-10 items-center justify-center gap-1.5 rounded-lg bg-black px-3 text-xs font-black text-white hover:bg-neutral-800 transition cursor-pointer disabled:opacity-60"
            >
              {busyAction === "pdf" ? (
                <>
                  <Loader2 size={14} className="animate-spin" />
                  جارٍ التجهيز...
                </>
              ) : (
                <>
                  <FileDown size={15} />
                  تحميل PDF
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleDownloadPng}
              disabled={busyAction !== null}
              className="flex h-10 items-center justify-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 text-xs font-black text-black hover:bg-neutral-100 transition cursor-pointer disabled:opacity-60"
            >
              {busyAction === "png" ? (
                <>
                  <Loader2 size={14} className="animate-spin" />
                  جارٍ الحفظ...
                </>
              ) : (
                <>
                  <ImageDown size={15} />
                  حفظ كصورة
                </>
              )}
            </button>
          </div>

          {finalDoc ? (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={handleSharePdf}
                disabled={busyAction !== null}
                className="flex h-9 items-center justify-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 text-xs font-bold text-neutral-800 hover:bg-neutral-100 transition cursor-pointer disabled:opacity-60"
              >
                {busyAction === "share" ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <Share2 size={13} />
                )}
                مشاركة PDF للعميل
              </button>

              {merchantWhatsappCustomerUrl && (
                <a
                  href={merchantWhatsappCustomerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex h-9 items-center justify-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 text-xs font-bold text-neutral-800 hover:bg-neutral-100 transition"
                >
                  <MessageCircle size={13} />
                  إرسال عبر واتساب
                </a>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              {onTrackOrder && (
                <button
                  type="button"
                  onClick={() => onTrackOrder(receipt.orderCode)}
                  className="flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 text-xs font-bold text-neutral-900 hover:bg-neutral-100 transition cursor-pointer"
                >
                  <PackageSearch size={14} />
                  تتبع حالة الطلب
                </button>
              )}

              {receipt.whatsappUrl && (
                <a
                  href={receipt.whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-neutral-200 bg-white text-xs font-bold text-neutral-600 hover:bg-neutral-100 hover:text-black transition"
                >
                  <MessageCircle size={13} />
                  <span>تواصل مع المتجر عبر واتساب (اختياري)</span>
                </a>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
