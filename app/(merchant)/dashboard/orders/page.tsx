"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AppShell } from "@/components/app-shell";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import ConfirmationModal from "@/components/ui/confirmation";
import { Toast, type ToastMessage } from "@/components/ui/toast";
import {
  ORDER_STATUS_META,
  OrderDetailsModal,
  buildOrderInvoiceData,
  type CatalogProductOption,
  type OrderItem,
  type OrderRecord,
  type OrderReturnRecord,
} from "@/components/orders/OrderDetailsModal";
import { OrderReceiptModal } from "@/components/store/OrderReceiptModal";
import type { OrderReceiptData } from "@/lib/invoice-generator";
import { ClipboardList, Eye, Receipt, Search, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  ORDERS_UPDATED_EVENT,
  useMerchantStore,
} from "@/components/dashboard/store-context";
import { formatOrderTotal, resolveProductCurrency } from "@/lib/currency";
import { formatDisplayPhone } from "@/lib/phone";
import { normalizeProductOptions, type SelectedOptionsMap } from "@/lib/product-options";
import { getErrorMessage } from "@/lib/utils";

type RawOrderReturn = {
  id: string;
  items: unknown;
  total: number | string | null;
  restocked: boolean | null;
  reason: string | null;
  created_at: string;
};

type RawOrderRow = {
  id: string;
  total: number | string | null;
  status: OrderRecord["status"] | null;
  items: unknown;
  stock_deducted: boolean | null;
  created_at: string;
  customers?:
    | { name?: string | null; phone?: string | null; address?: string | null }
    | Array<{ name?: string | null; phone?: string | null; address?: string | null }>
    | null;
  order_returns?: RawOrderReturn[] | null;
};

type RawCatalogProduct = {
  id: string;
  product_code?: string | null;
  name: string;
  price: number | string | null;
  compare_at_price?: number | string | null;
  currency?: string | null;
  stock: number | null;
  options?: unknown;
};

async function queryOrdersAndCatalog(storeId: string, storeCurrency: string) {
  const db = createClient();
  const [ordersRes, productsRes] = await Promise.all([
    db
      .from("orders")
      .select(
        "id, total, status, items, stock_deducted, created_at, customers(name, phone, address), order_returns(id, items, total, restocked, reason, created_at)"
      )
      .eq("store_id", storeId)
      .order("created_at", { ascending: false }),
    db
      .from("products")
      .select("id, product_code, name, price, compare_at_price, currency, stock, options")
      .eq("store_id", storeId)
      .order("name", { ascending: true }),
  ]);

  if (ordersRes.error) {
    return {
      rows: [] as OrderRecord[],
      catalog: [] as CatalogProductOption[],
      error: ordersRes.error.message,
    };
  }

  const rows = ((ordersRes.data || []) as RawOrderRow[]).map((o) => {
    const customer = Array.isArray(o.customers) ? o.customers[0] : o.customers;
    const returns: OrderReturnRecord[] = (o.order_returns || [])
      .map((r) => ({
        id: r.id,
        items: Array.isArray(r.items) ? (r.items as OrderItem[]) : [],
        total: Number(r.total ?? 0),
        restocked: Boolean(r.restocked),
        reason: r.reason || null,
        createdAt: r.created_at,
      }))
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );

    return {
      id: o.id,
      code: "#" + String(o.id).replace(/-/g, "").slice(0, 6).toUpperCase(),
      customerName: customer?.name || "عميل",
      customerPhone: customer?.phone || "",
      customerAddress: customer?.address || "",
      total: Number(o.total ?? 0),
      status: o.status || "new",
      stockDeducted: Boolean(o.stock_deducted),
      items: Array.isArray(o.items) ? (o.items as OrderItem[]) : [],
      returns,
      createdAt: o.created_at,
    };
  });

  const catalog = ((productsRes.data || []) as RawCatalogProduct[]).map((p) => ({
    id: p.id,
    product_code: p.product_code || "",
    name: p.name,
    price: Number(p.price ?? 0),
    compare_at_price:
      p.compare_at_price !== null && p.compare_at_price !== undefined
        ? Number(p.compare_at_price)
        : null,
    currency: resolveProductCurrency(storeCurrency, p.currency),
    stock: Number(p.stock ?? 0),
    options: normalizeProductOptions(p.options),
  }));

  return { rows, catalog, error: "" };
}

