import { formatPrice } from "@/lib/currency";

export type InvoiceVariant = "customer_receipt" | "final_invoice";
export type InvoiceOrderStatus = "new" | "processing" | "completed" | "cancelled";

export interface ReceiptLineItem {
  name: string;
  productCode?: string | null;
  optionsLabel?: string | null;
  quantity: number;
  returnedQuantity?: number;
  price: number;
  compareAtPrice?: number | null;
  currency: string;
  lineTotal: number;
}

export interface OrderReceiptData {
  orderCode: string;
  createdAt: string;
  issuedAt?: string;
  variant?: InvoiceVariant;
  orderStatus?: InvoiceOrderStatus;
  storeName: string;
  storeCategory?: string;
  storeSlug?: string | null;
  storeLogoUrl?: string | null;
  storeThemeColor?: string | null;
  storeWhatsapp?: string | null;
  storeCity?: string | null;
  storeTimezone?: string | null;
  isVerifiedStore?: boolean;
  customerName: string;
  customerPhoneDisplay: string;
  customerPhoneRaw?: string | null;
  customerAddress?: string;
  items: ReceiptLineItem[];
  subtotalBeforeDiscountDisplay?: string | null;
  discountDisplay?: string | null;
  totalDisplay: string;
  returnedTotalDisplay?: string | null;
  netTotalDisplay?: string | null;
  whatsappUrl?: string | null;
}

export function formatReceiptDateTime(
  iso: string,
  timeZone?: string | null
): string {
  try {
    return new Intl.DateTimeFormat("ar-YE", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      ...(timeZone ? { timeZone } : {}),
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleString("ar");
  }
}

export function isFinalInvoice(receipt: OrderReceiptData): boolean {
  return (
    receipt.variant === "final_invoice" || receipt.orderStatus === "completed"
  );
}

export function buildFinalInvoiceWhatsappText(receipt: OrderReceiptData): string {
  const finalAmount = receipt.netTotalDisplay || receipt.totalDisplay;
  const lines = [
    `مرحباً ${receipt.customerName}،`,
    `شكراً لتسوقك من *${receipt.storeName}*!`,
    ``,
    `*الفاتورة النهائية*`,
    `رقم الفاتورة: ${receipt.orderCode}`,
    `التاريخ: ${formatReceiptDateTime(receipt.createdAt, receipt.storeTimezone)}`,
    ``,
    `*تفاصيل الطلب:*`,
    ...receipt.items.map((item) => {
      const opts = item.optionsLabel ? ` (${item.optionsLabel})` : "";
      return `• ${item.name}${opts} × ${item.quantity} = ${formatPrice(
        item.lineTotal,
        item.currency
      )}`;
    }),
    ``,
    ...(receipt.discountDisplay && receipt.subtotalBeforeDiscountDisplay
      ? [
          `المجموع قبل الخصم: ${receipt.subtotalBeforeDiscountDisplay}`,
          `الخصم: - ${receipt.discountDisplay}`,
        ]
      : []),
    ...(receipt.returnedTotalDisplay && receipt.netTotalDisplay
      ? [
          `الإجمالي: ${receipt.totalDisplay}`,
          `المرتجعات: - ${receipt.returnedTotalDisplay}`,
          `*الإجمالي الكلي: ${receipt.netTotalDisplay}*`,
        ]
      : [`*الإجمالي الكلي: ${finalAmount}*`]),
  ];
  return lines.join("\n");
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

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const clean = text.trim();
  if (!clean) return [];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        if (lines.length >= maxLines) {
          lines[maxLines - 1] = truncateText(
            ctx,
            `${lines[maxLines - 1]} ${word}`,
            maxWidth
          );
          return lines;
        }
        current = word;
      } else {
        lines.push(truncateText(ctx, word, maxWidth));
        if (lines.length >= maxLines) return lines;
        current = "";
      }
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, maxLines);
}

function drawDashedDivider(
  ctx: CanvasRenderingContext2D,
  left: number,
  right: number,
  y: number
) {
  ctx.save();
  ctx.setLineDash([5, 4]);
  ctx.strokeStyle = "#000000";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(left, y);
  ctx.lineTo(right, y);
  ctx.stroke();
  ctx.restore();
}

