"use client";

import React, { useState } from "react";
import {
  BadgeCheck,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Loader2,
  MapPin,
  MessageCircle,
  PackageSearch,
  Phone,
  Receipt,
  User,
  X,
} from "lucide-react";
import { formatPrice } from "@/lib/currency";
import { getStoreTheme } from "@/lib/store-theme";

export interface ReceiptLineItem {
  name: string;
  optionsLabel?: string | null;
  quantity: number;
  price: number;
  currency: string;
  lineTotal: number;
}

export interface OrderReceiptData {
  orderCode: string;
  createdAt: string;
  storeName: string;
  storeCategory: string;
  storeLogoUrl?: string | null;
  storeThemeColor?: string | null;
  isVerifiedStore?: boolean;
  customerName: string;
  customerPhoneDisplay: string;
  customerAddress?: string;
  items: ReceiptLineItem[];
  totalDisplay: string;
  whatsappUrl?: string | null;
}

interface OrderReceiptModalProps {
  receipt: OrderReceiptData | null;
  onClose: () => void;
  onTrackOrder: (orderCode: string) => void;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function truncateText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}…`;
}

function loadCorsImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    const timer = window.setTimeout(() => resolve(null), 3500);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = url;
  });
}

function formatReceiptDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat("ar-YE", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleString("ar");
  }
}

async function generateReceiptPngBlob(
  receipt: OrderReceiptData
): Promise<Blob> {
  const theme = getStoreTheme(receipt.storeThemeColor);
  const scale = 2;
  const width = 820;
  const cardMargin = 36;
  const cardX = cardMargin;
  const cardY = cardMargin;
  const cardW = width - cardMargin * 2;
  const padX = 36;
  const innerRight = cardX + cardW - padX;
  const innerLeft = cardX + padX;
  const innerW = cardW - padX * 2;

  const hasAddress = Boolean(receipt.customerAddress?.trim());
  const headerH = 188;
  const statusBandH = 54;
  const customerBoxH = hasAddress ? 128 : 96;
  const tableHeaderH = 44;
  const rowH = 54;
  const itemsH = Math.max(1, receipt.items.length) * rowH;
  const totalBoxH = 74;
  const footerH = 88;
  const gaps = 24 + 22 + 24 + 20 + 24 + 18;

  const cardH =
    headerH +
    statusBandH +
    customerBoxH +
    tableHeaderH +
    itemsH +
    totalBoxH +
    footerH +
    gaps;
  const height = cardH + cardMargin * 2;

  const canvas = document.createElement("canvas");
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("تعذر إنشاء صورة الفاتورة في هذا المتصفح.");
  }

  ctx.scale(scale, scale);
  ctx.direction = "rtl";
  ctx.textBaseline = "middle";

  const fontFamily =
    '"Cairo", "Tajawal", "Segoe UI", Tahoma, Arial, sans-serif';

  // خلفية ناعمة
  ctx.fillStyle = "#f1f5f9";
  ctx.fillRect(0, 0, width, height);

  // بطاقة الفاتورة البيضاء
  ctx.save();
  ctx.shadowColor = "rgba(15, 23, 42, 0.08)";
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 28);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.restore();

  // قص داخل البطاقة للرأس الملوّن
  ctx.save();
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 28);
  ctx.clip();

  // ترويسة بهوية المتجر
  const grad = ctx.createLinearGradient(cardX, cardY, cardX + cardW, cardY + headerH);
  grad.addColorStop(0, theme.hexDark);
  grad.addColorStop(1, theme.hexPrimary);
  ctx.fillStyle = grad;
  ctx.fillRect(cardX, cardY, cardW, headerH);

  // دوائر زخرفية خفيفة
  ctx.fillStyle = "rgba(255,255,255,0.08)";
  ctx.beginPath();
  ctx.arc(cardX + 70, cardY + 35, 95, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cardX + cardW - 60, cardY + headerH - 10, 75, 0, Math.PI * 2);
  ctx.fill();

  // شعار المتجر أو الحرف الأول
  const logoSize = 68;
  const logoX = innerRight - logoSize;
  const logoY = cardY + 34;

  const loadedLogo = receipt.storeLogoUrl
    ? await loadCorsImage(receipt.storeLogoUrl)
    : null;

  if (loadedLogo) {
    ctx.save();
    drawRoundedRect(ctx, logoX, logoY, logoSize, logoSize, 18);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.clip();
    ctx.drawImage(loadedLogo, logoX, logoY, logoSize, logoSize);
    ctx.restore();
  } else {
    drawRoundedRect(ctx, logoX, logoY, logoSize, logoSize, 18);
    ctx.fillStyle = "rgba(255,255,255,0.2)";
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = `800 30px ${fontFamily}`;
    ctx.textAlign = "center";
    ctx.fillText(
      (receipt.storeName.trim().charAt(0) || "م"),
      logoX + logoSize / 2,
      logoY + logoSize / 2 + 2
    );
  }

  // اسم المتجر + الوصف
  const titleRight = logoX - 18;
  ctx.textAlign = "right";
  ctx.fillStyle = "#ffffff";
  ctx.font = `800 26px ${fontFamily}`;
  ctx.fillText(
    truncateText(ctx, receipt.storeName, 360),
    titleRight,
    logoY + 22
  );

  ctx.fillStyle = "rgba(255,255,255,0.82)";
  ctx.font = `600 15px ${fontFamily}`;
  ctx.fillText(
    `${receipt.storeCategory}${receipt.isVerifiedStore ? " · متجر موثّق ✓" : ""}`,
    titleRight,
    logoY + 52
  );

  // شارة رقم الطلب في يسار الترويسة
  const badgeW = 190;
  const badgeH = 68;
  const badgeX = innerLeft;
  const badgeY = logoY;
  drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 16);
  ctx.fillStyle = "rgba(255,255,255,0.16)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.28)";
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.fillStyle = "rgba(255,255,255,0.82)";
  ctx.font = `600 12px ${fontFamily}`;
  ctx.fillText("رقم الطلب", badgeX + badgeW / 2, badgeY + 21);

  ctx.fillStyle = "#ffffff";
  ctx.font = `800 22px ${fontFamily}`;
  ctx.direction = "ltr";
  ctx.fillText(receipt.orderCode, badgeX + badgeW / 2, badgeY + 47);
  ctx.direction = "rtl";

  // التاريخ أسفل الترويسة
  ctx.textAlign = "right";
  ctx.fillStyle = "rgba(255,255,255,0.88)";
  ctx.font = `600 14px ${fontFamily}`;
  ctx.fillText(
    `فاتورة طلب إلكترونية  •  ${formatReceiptDate(receipt.createdAt)}`,
    innerRight,
    cardY + headerH - 30
  );

  let y = cardY + headerH + 24;

  // شريط الحالة
  drawRoundedRect(ctx, innerLeft, y, innerW, statusBandH, 14);
  ctx.fillStyle = theme.hexSoft;
  ctx.fill();
  ctx.textAlign = "center";
  ctx.fillStyle = theme.hexDark;
  ctx.font = `700 15px ${fontFamily}`;
  ctx.fillText(
    "✓  تم تسجيل طلبك بنجاح لدى المتجر (قيد المراجعة)",
    innerLeft + innerW / 2,
    y + statusBandH / 2
  );

  y += statusBandH + 22;

  // صندوق بيانات العميل
  drawRoundedRect(ctx, innerLeft, y, innerW, customerBoxH, 16);
  ctx.fillStyle = "#f8fafc";
  ctx.fill();
  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.textAlign = "right";
  ctx.fillStyle = "#64748b";
  ctx.font = `700 13px ${fontFamily}`;
  ctx.fillText("بيانات العميل", innerRight - 18, y + 24);

  ctx.fillStyle = "#0f172a";
  ctx.font = `800 17px ${fontFamily}`;
  ctx.fillText(
    truncateText(ctx, receipt.customerName, innerW - 240),
    innerRight - 18,
    y + 56
  );

  // رقم الهاتف يساراً
  ctx.textAlign = "left";
  ctx.direction = "ltr";
  ctx.fillStyle = "#334155";
  ctx.font = `700 15px ${fontFamily}`;
  ctx.fillText(receipt.customerPhoneDisplay, innerLeft + 18, y + 56);
  ctx.direction = "rtl";

  if (hasAddress && receipt.customerAddress) {
    ctx.textAlign = "right";
    ctx.fillStyle = "#475569";
    ctx.font = `600 14px ${fontFamily}`;
    ctx.fillText(
      `العنوان: ${truncateText(ctx, receipt.customerAddress.trim(), innerW - 90)}`,
      innerRight - 18,
      y + 96
    );
  }

  y += customerBoxH + 24;

  // ترويسة جدول الأصناف
  drawRoundedRect(ctx, innerLeft, y, innerW, tableHeaderH, 12);
  ctx.fillStyle = "#f1f5f9";
  ctx.fill();

  ctx.fillStyle = "#475569";
  ctx.font = `700 14px ${fontFamily}`;
  ctx.textAlign = "right";
  ctx.fillText("المنتج", innerRight - 16, y + tableHeaderH / 2);
  ctx.textAlign = "center";
  ctx.fillText("الكمية", innerLeft + 215, y + tableHeaderH / 2);
  ctx.textAlign = "left";
  ctx.fillText("المجموع", innerLeft + 16, y + tableHeaderH / 2);

  y += tableHeaderH + 4;

  // صفوف المنتجات
  receipt.items.forEach((item, idx) => {
    if (idx % 2 === 1) {
      ctx.fillStyle = "#fafbfc";
      ctx.fillRect(innerLeft, y, innerW, rowH);
    }

    ctx.textAlign = "right";
    ctx.fillStyle = "#0f172a";
    ctx.font = `700 15px ${fontFamily}`;
    const displayName = item.optionsLabel
      ? `${item.name} (${item.optionsLabel})`
      : item.name;
    ctx.fillText(
      truncateText(ctx, displayName, innerW - 290),
      innerRight - 16,
      y + 21
    );

    ctx.fillStyle = "#64748b";
    ctx.font = `600 12px ${fontFamily}`;
    ctx.fillText(
      `سعر القطعة: ${formatPrice(item.price, item.currency)}`,
      innerRight - 16,
      y + 40
    );

    ctx.textAlign = "center";
    ctx.fillStyle = "#334155";
    ctx.font = `800 15px ${fontFamily}`;
    ctx.fillText(`× ${item.quantity}`, innerLeft + 215, y + rowH / 2);

    ctx.textAlign = "left";
    ctx.fillStyle = theme.hexPrimary;
    ctx.font = `800 15px ${fontFamily}`;
    ctx.fillText(
      formatPrice(item.lineTotal, item.currency),
      innerLeft + 16,
      y + rowH / 2
    );

    // فاصل سفلي خفيف
    ctx.strokeStyle = "#f1f5f9";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(innerLeft, y + rowH);
    ctx.lineTo(innerRight, y + rowH);
    ctx.stroke();

    y += rowH;
  });

  y += 20;

  // صندوق الإجمالي النهائي
  drawRoundedRect(ctx, innerLeft, y, innerW, totalBoxH, 16);
  ctx.fillStyle = theme.hexSoft;
  ctx.fill();
  ctx.strokeStyle = theme.hexPrimary;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.textAlign = "right";
  ctx.fillStyle = "#0f172a";
  ctx.font = `800 18px ${fontFamily}`;
  ctx.fillText("الإجمالي النهائي", innerRight - 22, y + totalBoxH / 2);

  ctx.textAlign = "left";
  ctx.fillStyle = theme.hexDark;
  ctx.font = `900 22px ${fontFamily}`;
  ctx.fillText(receipt.totalDisplay, innerLeft + 22, y + totalBoxH / 2);

  y += totalBoxH + 24;

  // تذييل الفاتورة
  ctx.textAlign = "center";
  ctx.fillStyle = "#64748b";
  ctx.font = `600 13px ${fontFamily}`;
  ctx.fillText(
    "احتفظ بهذه الفاتورة لمتابعة حالة طلبك في أي وقت من صفحة المتجر",
    innerLeft + innerW / 2,
    y + 18
  );

  ctx.fillStyle = "#94a3b8";
  ctx.font = `700 12px ${fontFamily}`;
  ctx.fillText(
    "مدعوم بواسطة منصة سلتك • Sallatak",
    innerLeft + innerW / 2,
    y + 46
  );

  ctx.restore();

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("تعذر تصدير صورة الفاتورة."));
      },
      "image/png",
      1
    );
  });
}

export function OrderReceiptModal({
  receipt,
  onClose,
  onTrackOrder,
}: OrderReceiptModalProps) {
  const [copiedCode, setCopiedCode] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState("");

  if (!receipt) return null;

  const theme = getStoreTheme(receipt.storeThemeColor);
  const storeInitial = receipt.storeName.trim().charAt(0) || "م";

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(receipt.orderCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // تجاهل
    }
  };

  const handleDownloadPng = async () => {
    setDownloading(true);
    setDownloadError("");
    try {
      const blob = await generateReceiptPngBlob(receipt);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const cleanCode = receipt.orderCode.replace(/[^A-Za-z0-9]/g, "") || "order";
      link.href = url;
      link.download = `receipt-${cleanCode}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch {
      setDownloadError("تعذر حفظ الصورة تلقائياً، يمكنك أخذ لقطة شاشة للفاتورة.");
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        dir="rtl"
        className="flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:max-w-lg sm:rounded-3xl"
      >
        {/* ترويسة تأكيد الطلب بهوية المتجر */}
        <div className={`relative px-5 pb-5 pt-6 text-white sm:px-6 ${theme.heroBg}`}>
          <button
            type="button"
            onClick={onClose}
            className="absolute left-4 top-4 rounded-xl bg-white/10 p-1.5 text-white/85 hover:bg-white/20 hover:text-white transition cursor-pointer"
            aria-label="إغلاق الفاتورة"
          >
            <X size={18} />
          </button>

          <div className="flex items-center gap-3">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-white/15 text-white ring-2 ring-white/25 backdrop-blur-xs">
              <CheckCircle2 size={26} />
            </span>
            <div className="min-w-0">
              <p className="text-lg font-black leading-tight sm:text-xl">
                تم استلام طلبك بنجاح!
              </p>
              <p className="mt-1 text-xs text-white/80">
                سُجّل طلبك لدى المتجر وسيتواصل معك التاجر عند الحاجة.
              </p>
            </div>
          </div>

          {/* شريط رقم الطلب مع زر النسخ */}
          <div className="mt-4 flex items-center justify-between gap-2 rounded-2xl border border-white/20 bg-white/10 px-4 py-2.5 backdrop-blur-xs">
            <div className="flex items-center gap-2">
              <Receipt size={16} className="text-white/80" />
              <span className="text-xs font-bold text-white/85">رقم الطلب:</span>
              <span
                dir="ltr"
                className="font-mono text-base font-black tracking-wider text-white"
              >
                {receipt.orderCode}
              </span>
            </div>
            <button
              type="button"
              onClick={handleCopyCode}
              className="inline-flex items-center gap-1 rounded-xl bg-white/15 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-white/25 transition cursor-pointer"
            >
              {copiedCode ? <Check size={13} /> : <Copy size={13} />}
              {copiedCode ? "تم النسخ" : "نسخ"}
            </button>
          </div>
        </div>

        {/* جسم الفاتورة الرقمية */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5 sm:p-6">
          {/* هوية المتجر والتاريخ */}
          <div className="flex items-center justify-between gap-3 border-b border-dashed border-slate-200 pb-3.5">
            <div className="flex items-center gap-2.5 min-w-0">
              {receipt.storeLogoUrl ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={receipt.storeLogoUrl}
                  alt={receipt.storeName}
                  className="h-10 w-10 shrink-0 rounded-xl object-cover bg-white ring-1 ring-slate-200"
                />
              ) : (
                <span
                  className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl text-sm font-black text-white ${theme.avatarBg}`}
                >
                  {storeInitial}
                </span>
              )}
              <div className="min-w-0">
                <p className="flex items-center gap-1 text-sm font-black text-slate-900">
                  <span className="truncate">{receipt.storeName}</span>
                  {receipt.isVerifiedStore && (
                    <BadgeCheck size={14} className="shrink-0 text-sky-600" />
                  )}
                </p>
                <p className={`truncate text-[11px] font-bold ${theme.categoryText}`}>
                  {receipt.storeCategory}
                </p>
              </div>
            </div>

            <div className="shrink-0 text-left">
              <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-0.5 text-[11px] font-bold text-blue-700">
                قيد المراجعة
              </span>
              <p className="mt-1 flex items-center justify-end gap-1 text-[10px] text-slate-400">
                <Calendar size={11} />
                <span>{formatReceiptDate(receipt.createdAt)}</span>
              </p>
            </div>
          </div>

          {/* بيانات العميل */}
          <div className="rounded-2xl border border-slate-100 bg-slate-50/80 p-3.5 text-xs">
            <p className="mb-2 text-[11px] font-bold text-slate-400">
              بيانات المستلم
            </p>
            <div className="grid gap-1.5 sm:grid-cols-2">
              <p className="flex items-center gap-1.5 font-bold text-slate-800">
                <User size={13} className={theme.accentIcon} />
                <span className="truncate">{receipt.customerName}</span>
              </p>
              <p className="flex items-center gap-1.5 font-bold text-slate-600 sm:justify-end">
                <Phone size={13} className="text-slate-400" />
                <span dir="ltr">{receipt.customerPhoneDisplay}</span>
              </p>
              {receipt.customerAddress?.trim() && (
                <p className="flex items-start gap-1.5 text-slate-600 sm:col-span-2">
                  <MapPin size={13} className="mt-0.5 shrink-0 text-slate-400" />
                  <span>{receipt.customerAddress.trim()}</span>
                </p>
              )}
            </div>
          </div>

          {/* جدول الأصناف */}
          <div className="overflow-hidden rounded-2xl border border-slate-100">
            <div className="flex items-center justify-between bg-slate-50 px-3.5 py-2 text-[11px] font-bold text-slate-500">
              <span>الأصناف ({receipt.items.length})</span>
              <span>المجموع</span>
            </div>
            <div className="divide-y divide-slate-100">
              {receipt.items.map((item, idx) => (
                <div
                  key={`${item.name}-${idx}`}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <p className="truncate font-bold text-slate-800">
                      {item.name}
                    </p>
                    {item.optionsLabel && (
                      <p className="mt-0.5 truncate text-[10px] font-bold text-slate-500">
                        {item.optionsLabel}
                      </p>
                    )}
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      {item.quantity} × {formatPrice(item.price, item.currency)}
                    </p>
                  </div>
                  <b className={`shrink-0 font-black ${theme.priceText}`}>
                    {formatPrice(item.lineTotal, item.currency)}
                  </b>
                </div>
              ))}
            </div>
            <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50/90 px-4 py-3">
              <span className="text-sm font-black text-slate-900">
                الإجمالي النهائي
              </span>
              <span className={`text-base font-black ${theme.priceText}`}>
                {receipt.totalDisplay}
              </span>
            </div>
          </div>

          {downloadError && (
            <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800">
              {downloadError}
            </p>
          )}
        </div>

        {/* أزرار الإجراءات */}
        <div className="space-y-2.5 border-t border-slate-100 bg-white p-4 sm:px-6 sm:py-5">
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleDownloadPng}
              disabled={downloading}
              className={`flex h-11 items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-black shadow-xs transition cursor-pointer disabled:opacity-60 sm:text-sm ${theme.primaryBtn}`}
            >
              {downloading ? (
                <>
                  <Loader2 size={15} className="animate-spin" />
                  جارٍ التجهيز...
                </>
              ) : (
                <>
                  <Download size={15} />
                  حفظ الفاتورة كصورة
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => onTrackOrder(receipt.orderCode)}
              className={`flex h-11 items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-black transition cursor-pointer sm:text-sm ${theme.primaryBtnSoft}`}
            >
              <PackageSearch size={15} />
              تتبع حالة الطلب
            </button>
          </div>

          {receipt.whatsappUrl && (
            <a
              href={receipt.whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition"
            >
              <MessageCircle size={14} className="text-emerald-600" />
              <span>تواصل مع المتجر عبر واتساب (اختياري)</span>
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
