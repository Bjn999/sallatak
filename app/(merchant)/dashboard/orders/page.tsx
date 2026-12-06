"use client";

import { useEffect, useState } from "react";
import { AppShell } from "@/components/app-shell";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import ConfirmationModal from "@/components/ui/confirmation";
import {
  CheckCircle2,
  ClipboardList,
  MapPin,
  MessageCircle,
  PackageCheck,
  XCircle,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useMerchantStore } from "@/components/dashboard/store-context";
import { formatPrice } from "@/lib/currency";
import { getErrorMessage } from "@/lib/utils";

type RawOrderRow = {
  id: string;
  total: number | string | null;
  status: OrderRow["status"] | null;
  items: unknown;
  stock_deducted: boolean | null;
  created_at: string;
  customers?:
    | { name?: string | null; phone?: string | null; address?: string | null }
    | Array<{ name?: string | null; phone?: string | null; address?: string | null }>
    | null;
};

async function queryStoreOrders(storeId: string) {
  const db = createClient();
  const { data, error } = await db
    .from("orders")
    .select(
      "id, total, status, items, stock_deducted, created_at, customers(name, phone, address)"
    )
    .eq("store_id", storeId)
    .order("created_at", { ascending: false });

  if (error) {
    return { rows: [] as OrderRow[], error: error.message };
  }

  const rows = ((data || []) as RawOrderRow[]).map((o) => {
    const customer = Array.isArray(o.customers) ? o.customers[0] : o.customers;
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
      createdAt: o.created_at,
    };
  });

  return { rows, error: "" };
}

type OrderItem = {
  product_id?: string;
  name: string;
  price: number;
  quantity: number;
  line_total?: number;
};

type OrderRow = {
  id: string;
  code: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  total: number;
  status: "new" | "processing" | "completed" | "cancelled";
  stockDeducted: boolean;
  items: OrderItem[];
  createdAt: string;
};

const STATUS_META: Record<
  OrderRow["status"],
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