function drawSolidDivider(
  ctx: CanvasRenderingContext2D,
  left: number,
  right: number,
  y: number,
  lineWidth = 1.5
) {
  ctx.save();
  ctx.strokeStyle = "#000000";
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  ctx.moveTo(left, y);
  ctx.lineTo(right, y);
  ctx.stroke();
  ctx.restore();
}

/**
 * يرسم الفاتورة بنمط إيصالات السوبرماركت القياسية:
 * أبيض وأسود بالكامل (بدون ألوان) وبدون أي هوامش خارجية.
 */
async function renderStandardReceiptCanvas(
  receipt: OrderReceiptData,
  scale = 3
): Promise<HTMLCanvasElement> {
  if (typeof document !== "undefined" && "fonts" in document) {
    await document.fonts.ready.catch(() => {});
  }

  // عرض قياسي نظيف لفاتورة الكاشير (540px منطقي × 3 = 1620px فائق الوضوح)
  const width = 540;
  const padX = 20; // مسافة أمان داخلية صغيرة جداً للنص فقط بدون هامش خارجي
  const left = padX;
  const right = width - padX;
  const innerW = width - padX * 2;
  const centerX = width / 2;

  const fontFamily =
    '"Cairo", "Tajawal", "Segoe UI", Tahoma, Arial, sans-serif';
  const monoFont =
    '"JetBrains Mono", "Cascadia Mono", Consolas, "Courier New", monospace';

  const measureCanvas = document.createElement("canvas");
  const mctx = measureCanvas.getContext("2d");
  if (!mctx) {
    throw new Error("تعذر إنشاء الفاتورة في هذا المتصفح.");
  }

  const finalDoc = isFinalInvoice(receipt);
  const totalUnits = receipt.items.reduce(
    (sum, item) => sum + Number(item.quantity || 0),
    0
  );

  // التفاف عنوان العميل إن وجد
  mctx.font = `500 13.5px ${fontFamily}`;
  const addressLines = receipt.customerAddress?.trim()
    ? wrapTextLines(mctx, receipt.customerAddress.trim(), innerW - 64, 3)
    : [];

  // أعمدة جدول الأصناف
  const colTotalW = 108;
  const colUnitW = 92;
  const colQtyW = 54;
  const colNameW = innerW - colTotalW - colUnitW - colQtyW - 12;

  type MeasuredRow = {
    item: ReceiptLineItem;
    nameLines: string[];
    optLines: string[];
    height: number;
  };

  const measuredRows: MeasuredRow[] = receipt.items.map((item) => {
    mctx.font = `700 14px ${fontFamily}`;
    const nameLines = wrapTextLines(mctx, item.name, colNameW, 2);

    mctx.font = `500 11.5px ${fontFamily}`;
    const optLines = item.optionsLabel
      ? wrapTextLines(mctx, item.optionsLabel, colNameW, 2)
      : [];

    const hasReturned = Boolean(item.returnedQuantity && item.returnedQuantity > 0);
    const contentH =
      nameLines.length * 19 +
      (optLines.length > 0 ? optLines.length * 15 + 3 : 0) +
      (hasReturned ? 16 : 0);

    return {
      item,
      nameLines,
      optLines,
      height: Math.max(38, contentH + 14),
    };
  });

  const hasDiscount = Boolean(receipt.discountDisplay);
  const hasReturns = Boolean(
    receipt.returnedTotalDisplay && receipt.netTotalDisplay
  );

  // حساب الارتفاع الكلي بالضبط بدون أي فراغ زائد
  const topPad = 22;
  const headerH = 104;
  const customerH = 66 + (addressLines.length > 0 ? addressLines.length * 18 + 6 : 0);
  const tableHeaderH = 30;
  const itemsH = measuredRows.reduce((s, r) => s + r.height, 0) || 40;
  const discountRowsH =
    (hasDiscount ? 50 : 0) + (hasReturns ? 50 : 0);
  const totalSectionH = 62;
  const footerH = 44;
  const dividersSpace = 16 * 4;

  const height =
    topPad +
    headerH +
    customerH +
    tableHeaderH +
    itemsH +
    discountRowsH +
    totalSectionH +
    footerH +
    dividersSpace;

  const canvas = document.createElement("canvas");
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("تعذر إنشاء الفاتورة في هذا المتصفح.");
  }

  ctx.scale(scale, scale);
  ctx.direction = "rtl";
  ctx.textBaseline = "middle";

  // خلفية بيضاء خالصة بالكامل (دون ألوان ودون هوامش)
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);

  let y = topPad;

  // =====================================================
  // أ. الهيدر: اسم المتجر + نوع الفاتورة + التاريخ والوقت + رقم الفاتورة
  // =====================================================
  ctx.textAlign = "center";
  ctx.fillStyle = "#000000";
  ctx.font = `900 22px ${fontFamily}`;
  ctx.fillText(truncateText(ctx, receipt.storeName, innerW), centerX, y + 14);

  ctx.fillStyle = "#333333";
  ctx.font = `700 13px ${fontFamily}`;
  ctx.fillText(
    finalDoc ? "فاتورة بيع نهائية" : "فاتورة طلب إلكترونية",
    centerX,
    y + 42
  );

  // سطر رقم الفاتورة يميناً والتاريخ والوقت يساراً
  ctx.textAlign = "right";
  ctx.fillStyle = "#000000";
  ctx.font = `700 13px ${fontFamily}`;
  ctx.fillText("رقم الفاتورة:", right, y + 72);
  ctx.font = `800 13.5px ${monoFont}`;
  ctx.direction = "ltr";
  ctx.textAlign = "right";
  ctx.fillText(receipt.orderCode, right - 74, y + 72);
  ctx.direction = "rtl";

  ctx.textAlign = "left";
  ctx.fillStyle = "#222222";
  ctx.font = `600 12.5px ${fontFamily}`;
  ctx.fillText(
    formatReceiptDateTime(receipt.createdAt, receipt.storeTimezone),
    left,
    y + 72
  );

  // رقم هاتف المتجر إن وجد (سطر صغير بسيط)
  if (receipt.storeWhatsapp?.trim()) {
    ctx.textAlign = "center";
    ctx.fillStyle = "#444444";
    ctx.font = `600 11.5px ${fontFamily}`;
    ctx.fillText(`هاتف المتجر: ${receipt.storeWhatsapp.trim()}`, centerX, y + 96);
  }

  y += headerH + 8;
  drawDashedDivider(ctx, left, right, y);
  y += 14;

  // =====================================================
  // ب. قسم العميل وبياناته
  // =====================================================
  ctx.textAlign = "right";
  ctx.fillStyle = "#000000";
  ctx.font = `800 13px ${fontFamily}`;
  ctx.fillText("بيانات العميل", right, y + 8);

  ctx.font = `600 13.5px ${fontFamily}`;
  ctx.fillStyle = "#111111";
  ctx.fillText(
    `الاسم: ${truncateText(ctx, receipt.customerName, innerW - 190)}`,
    right,
    y + 34
  );

  ctx.textAlign = "left";
  ctx.direction = "ltr";
  ctx.font = `700 13px ${monoFont}`;
  ctx.fillStyle = "#111111";
  ctx.fillText(receipt.customerPhoneDisplay, left, y + 34);
  ctx.direction = "rtl";

  if (addressLines.length > 0) {
    ctx.textAlign = "right";
    ctx.fillStyle = "#333333";
    ctx.font = `500 13px ${fontFamily}`;
    addressLines.forEach((line, idx) => {
      const prefix = idx === 0 ? "العنوان: " : "";
      ctx.fillText(`${prefix}${line}`, right, y + 58 + idx * 18);
    });
  }

  y += customerH + 4;
  drawDashedDivider(ctx, left, right, y);
  y += 12;

  // =====================================================
  // ج. تفاصيل الطلب مع الكمية والأسعار
  // =====================================================
  const xTotalLeft = left;
  const xUnitCenter = left + colTotalW + colUnitW / 2;
  const xQtyCenter = left + colTotalW + colUnitW + colQtyW / 2;
  const xNameRight = right;

  ctx.fillStyle = "#000000";
  ctx.font = `800 12.5px ${fontFamily}`;
  ctx.textAlign = "right";
  ctx.fillText("الصنف", xNameRight, y + tableHeaderH / 2);
  ctx.textAlign = "center";
  ctx.fillText("الكمية", xQtyCenter, y + tableHeaderH / 2);
  ctx.fillText("السعر", xUnitCenter, y + tableHeaderH / 2);
  ctx.textAlign = "left";
  ctx.fillText("الإجمالي", xTotalLeft, y + tableHeaderH / 2);

  y += tableHeaderH;
  drawSolidDivider(ctx, left, right, y, 1);
  y += 4;

  measuredRows.forEach((row, idx) => {
    const { item, nameLines, optLines, height: rh } = row;
    const rowMidY = y + rh / 2;

    const hasReturned = Boolean(item.returnedQuantity && item.returnedQuantity > 0);
    const blockH =
      nameLines.length * 19 +
      (optLines.length > 0 ? optLines.length * 15 + 3 : 0) +
      (hasReturned ? 16 : 0);
    let ty = y + (rh - blockH) / 2 + 9;

    ctx.textAlign = "right";
    ctx.fillStyle = "#000000";
    ctx.font = `700 13.5px ${fontFamily}`;
    for (const line of nameLines) {
      ctx.fillText(line, xNameRight, ty);
      ty += 19;
    }

    if (optLines.length > 0) {
      ty += 2;
      ctx.fillStyle = "#444444";
      ctx.font = `500 11.5px ${fontFamily}`;
      for (const line of optLines) {
        ctx.fillText(line, xNameRight, ty);
        ty += 15;
      }
    }

    if (hasReturned && item.returnedQuantity) {
      ctx.fillStyle = "#333333";
      ctx.font = `700 11px ${fontFamily}`;
      ctx.fillText(`(مرتجع: ${item.returnedQuantity})`, xNameRight, ty + 2);
    }

    // الكمية
    ctx.textAlign = "center";
    ctx.fillStyle = "#000000";
    ctx.font = `700 13.5px ${fontFamily}`;
    ctx.fillText(String(item.quantity), xQtyCenter, rowMidY);

    // سعر الوحدة
    ctx.textAlign = "center";
    ctx.fillStyle = "#222222";
    ctx.font = `600 12.5px ${fontFamily}`;
    ctx.fillText(formatPrice(item.price, item.currency), xUnitCenter, rowMidY);

    // الإجمالي للسطر
    ctx.textAlign = "left";
    ctx.fillStyle = "#000000";
    ctx.font = `800 13.5px ${fontFamily}`;
    ctx.fillText(formatPrice(item.lineTotal, item.currency), xTotalLeft, rowMidY);

    y += rh;

    if (idx < measuredRows.length - 1) {
      ctx.save();
      ctx.strokeStyle = "#e5e5e5";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(left, y);
      ctx.lineTo(right, y);
      ctx.stroke();
      ctx.restore();
    }
  });

  y += 10;
  drawDashedDivider(ctx, left, right, y);
  y += 14;

  // =====================================================
  // د. الخصم (إن وجد حسب العروض) والمرتجعات (إن وجدت)
  // =====================================================
  if (hasDiscount && receipt.discountDisplay) {
    if (receipt.subtotalBeforeDiscountDisplay) {
      ctx.textAlign = "right";
      ctx.fillStyle = "#333333";
      ctx.font = `600 13.5px ${fontFamily}`;
      ctx.fillText("المجموع قبل الخصم", right, y + 10);
      ctx.textAlign = "left";
      ctx.fillStyle = "#111111";
      ctx.font = `700 13.5px ${fontFamily}`;
      ctx.fillText(receipt.subtotalBeforeDiscountDisplay, left, y + 10);
      y += 24;
    }

    ctx.textAlign = "right";
    ctx.fillStyle = "#000000";
    ctx.font = `700 13.5px ${fontFamily}`;
    ctx.fillText("الخصم (العروض)", right, y + 10);
    ctx.textAlign = "left";
    ctx.fillStyle = "#000000";
    ctx.font = `800 13.5px ${fontFamily}`;
    ctx.fillText(`- ${receipt.discountDisplay}`, left, y + 10);
    y += 26;
  }

  if (hasReturns && receipt.returnedTotalDisplay) {
    ctx.textAlign = "right";
    ctx.fillStyle = "#333333";
    ctx.font = `600 13.5px ${fontFamily}`;
    ctx.fillText("الإجمالي قبل المرتجعات", right, y + 10);
    ctx.textAlign = "left";
    ctx.fillStyle = "#111111";
    ctx.font = `700 13.5px ${fontFamily}`;
    ctx.fillText(receipt.totalDisplay, left, y + 10);
    y += 24;

    ctx.textAlign = "right";
    ctx.fillStyle = "#000000";
    ctx.font = `700 13.5px ${fontFamily}`;
    ctx.fillText("المرتجعات", right, y + 10);
    ctx.textAlign = "left";
    ctx.fillStyle = "#000000";
    ctx.font = `800 13.5px ${fontFamily}`;
    ctx.fillText(`- ${receipt.returnedTotalDisplay}`, left, y + 10);
    y += 26;
  }

  // =====================================================
  // هـ. الإجمالي الكلي للفاتورة
  // =====================================================
  drawSolidDivider(ctx, left, right, y, 1.8);
  y += 24;

  const grandTotalText =
    hasReturns && receipt.netTotalDisplay
      ? receipt.netTotalDisplay
      : receipt.totalDisplay;

  ctx.textAlign = "right";
  ctx.fillStyle = "#000000";
  ctx.font = `900 17px ${fontFamily}`;
  ctx.fillText(
    hasReturns ? "الإجمالي الكلي (الصافي)" : "الإجمالي الكلي",
    right,
    y
  );

  ctx.textAlign = "left";
  ctx.fillStyle = "#000000";
  ctx.font = `900 20px ${fontFamily}`;
  ctx.fillText(grandTotalText, left, y);

  y += 24;
  ctx.textAlign = "right";
  ctx.fillStyle = "#444444";
  ctx.font = `600 11.5px ${fontFamily}`;
  ctx.fillText(
    `عدد الأصناف: ${receipt.items.length}  |  إجمالي القطع: ${totalUnits}`,
    right,
    y
  );

  y += 14;
  drawSolidDivider(ctx, left, right, y, 1.8);
  y += 22;

  // تذييل بسيط جداً
  ctx.textAlign = "center";
  ctx.fillStyle = "#333333";
  ctx.font = `700 12px ${fontFamily}`;
  ctx.fillText(`شكراً لتسوقكم من ${receipt.storeName}`, centerX, y);

  return canvas;
}