function normalizeSearchText(raw: string): string {
  return raw
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .trim()
    .toLowerCase();
}

function matchesOrderSearch(order: OrderRecord, rawQuery: string): boolean {
  const q = normalizeSearchText(rawQuery);
  if (!q) return true;

  // دعم البحث برقم الطلب مع أو بدون # (وحتى عند لصق رسالة واتساب تحتوي على #XXXXXX)
  const strippedCodeQuery = q.replace(/^#/, "").replace(/\s+/g, "");
  const cleanOrderCode = order.code.replace(/^#/, "").toLowerCase();
  if (
    order.code.toLowerCase().includes(q) ||
    (strippedCodeQuery.length >= 2 && cleanOrderCode.includes(strippedCodeQuery))
  ) {
    return true;
  }

  // استخراج كود الطلب تلقائياً إذا لصق التاجر رسالة كاملة من العميل (مثل: "استفسار عن الطلب #A1B2C3")
  const extractedCodeMatch = q.match(/#([a-f0-9]{4,8})\b/i);
  if (
    extractedCodeMatch &&
    cleanOrderCode.includes(extractedCodeMatch[1].toLowerCase())
  ) {
    return true;
  }

  // البحث باسم العميل أو عنوانه
  if (
    order.customerName.toLowerCase().includes(q) ||
    order.customerAddress.toLowerCase().includes(q)
  ) {
    return true;
  }

  // البحث برقم الجوال (حتى بدون مفتاح الدولة أو مع مسافات/شرطات)
  const qDigits = q.replace(/\D/g, "");
  if (qDigits.length >= 3) {
    const phoneDigits = order.customerPhone.replace(/\D/g, "");
    if (phoneDigits.includes(qDigits)) return true;
  }

  // البحث باسم أو كود منتج داخل الطلب
  return order.items.some(
    (item) =>
      item.name.toLowerCase().includes(q) ||
      Boolean(item.product_code && item.product_code.toLowerCase().includes(q))
  );
}

export default function OrdersPage() {
  const { store, refreshNewOrdersCount } = useMerchantStore();
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [catalogProducts, setCatalogProducts] = useState<CatalogProductOption[]>(
    []
  );
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [orderErrors, setOrderErrors] = useState<Record<string, string>>({});
  const [cancelTarget, setCancelTarget] = useState<OrderRecord | null>(null);
  const [quickInvoice, setQuickInvoice] = useState<OrderReceiptData | null>(
    null
  );
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const refreshData = useCallback(async () => {
    const result = await queryOrdersAndCatalog(store.id, store.currency);
    if (result.error) {
      setErrorMsg(result.error);
    } else {
      setOrders(result.rows);
      setCatalogProducts(result.catalog);
    }
  }, [store.id, store.currency]);

  useEffect(() => {
    let active = true;
    queryOrdersAndCatalog(store.id, store.currency).then((result) => {
      if (!active) return;
      if (result.error) {
        setErrorMsg(result.error);
      } else {
        setOrders(result.rows);
        setCatalogProducts(result.catalog);
      }
      setLoading(false);
    });

    const handleLiveOrderUpdate = () => {
      void refreshData();
    };
    window.addEventListener(ORDERS_UPDATED_EVENT, handleLiveOrderUpdate);

    return () => {
      active = false;
      window.removeEventListener(ORDERS_UPDATED_EVENT, handleLiveOrderUpdate);
    };
  }, [store.id, store.currency, refreshData]);

  const clearOrderError = (orderId: string) => {
    setOrderErrors((prev) => {
      const next = { ...prev };
      delete next[orderId];
      return next;
    });
  };

  const handleTransition = async (
    orderId: string,
    newStatus: "processing" | "completed" | "cancelled"
  ) => {
    setBusyOrderId(orderId);
    setErrorMsg("");
    clearOrderError(orderId);

    try {
      const db = createClient();
      const { error } = await db.rpc("transition_order_status", {
        p_order_id: orderId,
        p_new_status: newStatus,
      });

      if (error) throw error;

      await Promise.all([refreshData(), refreshNewOrdersCount()]);
      setToast({
        id: Date.now(),
        text:
          newStatus === "processing"
            ? "تم بدء تجهيز الطلب وخصم المخزون بنجاح."
            : newStatus === "completed"
            ? "تم إكمال وإغلاق الطلب بنجاح."
            : "تم إلغاء الطلب بنجاح.",
        variant: "success",
      });
    } catch (err: unknown) {
      const msg = getErrorMessage(err, "تعذر تحديث حالة الطلب.");
      setOrderErrors((prev) => ({ ...prev, [orderId]: msg }));
    } finally {
      setBusyOrderId(null);
      setCancelTarget(null);
    }
  };

  const handleSaveOrderItems = async (
    orderId: string,
    items: Array<{
      line_key?: string;
      product_id: string;
      quantity: number;
      selected_options?: SelectedOptionsMap;
    }>
  ): Promise<boolean> => {
    setBusyOrderId(orderId);
    clearOrderError(orderId);

    try {
      const db = createClient();
      const { error } = await db.rpc("update_order_items", {
        p_order_id: orderId,
        p_items: items,
      });

      if (error) throw error;

      await Promise.all([refreshData(), refreshNewOrdersCount()]);
      setToast({
        id: Date.now(),
        text: "تم تحديث أصناف الطلب وإعادة حساب الإجمالي والمخزون بنجاح.",
        variant: "success",
      });
      return true;
    } catch (err: unknown) {
      const msg = getErrorMessage(err, "تعذر تعديل أصناف الطلب.");
      setOrderErrors((prev) => ({ ...prev, [orderId]: msg }));
      return false;
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleCreateOrderReturn = async (
    orderId: string,
    payload: {
      items: Array<{ line_key?: string; product_id: string; quantity: number }>;
      restock: boolean;
      reason: string;
    }
  ): Promise<boolean> => {
    setBusyOrderId(orderId);
    clearOrderError(orderId);

    try {
      const db = createClient();
      const { error } = await db.rpc("create_order_return", {
        p_order_id: orderId,
        p_items: payload.items,
        p_restock: payload.restock,
        p_reason: payload.reason || null,
      });

      if (error) throw error;

      await Promise.all([refreshData(), refreshNewOrdersCount()]);
      setToast({
        id: Date.now(),
        text: payload.restock
          ? "تم تسجيل المرتجع وإعادة الكميات إلى المخزون بنجاح."
          : "تم تسجيل المرتجع وتحديث صافي المبيعات بنجاح.",
        variant: "success",
      });
      return true;
    } catch (err: unknown) {
      const msg = getErrorMessage(err, "تعذر تسجيل المرتجع.");
      setOrderErrors((prev) => ({ ...prev, [orderId]: msg }));
      return false;
    } finally {
      setBusyOrderId(null);
    }
  };

  const formatShortDate = (iso: string) => {
    try {
      return new Intl.DateTimeFormat("ar-YE", {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: store.timezone || "Asia/Aden",
      }).format(new Date(iso));
    } catch {
      return new Date(iso).toLocaleDateString("ar");
    }
  };

  const statusCounts = useMemo(() => {
    const counts = { all: orders.length, new: 0, processing: 0, completed: 0, cancelled: 0 };
    for (const o of orders) {
      counts[o.status] += 1;
    }
    return counts;
  }, [orders]);

  const searchMatchedAllStatuses = useMemo(
    () => orders.filter((o) => matchesOrderSearch(o, searchQuery)),
    [orders, searchQuery]
  );

  const filteredOrders = useMemo(
    () =>
      filterStatus === "all"
        ? searchMatchedAllStatuses
        : searchMatchedAllStatuses.filter((o) => o.status === filterStatus),
    [searchMatchedAllStatuses, filterStatus]
  );

  const hasSearch = searchQuery.trim().length > 0;
  const hiddenByStatusCount =
    hasSearch && filterStatus !== "all"
      ? searchMatchedAllStatuses.length - filteredOrders.length
      : 0;

  const selectedOrder =
    orders.find((o) => o.id === selectedOrderId) || null;

  return (
    <AppShell active="/dashboard/orders">
      <Toast toast={toast} onClose={() => setToast(null)} />

      <div className="p-5 pb-24 md:p-9">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-black">الطلبات</h1>
            <p className="mt-2 text-sm text-slate-500">
              ابحث برقم الطلب أو العميل، واضغط على «عرض التفاصيل» لمعاينة الطلب أو تعديله أو تصدير فاتورته.
            </p>
          </div>
          <span className="text-xs font-bold text-slate-400">
            إجمالي المعروض: {filteredOrders.length} طلب
          </span>
        </div>

        {/* شريط البحث الذكي + فلاتر الحالة */}
        <div className="mt-6 space-y-3">
          <div className="flex max-w-xl items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 focus-within:border-emerald-500 focus-within:ring-2 focus-within:ring-emerald-500/15 transition">
            <Search size={18} className="shrink-0 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && filteredOrders.length === 1) {
                  clearOrderError(filteredOrders[0].id);
                  setSelectedOrderId(filteredOrders[0].id);
                }
              }}
              placeholder="ابحث برقم الطلب (مثل #A1B2C3 أو A1B2C3)، اسم العميل، الجوال، أو منتج..."
              className="h-11 w-full text-sm outline-none"
            />
            {hasSearch && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                aria-label="مسح البحث"
              >
                <X size={16} />
              </button>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            {[
              ["all", `الكل (${statusCounts.all})`],
              ["new", `جديد (${statusCounts.new})`],
              ["processing", `قيد التجهيز (${statusCounts.processing})`],
              ["completed", `مكتمل (${statusCounts.completed})`],
              ["cancelled", `ملغي (${statusCounts.cancelled})`],
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilterStatus(key)}
                className={`rounded-xl px-4 py-2 text-xs font-bold transition cursor-pointer ${
                  filterStatus === key
                    ? "bg-emerald-600 text-white"
                    : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {hiddenByStatusCount > 0 && filteredOrders.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-100 bg-blue-50/70 px-3.5 py-2 text-xs font-bold text-blue-800">
              <span>
                يوجد أيضاً {hiddenByStatusCount} طلب مطابق في حالات أخرى.
              </span>
              <button
                type="button"
                onClick={() => setFilterStatus("all")}
                className="underline hover:text-blue-950 cursor-pointer"
              >
                عرض جميع الحالات
              </button>
            </div>
          )}
        </div>

        {errorMsg && (
          <div className="mt-5 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm font-bold text-rose-700">
            {errorMsg}
          </div>
        )}

        {loading ? (
          <Card className="mt-6 divide-y divide-slate-100 overflow-hidden">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-16 animate-pulse bg-white" />
            ))}
          </Card>
        ) : filteredOrders.length === 0 ? (
          <Card className="mt-6 p-12 text-center text-slate-400">
            <ClipboardList size={40} className="mx-auto text-slate-200" />
            <p className="mt-3 text-sm font-bold text-slate-600">
              {hasSearch
                ? hiddenByStatusCount > 0
                  ? `لا توجد طلبات مطابقة في هذا التصنيف، لكن يوجد ${hiddenByStatusCount} طلب مطابق في حالات أخرى.`
                  : "لا توجد طلبات مطابقة لبحثك."
                : "لا توجد طلبات في هذا التصنيف."}
            </p>
            {hasSearch && (
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                {hiddenByStatusCount > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => setFilterStatus("all")}
                  >
                    البحث في جميع الحالات ({searchMatchedAllStatuses.length})
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setSearchQuery("")}
                >
                  مسح البحث
                </Button>
              </div>
            )}
          </Card>
        ) : (
          <Card className="mt-6 overflow-hidden">
            <div className="hidden grid-cols-[0.8fr_1.5fr_1fr_1fr_1fr_auto] items-center gap-3 border-b border-slate-100 bg-slate-50 px-5 py-3 text-xs font-bold text-slate-400 md:grid">
              <span>رقم الطلب</span>
              <span>العميل</span>
              <span>التاريخ</span>
              <span>الإجمالي</span>
              <span>الحالة</span>
              <span className="text-left">التفاصيل</span>
            </div>

            <div className="divide-y divide-slate-100">
              {filteredOrders.map((o) => {
                const meta = ORDER_STATUS_META[o.status];
                return (
                  <div
                    key={o.id}
                    className="grid grid-cols-2 items-center gap-x-3 gap-y-2 px-4 py-3.5 text-sm transition hover:bg-slate-50/60 md:grid-cols-[0.8fr_1.5fr_1fr_1fr_1fr_auto] md:px-5"
                  >
                    {/* رقم الطلب */}
                    <div className="flex items-center gap-2">
                      <span className="font-black text-slate-900">{o.code}</span>
                      <span className="text-[11px] font-bold text-slate-400 md:hidden">
                        ({o.items.length})
                      </span>
                    </div>

                    {/* العميل */}
                    <div className="min-w-0 text-left md:text-right">
                      <p className="truncate font-bold text-slate-800">
                        {o.customerName}
                      </p>
                      <p
                        dir="ltr"
                        className="truncate text-[11px] text-slate-400 md:text-right"
                      >
                        {formatDisplayPhone(o.customerPhone)}
                      </p>
                    </div>

                    {/* التاريخ */}
                    <span className="text-xs text-slate-500">
                      {formatShortDate(o.createdAt)}
                    </span>

                    {/* الإجمالي */}
                    <div className="text-left md:text-right">
                      <b className="text-sm font-black text-emerald-600">
                        {formatOrderTotal(o, store.currency)}
                      </b>
                      <span className="hidden text-[11px] text-slate-400 md:block">
                        {o.items.length}{" "}
                        {o.items.length === 1 ? "صنف" : "أصناف"}
                      </span>
                    </div>

                    {/* الحالة */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-bold ${meta.badge}`}
                      >
                        {meta.label}
                      </span>
                      {o.returns.length > 0 && (
                        <span className="inline-block rounded-full border border-purple-100 bg-purple-50 px-2 py-0.5 text-[10px] font-bold text-purple-700">
                          مرتجع
                        </span>
                      )}
                    </div>

                    {/* أزرار الإجراءات */}
                    <div className="flex flex-wrap items-center justify-end gap-1.5 text-left">
                      {o.status === "completed" && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setQuickInvoice(
                              buildOrderInvoiceData(
                                o,
                                {
                                  storeName: store.name,
                                  storeCategory: store.category,
                                  storeSlug: store.slug,
                                  storeLogoUrl: store.logoUrl,
                                  storeThemeColor: store.themeColor,
                                  storeWhatsapp: store.whatsapp,
                                  storeCity: store.city,
                                  storeCurrency: store.currency,
                                  storeTimezone: store.timezone,
                                  isVerifiedStore: store.isFeaturedActive,
                                },
                                catalogProducts,
                                new Date().toISOString()
                              )
                            );
                          }}
                          className="border-emerald-200 bg-emerald-50/70 text-emerald-800 hover:bg-emerald-100"
                          title="معاينة وتصدير الفاتورة النهائية"
                        >
                          <Receipt size={14} />
                          الفاتورة
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          clearOrderError(o.id);
                          setSelectedOrderId(o.id);
                        }}
                      >
                        <Eye size={14} />
                        عرض التفاصيل
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>
        )}

        <OrderDetailsModal
          order={selectedOrder}
          catalogProducts={catalogProducts}
          storeName={store.name}
          storeCategory={store.category}
          storeSlug={store.slug}
          storeLogoUrl={store.logoUrl}
          storeThemeColor={store.themeColor}
          storeWhatsapp={store.whatsapp}
          storeCity={store.city}
          isVerifiedStore={store.isFeaturedActive}
          storeCurrency={store.currency}
          storeTimezone={store.timezone}
          isBusy={!!selectedOrder && busyOrderId === selectedOrder.id}
          error={selectedOrder ? orderErrors[selectedOrder.id] : undefined}
          onClose={() => setSelectedOrderId(null)}
          onTransition={(orderId, status) => handleTransition(orderId, status)}
          onRequestCancel={(order) => setCancelTarget(order)}
          onSaveItems={handleSaveOrderItems}
          onCreateReturn={handleCreateOrderReturn}
        />

        <OrderReceiptModal
          receipt={quickInvoice}
          onClose={() => setQuickInvoice(null)}
        />

        <ConfirmationModal
          isOpen={!!cancelTarget}
          onClose={() => setCancelTarget(null)}
          onConfirm={() =>
            cancelTarget && handleTransition(cancelTarget.id, "cancelled")
          }
          isLoading={busyOrderId === cancelTarget?.id}
          title="تأكيد إلغاء الطلب"
          description={
            cancelTarget?.stockDeducted
              ? `هل أنت متأكد من إلغاء الطلب ${cancelTarget.code}؟ سيتم إرجاع جميع الكميات المخصومة إلى المخزون تلقائياً، ولن يمكنك إعادة فتح الطلب بعد الإلغاء.`
              : `هل أنت متأكد من إلغاء الطلب ${cancelTarget?.code}؟ لن يمكنك تغيير حالة الطلب بعد إلغائه.`
          }
          confirmText="نعم، إلغاء الطلب"
          variant="danger"
        />
      </div>
    </AppShell>
  );
}
