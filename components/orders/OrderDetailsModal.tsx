"use client";

import React, { useMemo, useState } from "react";
import {
  Calendar,
  CheckCircle2,
  Edit3,
  FileCheck2,
  FileDown,
  ImageDown,
  Loader2,
  MapPin,
  MessageCircle,
  Minus,
  Package,
  PackageCheck,
  Phone,
  Plus,
  Receipt,
  RotateCcw,
  Save,
  Trash2,
  User,
  X,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import ConfirmationModal from "@/components/ui/confirmation";
import { OrderReceiptModal } from "@/components/store/OrderReceiptModal";
import {
  buildFinalInvoiceWhatsappText,
  downloadInvoicePdf,
  downloadInvoicePng,
  type OrderReceiptData,
} from "@/lib/invoice-generator";
import {
  formatCurrencyTotals,
  formatOrderTotal,
  formatPrice,
  groupTotalsByCurrency,
  isUnspecifiedCurrency,
  resolveProductCurrency,
  type PricedLineItem,
  type ProductCurrencyCode,
} from "@/lib/currency";
import { formatDisplayPhone } from "@/lib/phone";
import {
  buildOrderLineKey,
  computeOptionUnitPrice,
  formatSelectedOptionsLabel,
  getDefaultSelectedOptions,
  type ProductOptionGroup,
  type SelectedOptionsMap,
} from "@/lib/product-options";

export interface OrderItem {
  line_key?: string;
  product_id?: string;
  product_code?: string | null;
  id?: string;
  name: string;
  selected_options?: SelectedOptionsMap | null;
  options_label?: string | null;
  price: number;
  compare_at_price?: number | null;
  currency?: string;
  quantity: number;
  line_total?: number;
}

export interface OrderReturnRecord {
  id: string;
  items: OrderItem[];
  total: number;
  restocked: boolean;
  reason: string | null;
  createdAt: string;
}

export interface OrderRecord {
  id: string;
  code: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  total: number;
  status: "new" | "processing" | "completed" | "cancelled";
  stockDeducted: boolean;
  items: OrderItem[];
  returns: OrderReturnRecord[];
  createdAt: string;
}

export interface CatalogProductOption {
  id: string;
  product_code?: string;
  name: string;
  price: number;
  compare_at_price?: number | null;
  currency: ProductCurrencyCode;
  stock: number;
  options?: ProductOptionGroup[];
}

export const ORDER_STATUS_META: Record<
  OrderRecord["status"],
  { label: string; badge: string }
> = {
  new: { label: "جديد", badge: "bg-blue-50 text-blue-700 border-blue-100" },
  processing: {
    label: "قيد التجهيز",
    badge: "bg-amber-50 text-amber-700 border-amber-100",
  },
  completed: {
    label: "مكتمل",
    badge: "bg-emerald-50 text-emerald-700 border-emerald-100",
  },
  cancelled: {
    label: "ملغي",
    badge: "bg-rose-50 text-rose-700 border-rose-100",
  },
};

function getItemProductId(item: OrderItem): string {
  return item.product_id || item.id || "";
}

function getItemLineKey(item: OrderItem): string {
  const explicit = item.line_key?.trim();
  if (explicit) return explicit;
  const pid = getItemProductId(item);
  return pid ? buildOrderLineKey(pid, item.selected_options) : "";
}

export interface StoreInvoiceBranding {
  storeName: string;
  storeCategory?: string;
  storeSlug?: string | null;
  storeLogoUrl?: string | null;
  storeThemeColor?: string | null;
  storeWhatsapp?: string | null;
  storeCity?: string | null;
  storeCurrency: string;
  storeTimezone: string;
  isVerifiedStore?: boolean;
}

export function buildOrderInvoiceData(
  order: OrderRecord,
  branding: StoreInvoiceBranding,
  catalogProducts: CatalogProductOption[] = [],
  issuedAt?: string
): OrderReceiptData {
  const catalogById: Record<string, CatalogProductOption> = {};
  for (const p of catalogProducts) {
    catalogById[p.id] = p;
  }

  const returnedQtyByLineKey: Record<string, number> = {};
  for (const ret of order.returns) {
    for (const item of ret.items) {
      const lkey = getItemLineKey(item);
      if (lkey) {
        returnedQtyByLineKey[lkey] =
          (returnedQtyByLineKey[lkey] || 0) + Number(item.quantity || 0);
      }
    }
  }

  let returnedTotalDisplay: string | null = null;
  let netTotalDisplay: string | null = null;

  if (order.returns.length > 0) {
    if (!isUnspecifiedCurrency(branding.storeCurrency)) {
      const returnedSum = order.returns.reduce(
        (acc, r) => acc + Number(r.total || 0),
        0
      );
      returnedTotalDisplay = formatPrice(returnedSum, branding.storeCurrency);
      netTotalDisplay = formatPrice(
        Math.max(0, order.total - returnedSum),
        branding.storeCurrency
      );
    } else {
      const allRetItems: PricedLineItem[] = [];
      for (const ret of order.returns) {
        allRetItems.push(...(ret.items as PricedLineItem[]));
      }
      returnedTotalDisplay = formatCurrencyTotals(
        groupTotalsByCurrency(allRetItems, "UNSPECIFIED"),
        "YER"
      );

      const netMap: Partial<Record<ProductCurrencyCode, number>> = {};
      for (const item of order.items) {
        const curr = resolveProductCurrency("UNSPECIFIED", item.currency);
        const line =
          item.line_total ?? Number(item.price || 0) * Number(item.quantity || 0);
        netMap[curr] = (netMap[curr] || 0) + line;
      }
      for (const ret of order.returns) {
        for (const item of ret.items) {
          const curr = resolveProductCurrency("UNSPECIFIED", item.currency);
          const line =
            item.line_total ??
            Number(item.price || 0) * Number(item.quantity || 0);
          netMap[curr] = Math.max(0, (netMap[curr] || 0) - line);
        }
      }
      const totals = (["YER", "SAR", "USD"] as ProductCurrencyCode[])
        .filter((c) => (netMap[c] || 0) > 0)
        .map((c) => ({ currency: c, amount: netMap[c] || 0 }));
      netTotalDisplay = formatCurrencyTotals(totals, "YER");
    }
  }

  const discountLines: PricedLineItem[] = [];
  const beforeDiscountLines: PricedLineItem[] = [];

  const receiptItems = order.items.map((item) => {
    const pid = getItemProductId(item);
    const lkey = getItemLineKey(item);
    const catalogProd = pid ? catalogById[pid] : undefined;
    const itemCurr = resolveProductCurrency(branding.storeCurrency, item.currency);
    const unitPrice = Number(item.price || 0);
    const qty = Number(item.quantity || 1);
    const lineTotal =
      item.line_total !== undefined && item.line_total !== null
        ? Number(item.line_total)
        : unitPrice * qty;

    // حساب الخصم حسب العروض إذا كان سعر المقارنة أكبر من السعر الفعلي
    let savingsPerUnit = 0;
    if (
      item.compare_at_price !== null &&
      item.compare_at_price !== undefined &&
      Number(item.compare_at_price) > unitPrice
    ) {
      savingsPerUnit = Number(item.compare_at_price) - unitPrice;
    } else if (
      catalogProd?.compare_at_price !== null &&
      catalogProd?.compare_at_price !== undefined &&
      catalogProd.compare_at_price > catalogProd.price
    ) {
      savingsPerUnit = catalogProd.compare_at_price - catalogProd.price;
    }

    if (savingsPerUnit > 0) {
      discountLines.push({
        price: savingsPerUnit,
        quantity: qty,
        currency: itemCurr,
      });
    }
    beforeDiscountLines.push({
      price: unitPrice + savingsPerUnit,
      quantity: qty,
      currency: itemCurr,
    });

    return {
      productCode: item.product_code || catalogProd?.product_code || null,
      name: item.name,
      optionsLabel: item.options_label ?? null,
      quantity: qty,
      returnedQuantity: lkey ? returnedQtyByLineKey[lkey] || 0 : 0,
      price: unitPrice,
      compareAtPrice: savingsPerUnit > 0 ? unitPrice + savingsPerUnit : null,
      currency: itemCurr,
      lineTotal,
    };
  });

  const discountDisplay =
    discountLines.length > 0
      ? formatCurrencyTotals(
          groupTotalsByCurrency(discountLines, branding.storeCurrency),
          branding.storeCurrency
        )
      : null;

  const subtotalBeforeDiscountDisplay =
    discountLines.length > 0
      ? formatCurrencyTotals(
          groupTotalsByCurrency(beforeDiscountLines, branding.storeCurrency),
          branding.storeCurrency
        )
      : null;

  const cleanStoreWa = String(branding.storeWhatsapp || "").replace(/\D/g, "");

  return {
    orderCode: order.code,
    createdAt: order.createdAt,
    issuedAt,
    variant: order.status === "completed" ? "final_invoice" : "customer_receipt",
    orderStatus: order.status,
    storeName: branding.storeName,
    storeCategory: branding.storeCategory || "متجر إلكتروني",
    storeSlug: branding.storeSlug ?? null,
    storeLogoUrl: branding.storeLogoUrl ?? null,
    storeThemeColor: branding.storeThemeColor ?? null,
    storeWhatsapp: cleanStoreWa ? formatDisplayPhone(cleanStoreWa) : null,
    storeCity: branding.storeCity ?? null,
    storeTimezone: branding.storeTimezone || "Asia/Aden",
    isVerifiedStore: Boolean(branding.isVerifiedStore),
    customerName: order.customerName,
    customerPhoneDisplay: formatDisplayPhone(order.customerPhone),
    customerPhoneRaw: order.customerPhone,
    customerAddress: order.customerAddress,
    items: receiptItems,
    subtotalBeforeDiscountDisplay,
    discountDisplay,
    totalDisplay: formatOrderTotal(order, branding.storeCurrency),
    returnedTotalDisplay,
    netTotalDisplay,
  };
}

interface OrderDetailsModalProps {
  order: OrderRecord | null;
  catalogProducts: CatalogProductOption[];
  storeName: string;
  storeCategory?: string;
  storeSlug?: string | null;
  storeLogoUrl?: string | null;
  storeThemeColor?: string | null;
  storeWhatsapp?: string | null;
  storeCity?: string | null;
  isVerifiedStore?: boolean;
  storeCurrency: string;
  storeTimezone: string;
  isBusy: boolean;
  error?: string;
  onClose: () => void;
  onTransition: (orderId: string, newStatus: "processing" | "completed") => void;
  onRequestCancel: (order: OrderRecord) => void;
  onSaveItems: (
    orderId: string,
    items: Array<{
      line_key?: string;
      product_id: string;
      quantity: number;
      selected_options?: SelectedOptionsMap;
    }>
  ) => Promise<boolean>;
  onCreateReturn: (
    orderId: string,
    payload: {
      items: Array<{ line_key?: string; product_id: string; quantity: number }>;
      restock: boolean;
      reason: string;
    }
  ) => Promise<boolean>;
}

type ModalMode = "view" | "edit" | "return";

interface DraftItem {
  line_key: string;
  product_id: string;
  product_code?: string;
  name: string;
  selected_options?: SelectedOptionsMap;
  options_label?: string | null;
  price: number;
  currency: ProductCurrencyCode;
  quantity: number;
}

function OrderDetailsModalBody({
  order,
  catalogProducts,
  storeName,
  storeCategory,
  storeSlug,
  storeLogoUrl,
  storeThemeColor,
  storeWhatsapp,
  storeCity,
  isVerifiedStore,
  storeCurrency,
  storeTimezone,
  isBusy,
  error,
  onClose,
  onTransition,
  onRequestCancel,
  onSaveItems,
  onCreateReturn,
}: Omit<OrderDetailsModalProps, "order"> & { order: OrderRecord }) {
  const [mode, setMode] = useState<ModalMode>("view");
  const [localError, setLocalError] = useState("");
  const [justCompleted, setJustCompleted] = useState(false);
  const [previewInvoice, setPreviewInvoice] = useState<OrderReceiptData | null>(
    null
  );
  const [exportingFormat, setExportingFormat] = useState<"pdf" | "png" | null>(
    null
  );
  const [invoiceNotice, setInvoiceNotice] = useState("");
  const [confirmAction, setConfirmAction] = useState<
    | null
    | {
        title: string;
        description: string;
        confirmText: string;
        variant: "success" | "warning" | "info" | "danger";
        run: () => void;
      }
  >(null);

  // حالة وضع تعديل الأصناف
  const [draftItems, setDraftItems] = useState<DraftItem[]>([]);
  const [addProductId, setAddProductId] = useState<string>("");
  const [addProductOptions, setAddProductOptions] =
    useState<SelectedOptionsMap>({});

  // حالة وضع الإرجاع للطلبات المكتملة
  const [returnQuantities, setReturnQuantities] = useState<Record<string, number>>(
    {}
  );
  const [restockReturned, setRestockReturned] = useState(true);
  const [returnReason, setReturnReason] = useState("");

  const meta = ORDER_STATUS_META[order.status];
  const cleanPhone = order.customerPhone.replace(/\D/g, "");
  const canModify = order.status === "new" || order.status === "processing";
  const orderTotalDisplay = formatOrderTotal(order, storeCurrency);

  const catalogCodeMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const p of catalogProducts) {
      if (p.product_code) map[p.id] = p.product_code;
    }
    return map;
  }, [catalogProducts]);

  const buildCurrentInvoice = () =>
    buildOrderInvoiceData(
      order,
      {
        storeName,
        storeCategory,
        storeSlug,
        storeLogoUrl,
        storeThemeColor,
        storeWhatsapp,
        storeCity,
        storeCurrency,
        storeTimezone,
        isVerifiedStore,
      },
      catalogProducts,
      new Date().toISOString()
    );

  const handleOpenInvoicePreview = () => {
    setInvoiceNotice("");
    setPreviewInvoice(buildCurrentInvoice());
  };

  const handleQuickExportInvoice = async (format: "pdf" | "png") => {
    setExportingFormat(format);
    setInvoiceNotice("");
    setLocalError("");
    try {
      const invoice = buildCurrentInvoice();
      if (format === "pdf") {
        await downloadInvoicePdf(invoice);
        setInvoiceNotice(
          "تم تحميل الفاتورة النهائية بصيغة PDF بنجاح — يمكنك إرسالها للعميل مباشرة."
        );
      } else {
        await downloadInvoicePng(invoice);
        setInvoiceNotice(
          "تم حفظ الفاتورة النهائية كصورة PNG بنجاح — يمكنك إرسالها للعميل مباشرة."
        );
      }
    } catch {
      setLocalError("تعذر تصدير الفاتورة النهائية، حاول مرة أخرى.");
    } finally {
      setExportingFormat(null);
    }
  };

  const customerWhatsappMessage = (() => {
    if (order.status === "new") {
      return `مرحباً ${order.customerName}، تم استلام طلبك رقم ${order.code} من متجر ${storeName} (الإجمالي: ${orderTotalDisplay}) بنجاح، ونود التنسيق معك بخصوص تجهيزه وتوصيله.`;
    }
    if (order.status === "processing") {
      return `مرحباً ${order.customerName}، نحيطك علماً بأن طلبك رقم ${order.code} من متجر ${storeName} قيد التجهيز حالياً وسنبلغك فور جاهزيته للتوصيل.`;
    }
    if (order.status === "completed") {
      return buildFinalInvoiceWhatsappText(
        buildOrderInvoiceData(
          order,
          {
            storeName,
            storeCategory,
            storeSlug,
            storeLogoUrl,
            storeThemeColor,
            storeWhatsapp,
            storeCity,
            storeCurrency,
            storeTimezone,
            isVerifiedStore,
          },
          catalogProducts
        )
      );
    }
    return `مرحباً ${order.customerName}، بخصوص طلبك رقم ${order.code} من متجر ${storeName}.`;
  })();

  const returnedQtyByLineKey = useMemo(() => {
    const map: Record<string, number> = {};
    for (const ret of order.returns) {
      for (const item of ret.items) {
        const lkey = getItemLineKey(item);
        if (lkey) {
          map[lkey] = (map[lkey] || 0) + Number(item.quantity || 0);
        }
      }
    }
    return map;
  }, [order.returns]);

  const remainingReturnableItems = useMemo(() => {
    return order.items
      .map((item) => {
        const pid = getItemProductId(item);
        const lkey = getItemLineKey(item);
        const alreadyReturned = lkey ? returnedQtyByLineKey[lkey] || 0 : 0;
        const remaining = Math.max(
          0,
          Number(item.quantity || 0) - alreadyReturned
        );
        return {
          ...item,
          line_key: lkey,
          product_id: pid,
          alreadyReturned,
          remaining,
        };
      })
      .filter((i) => i.line_key && i.product_id && i.remaining > 0);
  }, [order.items, returnedQtyByLineKey]);

  const canReturn =
    order.status === "completed" && remainingReturnableItems.length > 0;

  const totalUnitsCount = useMemo(
    () => order.items.reduce((sum, item) => sum + Number(item.quantity || 0), 0),
    [order.items]
  );

  // إجمالي المرتجعات السابقة
  const totalReturnedDisplay = useMemo(() => {
    if (order.returns.length === 0) return null;

    if (!isUnspecifiedCurrency(storeCurrency)) {
      const sum = order.returns.reduce(
        (acc, r) => acc + Number(r.total || 0),
        0
      );
      return formatPrice(sum, storeCurrency);
    }

    const allRetItems: PricedLineItem[] = [];
    for (const ret of order.returns) {
      allRetItems.push(...(ret.items as PricedLineItem[]));
    }
    return formatCurrencyTotals(
      groupTotalsByCurrency(allRetItems, "UNSPECIFIED"),
      "YER"
    );
  }, [order.returns, storeCurrency]);

  // صافي الطلب بعد الإرجاعات
  const netOrderDisplay = useMemo(() => {
    if (order.returns.length === 0) return null;

    if (!isUnspecifiedCurrency(storeCurrency)) {
      const returnedSum = order.returns.reduce(
        (sum, r) => sum + Number(r.total || 0),
        0
      );
      return formatPrice(Math.max(0, order.total - returnedSum), storeCurrency);
    }

    const netMap: Partial<Record<ProductCurrencyCode, number>> = {};
    for (const item of order.items) {
      const curr = resolveProductCurrency("UNSPECIFIED", item.currency);
      const line =
        item.line_total ?? Number(item.price || 0) * Number(item.quantity || 0);
      netMap[curr] = (netMap[curr] || 0) + line;
    }
    for (const ret of order.returns) {
      for (const item of ret.items) {
        const curr = resolveProductCurrency("UNSPECIFIED", item.currency);
        const line =
          item.line_total ?? Number(item.price || 0) * Number(item.quantity || 0);
        netMap[curr] = Math.max(0, (netMap[curr] || 0) - line);
      }
    }
    const totals = (["YER", "SAR", "USD"] as ProductCurrencyCode[])
      .filter((c) => (netMap[c] || 0) > 0)
      .map((c) => ({ currency: c, amount: netMap[c] || 0 }));

    return formatCurrencyTotals(totals, "YER");
  }, [order, storeCurrency]);

  const formatDate = (iso: string) => {
    try {
      return new Intl.DateTimeFormat("ar-YE", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: storeTimezone || "Asia/Aden",
      }).format(new Date(iso));
    } catch {
      return new Date(iso).toLocaleString("ar");
    }
  };

  const enterEditMode = () => {
    setLocalError("");
    setDraftItems(
      order.items
        .map((item) => {
          const pid = getItemProductId(item);
          const lkey = getItemLineKey(item);
          return {
            line_key: lkey,
            product_id: pid,
            product_code: item.product_code || (pid ? catalogCodeMap[pid] : "") || "",
            name: item.name,
            selected_options: item.selected_options || undefined,
            options_label: item.options_label || null,
            price: Number(item.price || 0),
            currency: resolveProductCurrency(storeCurrency, item.currency),
            quantity: Number(item.quantity || 1),
          };
        })
        .filter((item) => item.product_id && item.line_key)
    );
    setAddProductId("");
    setAddProductOptions({});
    setMode("edit");
  };

  const enterReturnMode = () => {
    setLocalError("");
    const init: Record<string, number> = {};
    for (const item of remainingReturnableItems) {
      init[item.line_key] = 0;
    }
    setReturnQuantities(init);
    setRestockReturned(true);
    setReturnReason("");
    setMode("return");
  };

  const changeDraftQty = (lineKey: string, delta: number) => {
    setLocalError("");
    setDraftItems((prev) =>
      prev.map((item) =>
        item.line_key === lineKey
          ? { ...item, quantity: Math.max(1, item.quantity + delta) }
          : item
      )
    );
  };

  const removeDraftItem = (lineKey: string) => {
    if (draftItems.length <= 1) {
      setLocalError(
        "لا يمكن حذف الصنف الأخير. إذا أردت إلغاء الطلب بالكامل، استخدم زر «إلغاء الطلب»."
      );
      return;
    }
    setLocalError("");
    setDraftItems((prev) => prev.filter((item) => item.line_key !== lineKey));
  };

  const selectedCatalogProduct = useMemo(
    () => catalogProducts.find((p) => p.id === addProductId) || null,
    [catalogProducts, addProductId]
  );

  const handleSelectAddProduct = (nextId: string) => {
    setAddProductId(nextId);
    setLocalError("");
    const prod = catalogProducts.find((p) => p.id === nextId);
    if (prod?.options && prod.options.length > 0) {
      setAddProductOptions(getDefaultSelectedOptions(prod.options));
    } else {
      setAddProductOptions({});
    }
  };

  const handleAddProductToDraft = () => {
    if (!addProductId) return;
    const prod = catalogProducts.find((p) => p.id === addProductId);
    if (!prod) return;

    const prodOptions = prod.options || [];
    if (prodOptions.length > 0) {
      const missing = prodOptions.find((g) => !addProductOptions[g.name]?.trim());
      if (missing) {
        setLocalError(`يرجى اختيار "${missing.name}" قبل إضافة المنتج للطلب.`);
        return;
      }
    }

    const cleanOpts: SelectedOptionsMap | undefined =
      prodOptions.length > 0 ? { ...addProductOptions } : undefined;
    const lkey = buildOrderLineKey(prod.id, cleanOpts);
    const optLabel = cleanOpts
      ? formatSelectedOptionsLabel(cleanOpts, prodOptions)
      : null;
    const unitPrice = computeOptionUnitPrice(prod.price, prodOptions, cleanOpts);

    setLocalError("");
    setDraftItems((prev) => {
      const existing = prev.find((i) => i.line_key === lkey);
      if (existing) {
        return prev.map((i) =>
          i.line_key === lkey ? { ...i, quantity: i.quantity + 1 } : i
        );
      }
      return [
        ...prev,
        {
          line_key: lkey,
          product_id: prod.id,
          product_code: prod.product_code || "",
          name: prod.name,
          selected_options: cleanOpts,
          options_label: optLabel,
          price: unitPrice,
          currency: resolveProductCurrency(storeCurrency, prod.currency),
          quantity: 1,
        },
      ];
    });
    setAddProductId("");
    setAddProductOptions({});
  };

  const draftTotalDisplay = useMemo(() => {
    const grouped = groupTotalsByCurrency(
      draftItems.map((i) => ({
        price: i.price,
        quantity: i.quantity,
        currency: i.currency,
      })),
      storeCurrency
    );
    return formatCurrencyTotals(grouped, storeCurrency);
  }, [draftItems, storeCurrency]);

  const draftUnitsCount = useMemo(
    () => draftItems.reduce((sum, item) => sum + item.quantity, 0),
    [draftItems]
  );

  const handleConfirmSaveItems = async () => {
    if (draftItems.length === 0) {
      setLocalError("يجب أن يحتوي الطلب على صنف واحد على الأقل.");
      return;
    }
    setLocalError("");
    const ok = await onSaveItems(
      order.id,
      draftItems.map((i) => ({
        line_key: i.line_key,
        product_id: i.product_id,
        quantity: i.quantity,
        ...(i.selected_options && Object.keys(i.selected_options).length > 0
          ? { selected_options: i.selected_options }
          : {}),
      }))
    );
    if (ok) {
      setMode("view");
    }
  };

  const selectedReturnItems = useMemo(() => {
    return remainingReturnableItems
      .filter((i) => (returnQuantities[i.line_key] || 0) > 0)
      .map((i) => ({
        line_key: i.line_key,
        product_id: i.product_id,
        name: i.name,
        price: Number(i.price || 0),
        currency: resolveProductCurrency(storeCurrency, i.currency),
        quantity: returnQuantities[i.line_key] || 0,
      }));
  }, [remainingReturnableItems, returnQuantities, storeCurrency]);

  const returnTotalDisplay = useMemo(() => {
    const grouped = groupTotalsByCurrency(
      selectedReturnItems.map((i) => ({
        price: i.price,
        quantity: i.quantity,
        currency: i.currency,
      })),
      storeCurrency
    );
    return formatCurrencyTotals(grouped, storeCurrency);
  }, [selectedReturnItems, storeCurrency]);

  const handleSelectReturnAll = () => {
    const next: Record<string, number> = {};
    for (const item of remainingReturnableItems) {
      next[item.line_key] = item.remaining;
    }
    setReturnQuantities(next);
  };

  const handleConfirmReturn = async () => {
    if (selectedReturnItems.length === 0) {
      setLocalError("يرجى تحديد كمية الإرجاع لصنف واحد على الأقل.");
      return;
    }
    setLocalError("");
    const ok = await onCreateReturn(order.id, {
      items: selectedReturnItems.map((i) => ({
        line_key: i.line_key,
        product_id: i.product_id,
        quantity: i.quantity,
      })),
      restock: restockReturned,
      reason: returnReason.trim(),
    });
    if (ok) {
      setMode("view");
    }
  };

  const displayError = localError || error;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
      <div
        className="w-full max-w-4xl rounded-3xl bg-white shadow-2xl text-right max-h-[92vh] flex flex-col overflow-hidden"
        dir="rtl"
      >
        {/* رأس المودال */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-6 py-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-xl font-black text-slate-900">
                تفاصيل الطلب {order.code}
              </h2>
              <span
                className={`rounded-full border px-3 py-0.5 text-xs font-bold ${meta.badge}`}
              >
                {meta.label}
              </span>
              {order.returns.length > 0 && (
                <span className="rounded-full border border-purple-100 bg-purple-50 px-2.5 py-0.5 text-xs font-bold text-purple-700">
                  {remainingReturnableItems.length === 0
                    ? "مرتجع بالكامل"
                    : "مرتجع جزئي"}
                </span>
              )}
            </div>
            <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-400">
              <Calendar size={13} />
              <span>{formatDate(order.createdAt)}</span>
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isBusy}
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
            aria-label="إغلاق"
          >
            <X size={20} />
          </button>
        </div>

        {/* جسم المودال المقسّم إلى جانبين (الأيمن: العميل والمحتوى | الأيسر: الإجمالي والإجراءات) */}
        <div className="flex-1 overflow-y-auto p-6">
          {justCompleted && order.status === "completed" && (
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/90 px-4 py-3.5">
              <div className="flex items-center gap-2.5 text-emerald-900">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-emerald-600 text-white">
                  <FileCheck2 size={18} />
                </span>
                <div>
                  <p className="text-sm font-black">
                    تم إكمال الطلب بنجاح — الفاتورة النهائية جاهزة!
                  </p>
                  <p className="text-xs text-emerald-700">
                    يمكنك معاينة الفاتورة النهائية أو تحميلها كصورة وإرسالها مباشرة للعميل.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  onClick={handleOpenInvoicePreview}
                >
                  <Receipt size={14} />
                  معاينة وإرسال الفاتورة
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={exportingFormat !== null}
                  onClick={() => handleQuickExportInvoice("pdf")}
                  className="border-emerald-300 bg-white text-emerald-800 hover:bg-emerald-50"
                >
                  {exportingFormat === "pdf" ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <FileDown size={14} />
                  )}
                  تحميل PDF
                </Button>
              </div>
            </div>
          )}

          <div className="grid gap-6 lg:grid-cols-[1.45fr_0.95fr] lg:items-start">
            {/* الجانب الأيمن: تفاصيل العميل + محتوى الطلب */}
            <div className="space-y-5">
              {/* تفاصيل العميل */}
              <div className="rounded-2xl border border-slate-100 bg-slate-50/80 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1.5 text-sm">
                    <p className="text-xs font-bold text-slate-400">
                      بيانات العميل
                    </p>
                    <p className="flex items-center gap-2 font-black text-slate-900">
                      <User size={15} className="text-emerald-600" />
                      <span>{order.customerName}</span>
                    </p>
                    <p className="flex items-center gap-2 text-xs text-slate-600">
                      <Phone size={14} className="text-slate-400" />
                      <span dir="ltr">
                        {formatDisplayPhone(order.customerPhone)}
                      </span>
                    </p>
                    {order.customerAddress && (
                      <p className="flex items-start gap-2 text-xs text-slate-600">
                        <MapPin
                          size={14}
                          className="mt-0.5 shrink-0 text-slate-400"
                        />
                        <span>{order.customerAddress}</span>
                      </p>
                    )}
                  </div>

                  {cleanPhone && (
                    <a
                      target="_blank"
                      rel="noreferrer"
                      href={`https://wa.me/${cleanPhone}?text=${encodeURIComponent(
                        customerWhatsappMessage
                      )}`}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-black text-emerald-700 hover:bg-emerald-100 transition"
                    >
                      <MessageCircle size={15} />
                      تواصل عبر واتساب
                    </a>
                  )}
                </div>
              </div>

              {/* محتوى الطلب — وضع العرض */}
              {mode === "view" && (
                <>
                  <div className="overflow-hidden rounded-2xl border border-slate-100">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-4 py-3">
                      <span className="flex items-center gap-2 text-xs font-black text-slate-700">
                        <Package size={15} className="text-emerald-600" />
                        محتوى الطلب ({order.items.length}{" "}
                        {order.items.length === 1 ? "صنف" : "أصناف"})
                      </span>

                      {canModify && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={enterEditMode}
                          className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-2.5 py-1 text-xs font-bold text-blue-700 hover:bg-blue-100 cursor-pointer"
                        >
                          <Edit3 size={13} />
                          تعديل الأصناف
                        </button>
                      )}
                    </div>

                    {order.items.length > 0 ? (
                      <div className="divide-y divide-slate-100">
                        {order.items.map((item, idx) => {
                          const pid = getItemProductId(item);
                          const lkey = getItemLineKey(item);
                          const prodCode =
                            item.product_code ||
                            (pid ? catalogCodeMap[pid] : "") ||
                            "";
                          const returnedCount = lkey
                            ? returnedQtyByLineKey[lkey] || 0
                            : 0;
                          const itemCurrency = resolveProductCurrency(
                            storeCurrency,
                            item.currency
                          );
                          const lineTotal =
                            item.line_total ??
                            Number(item.price) * Number(item.quantity);

                          return (
                            <div
                              key={`${order.id}-item-${lkey || idx}`}
                              className="flex items-center justify-between gap-3 px-4 py-3 text-sm"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  {prodCode && (
                                    <span
                                      dir="ltr"
                                      className="rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-black text-slate-700"
                                    >
                                      {prodCode}
                                    </span>
                                  )}
                                  <p className="font-bold text-slate-800">
                                    {item.name}
                                  </p>
                                  {returnedCount > 0 && (
                                    <span className="rounded-full bg-purple-50 px-2 py-0.5 text-[11px] font-bold text-purple-700">
                                      أُرجع {returnedCount}
                                    </span>
                                  )}
                                </div>
                                {item.options_label && (
                                  <p className="mt-1 inline-block rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600">
                                    {item.options_label}
                                  </p>
                                )}
                                <p className="mt-0.5 text-xs text-slate-400">
                                  {formatPrice(item.price, itemCurrency)} ×{" "}
                                  {item.quantity}
                                </p>
                              </div>
                              <b className="shrink-0 text-sm text-slate-900">
                                {formatPrice(lineTotal, itemCurrency)}
                              </b>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="p-6 text-center text-xs text-slate-400">
                        لا توجد أصناف مسجلة في هذا الطلب.
                      </p>
                    )}
                  </div>

                  {/* سجل المرتجعات */}
                  {order.returns.length > 0 && (
                    <div className="overflow-hidden rounded-2xl border border-purple-100 bg-purple-50/30">
                      <div className="border-b border-purple-100 px-4 py-2.5 text-xs font-black text-purple-800">
                        سجل المرتجعات ({order.returns.length})
                      </div>
                      <div className="divide-y divide-purple-100/70">
                        {order.returns.map((ret) => {
                          const retDisplay = isUnspecifiedCurrency(storeCurrency)
                            ? formatCurrencyTotals(
                                groupTotalsByCurrency(
                                  ret.items as PricedLineItem[],
                                  "UNSPECIFIED"
                                ),
                                "YER"
                              )
                            : formatPrice(ret.total, storeCurrency);

                          return (
                            <div
                              key={ret.id}
                              className="px-4 py-3 text-xs space-y-1"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-bold text-slate-700">
                                  {formatDate(ret.createdAt)} ·{" "}
                                  {ret.restocked
                                    ? "أُعيد للمخزون"
                                    : "تالف (لم يُعد للمخزون)"}
                                </span>
                                <b className="text-purple-700">- {retDisplay}</b>
                              </div>
                              <p className="text-slate-600">
                                {ret.items
                                  .map((i) =>
                                    i.options_label
                                      ? `${i.name} (${i.options_label}) × ${i.quantity}`
                                      : `${i.name} × ${i.quantity}`
                                  )
                                  .join(" ، ")}
                              </p>
                              {ret.reason && (
                                <p className="text-slate-500">
                                  السبب: {ret.reason}
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* محتوى الطلب — وضع التعديل */}
              {mode === "edit" && (
                <div className="overflow-hidden rounded-2xl border-2 border-blue-200 bg-white">
                  <div className="border-b border-blue-100 bg-blue-50/70 px-4 py-3">
                    <p className="text-sm font-black text-blue-900">
                      تعديل أصناف الطلب {order.code}
                    </p>
                    <p className="mt-0.5 text-xs text-blue-700">
                      {order.status === "processing"
                        ? "الطلب قيد التجهيز: سيتم خصم الزيادة من المخزون أو إرجاع النقصان للمخزون تلقائياً عند الحفظ."
                        : "الطلب جديد: يمكنك إضافة أو تعديل أو حذف الأصناف وإعادة حساب الإجمالي قبل التجهيز."}
                    </p>
                  </div>

                  <div className="divide-y divide-slate-100">
                    {draftItems.map((item) => (
                      <div
                        key={item.line_key}
                        className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {item.product_code && (
                              <span
                                dir="ltr"
                                className="rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-black text-slate-700"
                              >
                                {item.product_code}
                              </span>
                            )}
                            <p className="font-bold text-slate-800">
                              {item.name}
                            </p>
                          </div>
                          {item.options_label && (
                            <p className="mt-0.5 text-[11px] font-bold text-slate-500">
                              {item.options_label}
                            </p>
                          )}
                          <p className="text-xs text-slate-400">
                            {formatPrice(item.price, item.currency)} للقطعة
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                          <div className="flex items-center gap-2 rounded-xl bg-slate-100 p-1">
                            <button
                              type="button"
                              onClick={() => changeDraftQty(item.line_key, -1)}
                              className="grid h-7 w-7 place-items-center rounded-lg bg-white hover:bg-slate-50 cursor-pointer"
                            >
                              <Minus size={14} />
                            </button>
                            <b className="min-w-6 text-center text-sm">
                              {item.quantity}
                            </b>
                            <button
                              type="button"
                              onClick={() => changeDraftQty(item.line_key, 1)}
                              className="grid h-7 w-7 place-items-center rounded-lg bg-white hover:bg-slate-50 cursor-pointer"
                            >
                              <Plus size={14} />
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() => removeDraftItem(item.line_key)}
                            className="rounded-lg bg-rose-50 p-2 text-rose-600 hover:bg-rose-100 cursor-pointer"
                            title="حذف الصنف"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="border-t border-slate-100 bg-slate-50 p-4 space-y-2.5">
                    <p className="text-xs font-bold text-slate-600">
                      إضافة منتج من الكتالوج
                    </p>
                    <div className="flex gap-2">
                      <select
                        value={addProductId}
                        onChange={(e) => handleSelectAddProduct(e.target.value)}
                        className="h-10 flex-1 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold outline-emerald-500"
                      >
                        <option value="">اختر منتجاً لإضافته...</option>
                        {catalogProducts.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.product_code ? `[${p.product_code}] ` : ""}
                            {p.name} —{" "}
                            {formatPrice(
                              p.price,
                              resolveProductCurrency(storeCurrency, p.currency)
                            )}{" "}
                            (المخزون: {p.stock})
                          </option>
                        ))}
                      </select>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={!addProductId}
                        onClick={handleAddProductToDraft}
                      >
                        <Plus size={15} /> إضافة
                      </Button>
                    </div>

                    {selectedCatalogProduct?.options &&
                      selectedCatalogProduct.options.length > 0 && (
                        <div className="grid gap-2 pt-1 sm:grid-cols-2">
                          {selectedCatalogProduct.options.map((group) => (
                            <div key={group.name}>
                              <label className="mb-1 block text-[11px] font-bold text-slate-600">
                                {group.name}
                              </label>
                              <select
                                value={addProductOptions[group.name] || ""}
                                onChange={(e) =>
                                  setAddProductOptions((prev) => ({
                                    ...prev,
                                    [group.name]: e.target.value,
                                  }))
                                }
                                className="h-9 w-full rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-bold outline-emerald-500"
                              >
                                <option value="">اختر {group.name}...</option>
                                {group.values.map((val) => (
                                  <option
                                    key={val.label}
                                    value={val.label}
                                    disabled={!val.available}
                                  >
                                    {val.label}
                                    {!val.available
                                      ? " (منتهي)"
                                      : val.price_delta > 0
                                      ? ` (+${formatPrice(
                                          val.price_delta,
                                          resolveProductCurrency(
                                            storeCurrency,
                                            selectedCatalogProduct.currency
                                          )
                                        )})`
                                      : ""}
                                  </option>
                                ))}
                              </select>
                            </div>
                          ))}
                        </div>
                      )}
                  </div>
                </div>
              )}

              {/* محتوى الطلب — وضع الإرجاع */}
              {mode === "return" && (
                <div className="overflow-hidden rounded-2xl border-2 border-purple-200 bg-white">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-purple-100 bg-purple-50/70 px-4 py-3">
                    <div>
                      <p className="text-sm font-black text-purple-900">
                        تسجيل إرجاع أصناف — طلب {order.code}
                      </p>
                      <p className="mt-0.5 text-xs text-purple-700">
                        حدد الكميات المُرجَعة من كل صنف لتحديث المخزون وصافي المبيعات.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleSelectReturnAll}
                      className="rounded-lg bg-purple-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-purple-700 cursor-pointer"
                    >
                      تحديد الكل
                    </button>
                  </div>

                  <div className="divide-y divide-slate-100">
                    {remainingReturnableItems.map((item) => {
                      const qty = returnQuantities[item.line_key] || 0;
                      const itemCurrency = resolveProductCurrency(
                        storeCurrency,
                        item.currency
                      );
                      return (
                        <div
                          key={item.line_key}
                          className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="font-bold text-slate-800">
                              {item.name}
                            </p>
                            {item.options_label && (
                              <p className="mt-0.5 text-[11px] font-bold text-slate-500">
                                {item.options_label}
                              </p>
                            )}
                            <p className="text-xs text-slate-400">
                              {formatPrice(item.price, itemCurrency)} · قابل
                              للإرجاع: <b>{item.remaining}</b>
                            </p>
                          </div>

                          <div className="flex items-center gap-2 rounded-xl bg-slate-100 p-1">
                            <button
                              type="button"
                              onClick={() =>
                                setReturnQuantities((prev) => ({
                                  ...prev,
                                  [item.line_key]: Math.max(0, qty - 1),
                                }))
                              }
                              className="grid h-7 w-7 place-items-center rounded-lg bg-white hover:bg-slate-50 cursor-pointer"
                            >
                              <Minus size={14} />
                            </button>
                            <b className="min-w-6 text-center text-sm">{qty}</b>
                            <button
                              type="button"
                              disabled={qty >= item.remaining}
                              onClick={() =>
                                setReturnQuantities((prev) => ({
                                  ...prev,
                                  [item.line_key]: Math.min(
                                    item.remaining,
                                    qty + 1
                                  ),
                                }))
                              }
                              className="grid h-7 w-7 place-items-center rounded-lg bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                            >
                              <Plus size={14} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="space-y-3 border-t border-slate-100 bg-slate-50 p-4 text-xs">
                    <label className="flex cursor-pointer items-center gap-2 font-bold text-slate-700">
                      <input
                        type="checkbox"
                        checked={restockReturned}
                        onChange={(e) => setRestockReturned(e.target.checked)}
                        className="h-4 w-4 accent-emerald-600"
                      />
                      <span>
                        إعادة الكميات المُرجَعة إلى المخزون تلقائياً (أزل التحديد إذا كان المنتج تالفاً)
                      </span>
                    </label>

                    <label className="block font-bold text-slate-700">
                      سبب الإرجاع (اختياري)
                      <input
                        type="text"
                        value={returnReason}
                        onChange={(e) => setReturnReason(e.target.value)}
                        placeholder="مثال: مقاس غير مناسب، استبدال، منتج تالف..."
                        className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-normal outline-emerald-500"
                      />
                    </label>
                  </div>
                </div>
              )}
            </div>

            {/* الجانب الأيسر: ملخص الإجمالي والإجراءات */}
            <aside className="space-y-4 lg:sticky lg:top-0">
              <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-5">
                <div className="flex items-center gap-2 border-b border-slate-200/70 pb-3">
                  <Receipt size={17} className="text-emerald-600" />
                  <h3 className="text-sm font-black text-slate-900">
                    ملخص الإجمالي
                  </h3>
                </div>

                <div className="mt-4 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between text-slate-600">
                    <span>عدد الأصناف</span>
                    <b className="text-slate-900">
                      {mode === "edit" ? draftItems.length : order.items.length}
                    </b>
                  </div>
                  <div className="flex items-center justify-between text-slate-600">
                    <span>إجمالي القطع</span>
                    <b className="text-slate-900">
                      {mode === "edit" ? draftUnitsCount : totalUnitsCount} قطعة
                    </b>
                  </div>
                  <div className="flex items-center justify-between text-slate-600">
                    <span>حالة المخزون</span>
                    <b className="text-slate-800">
                      {order.stockDeducted
                        ? "مخصوم"
                        : order.status === "new"
                        ? "لم يُخصم بعد"
                        : "مسترجع / غير مخصوم"}
                    </b>
                  </div>
                </div>

                {/* بطاقة المبلغ الإجمالي */}
                <div className="mt-4 space-y-2 rounded-2xl border border-emerald-100 bg-white p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-500">
                      {mode === "edit"
                        ? "الإجمالي بعد التعديل"
                        : netOrderDisplay
                        ? "الإجمالي الأصلي"
                        : "الإجمالي النهائي"}
                    </span>
                    <span
                      className={`text-xl font-black ${
                        mode === "edit" ? "text-blue-700" : "text-emerald-700"
                      }`}
                    >
                      {mode === "edit"
                        ? draftTotalDisplay
                        : formatOrderTotal(order, storeCurrency)}
                    </span>
                  </div>

                  {mode === "view" && totalReturnedDisplay && (
                    <div className="flex items-center justify-between border-t border-slate-100 pt-2 text-xs">
                      <span className="font-bold text-purple-700">
                        إجمالي المرتجعات
                      </span>
                      <b className="text-purple-700">
                        - {totalReturnedDisplay}
                      </b>
                    </div>
                  )}

                  {mode === "view" && netOrderDisplay && (
                    <div className="flex items-center justify-between border-t border-slate-100 pt-2 text-sm">
                      <span className="font-black text-slate-800">
                        الصافي النهائي
                      </span>
                      <b className="text-lg font-black text-purple-800">
                        {netOrderDisplay}
                      </b>
                    </div>
                  )}

                  {mode === "return" && (
                    <div className="flex items-center justify-between border-t border-purple-100 pt-2 text-sm">
                      <span className="font-black text-purple-900">
                        قيمة المرتجع المحدد
                      </span>
                      <b className="text-lg font-black text-purple-700">
                        {returnTotalDisplay}
                      </b>
                    </div>
                  )}
                </div>

                {displayError && (
                  <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-bold leading-5 text-rose-700">
                    {displayError}
                  </div>
                )}

                {/* أزرار التحكم بالحالة */}
                <div className="mt-5 space-y-2.5 border-t border-slate-200/70 pt-4">
                  {mode === "edit" ? (
                    <>
                      <Button
                        disabled={isBusy}
                        onClick={() =>
                          setConfirmAction({
                            title: "تأكيد حفظ تعديلات الطلب",
                            description:
                              "سيتم تحديث أصناف الطلب وإعادة حساب الإجمالي وتعديل المخزون تلقائياً. هل تريد المتابعة؟",
                            confirmText: "حفظ التعديلات",
                            variant: "info",
                            run: () => void handleConfirmSaveItems(),
                          })
                        }
                        className="w-full bg-blue-600 hover:bg-blue-700"
                      >
                        <Save size={16} />
                        {isBusy ? "جارٍ الحفظ..." : "حفظ تعديلات الطلب"}
                      </Button>
                      <Button
                        variant="outline"
                        disabled={isBusy}
                        onClick={() => {
                          setLocalError("");
                          setMode("view");
                        }}
                        className="w-full"
                      >
                        إلغاء التعديل
                      </Button>
                    </>
                  ) : mode === "return" ? (
                    <>
                      <Button
                        disabled={isBusy || selectedReturnItems.length === 0}
                        onClick={() =>
                          setConfirmAction({
                            title: "تأكيد تسجيل المرتجع",
                            description: restockReturned
                              ? "سيتم تسجيل المرتجع وتحديث صافي المبيعات وإرجاع الكميات المختارة إلى المخزون."
                              : "سيتم تسجيل المرتجع وتحديث صافي المبيعات بدون إرجاع الكميات إلى المخزون.",
                            confirmText: "تأكيد الإرجاع",
                            variant: "warning",
                            run: () => void handleConfirmReturn(),
                          })
                        }
                        className="w-full bg-purple-600 hover:bg-purple-700"
                      >
                        <RotateCcw size={16} />
                        {isBusy ? "جارٍ تسجيل الإرجاع..." : "تأكيد الإرجاع"}
                      </Button>
                      <Button
                        variant="outline"
                        disabled={isBusy}
                        onClick={() => {
                          setLocalError("");
                          setMode("view");
                        }}
                        className="w-full"
                      >
                        رجوع
                      </Button>
                    </>
                  ) : (
                    <>
                      {order.status === "new" && (
                        <Button
                          disabled={isBusy}
                          onClick={() =>
                            setConfirmAction({
                              title: "تأكيد تجهيز الطلب",
                              description: `سيتم تغيير حالة الطلب ${order.code} إلى «قيد التجهيز» وخصم الكميات تلقائياً من المخزون.`,
                              confirmText: "نعم، ابدأ التجهيز",
                              variant: "success",
                              run: () => onTransition(order.id, "processing"),
                            })
                          }
                          className="w-full"
                        >
                          <PackageCheck size={16} />
                          {isBusy
                            ? "جارٍ التجهيز..."
                            : "تجهيز الطلب (خصم المخزون)"}
                        </Button>
                      )}

                      {order.status === "processing" && (
                        <Button
                          disabled={isBusy}
                          onClick={() =>
                            setConfirmAction({
                              title: "تأكيد إكمال الطلب",
                              description: `هل أنت متأكد من إكمال وإغلاق الطلب ${order.code}؟ سيتم احتسابه ضمن صافي المبيعات وإتاحة تصدير الفاتورة النهائية للعميل.`,
                              confirmText: "نعم، إكمال الطلب",
                              variant: "success",
                              run: () => {
                                setJustCompleted(true);
                                onTransition(order.id, "completed");
                              },
                            })
                          }
                          className="w-full bg-emerald-700 hover:bg-emerald-800"
                        >
                          <CheckCircle2 size={16} />
                          {isBusy ? "جارٍ الإكمال..." : "إكمال وإغلاق الطلب"}
                        </Button>
                      )}

                      {order.status === "completed" && (
                        <div className="space-y-2 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3">
                          <div className="flex items-center gap-1.5 text-xs font-black text-emerald-900">
                            <FileCheck2 size={15} className="text-emerald-600" />
                            <span>الفاتورة النهائية للعميل</span>
                          </div>
                          <Button
                            type="button"
                            disabled={isBusy}
                            onClick={handleOpenInvoicePreview}
                            className="w-full"
                          >
                            <Receipt size={15} />
                            معاينة وتصدير الفاتورة النهائية
                          </Button>
                          <div className="grid grid-cols-2 gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={isBusy || exportingFormat !== null}
                              onClick={() => handleQuickExportInvoice("pdf")}
                              className="border-emerald-200 bg-white text-emerald-800 hover:bg-emerald-50"
                            >
                              {exportingFormat === "pdf" ? (
                                <Loader2 size={13} className="animate-spin" />
                              ) : (
                                <FileDown size={13} />
                              )}
                              تحميل PDF
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={isBusy || exportingFormat !== null}
                              onClick={() => handleQuickExportInvoice("png")}
                              className="border-emerald-200 bg-white text-emerald-800 hover:bg-emerald-50"
                            >
                              {exportingFormat === "png" ? (
                                <Loader2 size={13} className="animate-spin" />
                              ) : (
                                <ImageDown size={13} />
                              )}
                              حفظ كصورة
                            </Button>
                          </div>
                          {invoiceNotice && (
                            <p className="rounded-xl bg-white px-2.5 py-2 text-[11px] font-bold leading-5 text-emerald-800 ring-1 ring-emerald-200/80">
                              {invoiceNotice}
                            </p>
                          )}
                        </div>
                      )}

                      {canModify && (
                        <Button
                          variant="outline"
                          disabled={isBusy}
                          onClick={() => onRequestCancel(order)}
                          className="w-full border-rose-200 text-rose-600 hover:bg-rose-50"
                        >
                          <XCircle size={16} />
                          إلغاء الطلب
                        </Button>
                      )}

                      {canReturn && (
                        <Button
                          variant="outline"
                          disabled={isBusy}
                          onClick={enterReturnMode}
                          className="w-full border-purple-200 text-purple-700 hover:bg-purple-50"
                        >
                          <RotateCcw size={15} />
                          إرجاع أصناف
                        </Button>
                      )}

                      {order.status === "completed" && !canReturn && (
                        <p className="rounded-xl bg-purple-50 p-2.5 text-center text-xs font-bold text-purple-700">
                          ✓ تم إرجاع كامل أصناف هذا الطلب.
                        </p>
                      )}

                      {order.status === "cancelled" && (
                        <p className="rounded-xl bg-rose-50 p-2.5 text-center text-xs font-bold text-rose-600">
                          ✕ الطلب ملغي — لا يمكن إعادة فتحه أو تعديله.
                        </p>
                      )}

                      <Button
                        variant="ghost"
                        onClick={onClose}
                        disabled={isBusy}
                        className="w-full"
                      >
                        إغلاق النافذة
                      </Button>
                    </>
                  )}
                </div>
              </div>
            </aside>
          </div>
        </div>
      </div>
      <ConfirmationModal
        isOpen={confirmAction !== null}
        onClose={() => setConfirmAction(null)}
        onConfirm={() => {
          const action = confirmAction;
          setConfirmAction(null);
          action?.run();
        }}
        isLoading={isBusy}
        variant={confirmAction?.variant ?? "info"}
        title={confirmAction?.title ?? ""}
        description={confirmAction?.description ?? ""}
        confirmText={confirmAction?.confirmText ?? "تأكيد"}
      />
      <OrderReceiptModal
        receipt={previewInvoice}
        onClose={() => setPreviewInvoice(null)}
      />
    </div>
  );
}

export function OrderDetailsModal({ order, ...rest }: OrderDetailsModalProps) {
  if (!order) return null;
  return <OrderDetailsModalBody key={order.id} order={order} {...rest} />;
}