export async function generateReceiptPngBlob(
  receipt: OrderReceiptData
): Promise<Blob> {
  const canvas = await renderStandardReceiptCanvas(receipt, 3);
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

/**
 * يبني ملف PDF قياسي (PDF 1.4) بدون هوامش وبدون مكتبات خارجية
 * بأبعاد ورقة الفاتورة الدقيقة وبجودة طباعة حادة للخط العربي.
 */
function buildSingleImagePdfBlob(
  jpegBytes: Uint8Array,
  imgWidth: number,
  imgHeight: number
): Blob {
  // عرض ورقة PDF قياسي 90mm (255.12pt) وارتفاع متناسب تماماً بدون أي هوامش
  const pageW = 255.12;
  const pageH = Number(((imgHeight / imgWidth) * pageW).toFixed(2));

  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  let offset = 0;

  const pushBytes = (bytes: Uint8Array) => {
    chunks.push(bytes);
    offset += bytes.length;
  };
  const pushStr = (str: string) => pushBytes(encoder.encode(str));

  // Header + binary marker (15 bytes)
  pushBytes(
    new Uint8Array([
      0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3,
      0xcf, 0xd3, 0x0a,
    ])
  );

  const offsets: number[] = [0]; // object 0

  // 1: Catalog
  offsets.push(offset);
  pushStr("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

  // 2: Pages
  offsets.push(offset);
  pushStr("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");

  // 3: Page (MediaBox = exact receipt size, zero margins)
  offsets.push(offset);
  pushStr(
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`
  );

  // 4: Image XObject (JPEG)
  offsets.push(offset);
  pushStr(
    `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${imgWidth} /Height ${imgHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`
  );
  pushBytes(jpegBytes);
  pushStr("\nendstream\nendobj\n");

  // 5: Page Content Stream (edge-to-edge)
  const contentStream = `q\n${pageW} 0 0 ${pageH} 0 0 cm\n/Im0 Do\nQ\n`;
  offsets.push(offset);
  pushStr(
    `5 0 obj\n<< /Length ${contentStream.length} >>\nstream\n${contentStream}endstream\nendobj\n`
  );

  // XRef table
  const xrefOffset = offset;
  pushStr(`xref\n0 ${offsets.length}\n`);
  pushStr("0000000000 65535 f \n");
  for (let i = 1; i < offsets.length; i++) {
    const padded = String(offsets[i]).padStart(10, "0");
    pushStr(`${padded} 00000 n \n`);
  }

  pushStr(
    `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  );

  const totalLen = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(totalLen);
  let cursor = 0;
  for (const chunk of chunks) {
    out.set(chunk, cursor);
    cursor += chunk.length;
  }

  return new Blob([out], { type: "application/pdf" });
}

export async function generateReceiptPdfBlob(
  receipt: OrderReceiptData
): Promise<Blob> {
  const canvas = await renderStandardReceiptCanvas(receipt, 3);
  const jpegBlob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("تعذر تصدير ملف PDF للفاتورة."));
      },
      "image/jpeg",
      0.96
    );
  });

  const jpegBytes = new Uint8Array(await jpegBlob.arrayBuffer());
  return buildSingleImagePdfBlob(jpegBytes, canvas.width, canvas.height);
}

