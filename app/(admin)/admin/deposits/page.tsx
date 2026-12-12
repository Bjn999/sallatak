"use client";

import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Eye,
  MessageCircle,
  ReceiptText,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { AdminShell } from "@/components/admin/admin-shell";
import {
  ADMIN_DATA_UPDATED_EVENT,
  useAdmin,
} from "@/components/admin/admin-context";
import {
  DepositReviewModal,
  type AdminDepositItem,
} from "@/components/admin/DepositReviewModal";
import { Card } from "@/components/ui/card";
import {
  TablePagination,
  paginateItems,
} from "@/components/ui/table-pagination";
import { useToast } from "@/components/ui/toast";
import { createClient } from "@/lib/supabase/client";
import { getErrorMessage } from "@/lib/utils";

type StatusFilter = "pending" | "approved" | "rejected" | "all";
type TypeFilter = "all" | "plan_upgrade" | "extra_slots" | "store_featured";

function formatDateAr(value: string) {
  return new Date(value).toLocaleDateString("ar-YE", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

async function fetchAdminDeposits(): Promise<AdminDepositItem[]> {
  const db = createClient();
  const { data, error } = await db
    .from("deposit_requests")
    .select(
      "id, store_id, request_type, requested_extra_slots, featured_period, requested_featured_days, amount, original_amount, discount_amount, gift_code, sender_name, sender_phone, transfer_reference, receipt_path, payment_method, status, note, created_at, reviewed_at, stores(name, slug, whatsapp), plans(name)"
    )
    .order("created_at", { ascending: false });

  if (error) throw error;

  type RawRow = {
    id: string;
    store_id: string;
    request_type: "plan_upgrade" | "extra_slots" | "store_featured";
    requested_extra_slots: number | null;
    featured_period: "monthly" | "yearly" | null;
    requested_featured_days: number | null;
    amount: number | string;
    original_amount?: number | string | null;
    discount_amount?: number | string | null;
    gift_code?: string | null;
    sender_name: string | null;
    sender_phone: string | null;
    transfer_reference: string | null;
    receipt_path: string | null;
    payment_method?: "whatsapp_request" | "direct_receipt" | null;
    status: "pending" | "approved" | "rejected";
    note: string | null;
    created_at: string;
    reviewed_at: string | null;
    stores:
      | { name?: string | null; slug?: string | null; whatsapp?: string | null }
      | Array<{ name?: string | null; slug?: string | null; whatsapp?: string | null }>
      | null;
    plans: { name?: string | null } | Array<{ name?: string | null }> | null;
  };

  return ((data || []) as RawRow[]).map((row) => {
    const storeObj = Array.isArray(row.stores) ? row.stores[0] : row.stores;
    const planObj = Array.isArray(row.plans) ? row.plans[0] : row.plans;

    return {
      id: row.id,
      store_id: row.store_id,
      store_name: storeObj?.name || "متجر غير معروف",
      store_slug: storeObj?.slug || "",
      store_whatsapp: storeObj?.whatsapp || "",
      request_type: row.request_type,
      plan_name: planObj?.name || "الباقة السنوية",
      requested_extra_slots: Number(row.requested_extra_slots ?? 0),
      featured_period: row.featured_period ?? null,
      requested_featured_days: Number(row.requested_featured_days ?? 0),
      amount: Number(row.amount ?? 0),
      original_amount:
        row.original_amount !== null && row.original_amount !== undefined
          ? Number(row.original_amount)
          : null,
      discount_amount: Number(row.discount_amount ?? 0),
      gift_code: row.gift_code ?? null,
      sender_name: row.sender_name,
      sender_phone: row.sender_phone,
      transfer_reference: row.transfer_reference ?? null,
      receipt_path: row.receipt_path ?? null,
      payment_method:
        row.payment_method ??
        (row.receipt_path ? "direct_receipt" : "whatsapp_request"),
      status: row.status,
      note: row.note,
      created_at: row.created_at,
      reviewed_at: row.reviewed_at,
    };
  });
}

export default function AdminDepositsPage() {
  const { refreshBadges } = useAdmin();
  const toast = useToast();
  const [deposits, setDeposits] = useState<AdminDepositItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("pending");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [selectedDeposit, setSelectedDeposit] =
    useState<AdminDepositItem | null>(null);

  useEffect(() => {
    let active = true;
    fetchAdminDeposits()
      .then((list) => {
        if (!active) return;
        setDeposits(list);
      })
      .catch((err: unknown) => {
        if (!active) return;
        toast.error(getErrorMessage(err, "تعذر تحميل طلبات الإيداع."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    const handleLiveUpdate = (e: Event) => {
      const detail = (e as CustomEvent<{ type?: string }>).detail;
      if (detail?.type && detail.type !== "new_deposit") return;
      fetchAdminDeposits()
        .then((list) => {
          if (active) setDeposits(list);
        })
        .catch(() => {});
    };

    window.addEventListener(ADMIN_DATA_UPDATED_EVENT, handleLiveUpdate);

    return () => {
      active = false;
      window.removeEventListener(ADMIN_DATA_UPDATED_EVENT, handleLiveUpdate);
    };
  }, [toast]);

  async function reloadAll() {
    setRefreshing(true);
    try {
      const [list] = await Promise.all([fetchAdminDeposits(), refreshBadges()]);
      setDeposits(list);
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, "تعذر تحديث طلبات الإيداع."));
    } finally {
      setRefreshing(false);
    }
  }

  const counts = useMemo(() => {
    return {
      pending: deposits.filter((d) => d.status === "pending").length,
      approved: deposits.filter((d) => d.status === "approved").length,
      rejected: deposits.filter((d) => d.status === "rejected").length,
      all: deposits.length,
    };
  }, [deposits]);

  const filtered = useMemo(() => {
    return deposits.filter((d) => {
      if (statusFilter !== "all" && d.status !== statusFilter) return false;
      if (typeFilter !== "all" && d.request_type !== typeFilter) return false;
      return true;
    });
  }, [deposits, statusFilter, typeFilter]);

  const { paginatedItems: paginatedDeposits, safePage } = useMemo(
    () => paginateItems(filtered, page, pageSize),
    [filtered, page, pageSize]
  );

  function handleActionSuccess(message: string) {
    setSelectedDeposit(null);
    toast.success(message);
    reloadAll();
  }

  return (
    <AdminShell active="/admin/deposits">
      <div className="mx-auto max-w-7xl px-4 py-6 md:px-8 md:py-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-black text-slate-900">
              مراجعة طلبات الترقية والإيداع
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              متابعة طلبات الدفع عبر واتساب ومعاينة سندات التحويل البنكي لاعتماد ترقيات الباقة السنوية، حزم المنتجات الإضافية، وطلبات توثيق المتاجر.
            </p>
          </div>
          <button
            type="button"
            onClick={reloadAll}
            disabled={refreshing}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 transition cursor-pointer disabled:opacity-60"
          >
            <RefreshCw size={15} className={refreshing ? "animate-spin" : ""} />
            تحديث القائمة
          </button>
        </div>

        {/* فلاتر الحالة والنوع */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["pending", `قيد المراجعة (${counts.pending})`],
                ["approved", `معتمد (${counts.approved})`],
                ["rejected", `مرفوض (${counts.rejected})`],
                ["all", `الكل (${counts.all})`],
              ] as Array<[StatusFilter, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setStatusFilter(key)}
                className={`rounded-xl px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
                  statusFilter === key
                    ? "bg-slate-900 text-white"
                    : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white p-1 text-xs font-bold">
            {(
              [
                ["all", "الكل"],
                ["plan_upgrade", "الباقة السنوية"],
                ["extra_slots", "حزم إضافية"],
                ["store_featured", "توثيق متجر"],
              ] as Array<[TypeFilter, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTypeFilter(key)}
                className={`rounded-lg px-3 py-1.5 transition cursor-pointer ${
                  typeFilter === key
                    ? "bg-emerald-600 text-white"
                    : "text-slate-500 hover:text-slate-800"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* جدول مضغوط بصف واحد لكل طلب */}
        <Card className="mt-5 overflow-hidden">
          {loading ? (
            <div className="p-10 text-center text-sm font-bold text-slate-400">
              جارٍ تحميل طلبات الإيداع...
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-14 text-slate-400">
              <ReceiptText size={36} className="text-slate-200" />
              <p className="text-sm font-bold">
                لا توجد طلبات إيداع مطابقة لهذا التصنيف.
              </p>
            </div>
          ) : (
            <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-right text-sm">
                <thead className="border-b border-slate-100 bg-slate-50/80 text-xs font-bold text-slate-500">
                  <tr>
                    <th className="px-4 py-3">المتجر</th>
                    <th className="px-4 py-3">نوع الطلب</th>
                    <th className="px-4 py-3">المبلغ</th>
                    <th className="px-4 py-3">المرسل</th>
                    <th className="px-4 py-3">التاريخ</th>
                    <th className="px-4 py-3">الحالة</th>
                    <th className="px-4 py-3 text-left">الإجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginatedDeposits.map((dep) => (
                    <tr
                      key={dep.id}
                      className="hover:bg-slate-50/70 transition-colors"
                    >
                      <td className="px-4 py-3 font-black text-slate-900">
                        {dep.store_name}
                      </td>
                      <td className="px-4 py-3 text-xs font-bold text-slate-700">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {dep.request_type === "plan_upgrade" ? (
                            <span className="rounded-lg bg-emerald-50 px-2.5 py-1 text-emerald-700">
                              {dep.plan_name || "باقة سنوية"}
                            </span>
                          ) : dep.request_type === "store_featured" ? (
                            <span className="rounded-lg bg-amber-50 px-2.5 py-1 text-amber-800">
                              توثيق ({dep.featured_period === "yearly" ? "سنوي" : "شهري"})
                            </span>
                          ) : (
                            <span className="rounded-lg bg-sky-50 px-2.5 py-1 text-sky-700">
                              حزمة +{dep.requested_extra_slots} منتج
                            </span>
                          )}
                          {dep.payment_method === "whatsapp_request" ||
                          !dep.receipt_path ? (
                            <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-600/10 px-2 py-0.5 text-[10px] font-black text-emerald-800">
                              <MessageCircle size={11} />
                              واتساب
                            </span>
                          ) : (
                            <span className="rounded-lg bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                              سند مرفق
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-black text-slate-900 whitespace-nowrap">
                        <div>{dep.amount} ر.س</div>
                        {dep.gift_code && (dep.discount_amount ?? 0) > 0 && (
                          <div className="mt-0.5 flex items-center gap-1 text-[10px] font-bold text-amber-700">
                            <span dir="ltr" className="rounded bg-amber-50 px-1.5 py-0.5 font-mono">
                              {dep.gift_code}
                            </span>
                            <span>(-{dep.discount_amount} ر.س)</span>
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        <span className="block font-bold text-slate-800">
                          {dep.sender_name || "—"}
                        </span>
                        {dep.sender_phone && (
                          <span className="block text-[11px] text-slate-400" dir="ltr">
                            {dep.sender_phone}
                          </span>
                        )}
                        {dep.transfer_reference && (
                          <span className="mt-0.5 inline-block rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-600" dir="ltr">
                            #{dep.transfer_reference}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">
                        {formatDateAr(dep.created_at)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {dep.status === "approved" ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-black text-emerald-700">
                            <CheckCircle2 size={13} /> معتمد
                          </span>
                        ) : dep.status === "rejected" ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-1 text-xs font-black text-rose-700">
                            <XCircle size={13} /> مرفوض
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-black text-amber-700">
                            قيد المراجعة
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-left whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setSelectedDeposit(dep)}
                          className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                            dep.status === "pending"
                              ? "bg-emerald-600 text-white hover:bg-emerald-700"
                              : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          <Eye size={14} />
                          {dep.status === "pending"
                            ? dep.receipt_path
                              ? "مراجعة السند"
                              : "مراجعة الطلب"
                            : "عرض التفاصيل"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <TablePagination
              totalItems={filtered.length}
              page={safePage}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
            />
            </>
          )}
        </Card>
      </div>

      <DepositReviewModal
        deposit={selectedDeposit}
        onClose={() => setSelectedDeposit(null)}
        onActionSuccess={handleActionSuccess}
      />
    </AdminShell>
  );
}