export default function OrdersPage() {
  const { store } = useMerchantStore();
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [cancelTarget, setCancelTarget] = useState<OrderRow | null>(null);

  useEffect(() => {
    let active = true;
    queryStoreOrders(store.id).then((result) => {
      if (!active) return;
      if (result.error) {
        setErrorMsg(result.error);
      } else {
        setOrders(result.rows);
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [store.id]);

  const handleTransition = async (
    orderId: string,
    newStatus: "processing" | "completed" | "cancelled"
  ) => {
    setBusyOrderId(orderId);
    setErrorMsg("");

    try {
      const db = createClient();
      const { data, error } = await db.rpc("transition_order_status", {
        p_order_id: orderId,
        p_new_status: newStatus,
      });

      if (error) throw error;

      setOrders((prev) =>
        prev.map((o) =>
          o.id === orderId
            ? {
                ...o,
                status: (data?.status || newStatus) as OrderRow["status"],
                stockDeducted: Boolean(data?.stock_deducted ?? o.stockDeducted),
              }
            : o
        )
      );
    } catch (err: unknown) {
      setErrorMsg(getErrorMessage(err, "تعذر تحديث حالة الطلب."));
    } finally {
      setBusyOrderId(null);
      setCancelTarget(null);
    }
  };

  const formatOrderDate = (iso: string) => {
    try {
      return new Intl.DateTimeFormat("ar-YE", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: store.timezone || "Asia/Aden",
      }).format(new Date(iso));
    } catch {
      return new Date(iso).toLocaleString("ar");
    }
  };

  const filteredOrders =
    filterStatus === "all"
      ? orders
      : orders.filter((o) => o.status === filterStatus);

  return (
    <AppShell active="/dashboard/orders">
      <div className="p-5 pb-24 md:p-9">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-black">الطلبات</h1>
            <p className="mt-2 text-sm text-slate-500">
              يُخصم المخزون عند الضغط على «تجهيز الطلب»، ويُسترجع تلقائياً عند الإلغاء.
            </p>
          </div>
        </div>

        {/* فلاتر الحالة */}
        <div className="mt-6 flex flex-wrap gap-2">
          {[
            ["all", "الكل"],
            ["new", "جديد"],
            ["processing", "قيد التجهيز"],
            ["completed", "مكتمل"],
            ["cancelled", "ملغي"],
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

        {errorMsg && (
          <div className="mt-5 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm font-bold text-rose-700">
            {errorMsg}
          </div>
        )}

        {loading ? (
          <div className="mt-7 space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-36 animate-pulse rounded-2xl bg-white" />
            ))}
          </div>
        ) : filteredOrders.length === 0 ? (
          <Card className="mt-7 p-12 text-center text-slate-400">
            <ClipboardList size={40} className="mx-auto text-slate-200" />
            <p className="mt-3 text-sm font-bold">لا توجد طلبات في هذا التصنيف.</p>
          </Card>
        ) : (
          <div className="mt-6 space-y-4">
            {filteredOrders.map((o) => {
              const meta = STATUS_META[o.status];
              const isBusy = busyOrderId === o.id;
              const cleanPhone = o.customerPhone.replace(/\D/g, "");

              return (
                <Card key={o.id} className="p-5">
                  <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-black text-slate-900">
                          طلب {o.code}
                        </span>
                        <span
                          className={`rounded-full border px-3 py-0.5 text-xs font-bold ${meta.badge}`}
                        >
                          {meta.label}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-400">
                        {formatOrderDate(o.createdAt)}
                      </p>
                    </div>

                    <div className="text-left">
                      <p className="text-xs text-slate-400">الإجمالي</p>
                      <p className="text-xl font-black text-emerald-600">
                        {formatPrice(o.total, store.currency)}
                      </p>
                    </div>
                  </div>

                  {/* بيانات العميل + الأصناف */}
                  <div className="mt-4 grid gap-4 md:grid-cols-2">
                    <div className="rounded-xl bg-slate-50 p-3.5 text-sm">
                      <p className="text-xs font-bold text-slate-400">العميل</p>
                      <p className="mt-1 font-black text-slate-800">
                        {o.customerName}
                      </p>
                      <p dir="ltr" className="mt-0.5 text-xs text-slate-500 text-right">
                        {o.customerPhone}
                      </p>
                      {o.customerAddress && (
                        <p className="mt-2 flex items-start gap-1 text-xs text-slate-600">
                          <MapPin size={14} className="mt-0.5 shrink-0 text-slate-400" />
                          <span>{o.customerAddress}</span>
                        </p>
                      )}
                    </div>

                    <div className="rounded-xl bg-slate-50 p-3.5 text-sm">
                      <p className="text-xs font-bold text-slate-400">
                        الأصناف المطلوبة ({o.items.length})
                      </p>
                      {o.items.length > 0 ? (
                        <ul className="mt-2 space-y-1.5 text-xs text-slate-700">
                          {o.items.map((item, idx) => (
                            <li
                              key={`${o.id}-item-${idx}`}
                              className="flex items-center justify-between gap-2"
                            >
                              <span className="font-bold">
                                {item.name} × {item.quantity}
                              </span>
                              <span className="font-bold text-slate-500">
                                {formatPrice(
                                  item.line_total ?? item.price * item.quantity,
                                  store.currency
                                )}
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="mt-2 text-xs text-slate-400">
                          لا توجد تفاصيل أصناف مسجلة.
                        </p>
                      )}
                    </div>
                  </div>

                  {/* أزرار إدارة الحالة السلسة */}
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                    <div className="flex flex-wrap items-center gap-2">
                      {o.status === "new" && (
                        <Button
                          size="sm"
                          disabled={isBusy}
                          onClick={() => handleTransition(o.id, "processing")}
                        >
                          <PackageCheck size={16} />
                          {isBusy ? "جارٍ التجهيز..." : "تجهيز الطلب (خصم المخزون)"}
                        </Button>
                      )}

                      {o.status === "processing" && (
                        <Button
                          size="sm"
                          disabled={isBusy}
                          onClick={() => handleTransition(o.id, "completed")}
                          className="bg-emerald-700 hover:bg-emerald-800"
                        >
                          <CheckCircle2 size={16} />
                          {isBusy ? "جارٍ الإكمال..." : "إكمال وإغلاق الطلب"}
                        </Button>
                      )}

                      {(o.status === "new" || o.status === "processing") && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          onClick={() => setCancelTarget(o)}
                          className="border-rose-200 text-rose-600 hover:bg-rose-50"
                        >
                          <XCircle size={15} />
                          إلغاء الطلب
                        </Button>
                      )}

                      {o.status === "completed" && (
                        <span className="text-xs font-bold text-emerald-700">
                          ✓ تم إكمال وإغلاق الطلب
                        </span>
                      )}

                      {o.status === "cancelled" && (
                        <span className="text-xs font-bold text-rose-600">
                          ✕ طلب ملغي (لا يمكن تعديل حالته)
                        </span>
                      )}
                    </div>

                    {cleanPhone && (
                      <Button variant="outline" size="sm" asChild>
                        <a
                          target="_blank"
                          rel="noreferrer"
                          href={`https://wa.me/${cleanPhone}?text=${encodeURIComponent(
                            `مرحباً ${o.customerName}، بخصوص طلبك ${o.code} من متجر ${store.name}`
                          )}`}
                        >
                          <MessageCircle size={15} />
                          مراسلة العميل
                        </a>
                      </Button>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        )}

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