export function getInvoiceFileName(
  receipt: OrderReceiptData,
  ext: "pdf" | "png" = "pdf"
): string {
  const cleanCode = receipt.orderCode.replace(/[^A-Za-z0-9]/g, "") || "order";
  const prefix = isFinalInvoice(receipt) ? "final-invoice" : "invoice";
  return `${prefix}-${cleanCode}.${ext}`;
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 2500);
}

export async function downloadInvoicePdf(receipt: OrderReceiptData): Promise<void> {
  const blob = await generateReceiptPdfBlob(receipt);
  triggerBlobDownload(blob, getInvoiceFileName(receipt, "pdf"));
}

export async function downloadInvoicePng(receipt: OrderReceiptData): Promise<void> {
  const blob = await generateReceiptPngBlob(receipt);
  triggerBlobDownload(blob, getInvoiceFileName(receipt, "png"));
}

export function canShareInvoiceFiles(): boolean {
  if (typeof navigator === "undefined" || typeof navigator.share !== "function") {
    return false;
  }
  return typeof navigator.canShare === "function";
}

export async function shareInvoiceFile(
  receipt: OrderReceiptData,
  format: "pdf" | "png" = "pdf"
): Promise<"shared" | "unsupported" | "cancelled"> {
  if (!canShareInvoiceFiles()) return "unsupported";

  const blob =
    format === "pdf"
      ? await generateReceiptPdfBlob(receipt)
      : await generateReceiptPngBlob(receipt);
  const mime = format === "pdf" ? "application/pdf" : "image/png";
  const file = new File([blob], getInvoiceFileName(receipt, format), {
    type: mime,
  });

  if (!navigator.canShare({ files: [file] })) {
    return "unsupported";
  }

  try {
    await navigator.share({
      title: `فاتورة ${receipt.orderCode} - ${receipt.storeName}`,
      text: buildFinalInvoiceWhatsappText(receipt),
      files: [file],
    });
    return "shared";
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      return "cancelled";
    }
    return "unsupported";
  }
}

export async function shareInvoicePng(
  receipt: OrderReceiptData
): Promise<"shared" | "unsupported" | "cancelled"> {
  return shareInvoiceFile(receipt, "png");
}
