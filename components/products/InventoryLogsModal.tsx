"use client";

import React, { useEffect, useState } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ClipboardList,
  Hash,
  History,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { TablePagination } from "@/components/ui/table-pagination";
import { getErrorMessage } from "@/lib/utils";

type MovementType = "in" | "out";
type FilterType = "all" | MovementType;

type RawInventoryLogRow = {
  id: string;
  product_id: string | null;
  product_code: string;
  movement_type: MovementType;
  reason: string;
  quantity: number;
  stock_before: number;
  stock_after: number;
  order_code: string | null;
  note: string | null;
  created_at: string;
  products?: { name?: string | null } | Array<{ name?: string | null }> | null;
};

type InventoryLogRow = {
  id: string;
  product_id: string | null;
  product_code: string;
  current_product_name: string | null;
  movement_type: MovementType;
  reason: string;
  quantity: number;
  stock_before: number;
  stock_after: number;
  order_code: string | null;
  note: string | null;
  created_at: string;
};

const REASON_LABELS: Record<string, string> = {
  initial_stock: "إضافة منتج جديد",
  manual_restock: "توريد / زيادة يدوية",
  manual_deduct: "خصم / تعديل يدوي",
  product_deleted: "حذف منتج من المخزون",
  order_sale: "خصم بيع (تجهيز طلب)",
  order_cancel_restock: "إرجاع بسبب إلغاء طلب",
  order_edit_deduct: "خصم تعديل طلب",
  order_edit_restock: "إرجاع تعديل طلب",
  order_return_restock: "مرتجع من طلب مكتمل",
};

const LOG_PAGE_SIZE_OPTIONS = [10, 20, 50] as const;

interface InventoryLogsModalProps {
  isOpen: boolean;
  onClose: () => void;
  storeId: string;
  storeTimezone?: string;
}

async function queryInventoryLogs({
  storeId,
  filter,
  search,
  page,
  pageSize,
}: {
  storeId: string;
  filter: FilterType;
  search: string;
  page: number;
  pageSize: number;
}) {
  const supabase = createClient();
  const from = (Math.max(1, page) - 1) * pageSize;
  const to = from + pageSize - 1;

  let query = supabase
    .from("inventory_logs")
    .select(
      "id, product_id, product_code, movement_type, reason, quantity, stock_before, stock_after, order_code, note, created_at, products(name)",
      { count: "exact" }
    )
    .eq("store_id", storeId)
    .order("created_at", { ascending: false })
    .range(from, to);

  if (filter !== "all") {
    query = query.eq("movement_type", filter);
  }

  const cleanSearch = search.trim().replace(/[,()]/g, "");
  if (cleanSearch) {
    // السماح بالبحث برقم المنتج أو رقم الطلب (ومطابقة اسم المنتج الحي اختيارياً لتسهيل الوصول)
    const { data: matchedProducts } = await supabase
      .from("products")
      .select("id")
      .eq("store_id", storeId)
      .ilike("name", `%${cleanSearch}%`)
      .limit(25);

    const matchedIds = (matchedProducts || []).map((p) => p.id).filter(Boolean);
    const orParts = [
      `product_code.ilike.%${cleanSearch}%`,
      `order_code.ilike.%${cleanSearch}%`,
    ];
    if (matchedIds.length > 0) {
      orParts.push(`product_id.in.(${matchedIds.join(",")})`);
    }
    query = query.or(orParts.join(","));
  }

  const { data, count, error } = await query;

  if (error) {
    return {
      rows: [] as InventoryLogRow[],
      total: 0,
      error: getErrorMessage(error, "تعذر تحميل سجل المخزون."),
    };
  }

  const rows: InventoryLogRow[] = ((data || []) as RawInventoryLogRow[]).map(
    (row) => {
      const prodObj = Array.isArray(row.products)
        ? row.products[0]
        : row.products;
      return {
        id: row.id,
        product_id: row.product_id,
        product_code: row.product_code || "—",
        current_product_name: prodObj?.name || null,
        movement_type: row.movement_type,
        reason: row.reason,
        quantity: row.quantity,
        stock_before: row.stock_before,
        stock_after: row.stock_after,
        order_code: row.order_code,
        note: row.note,
        created_at: row.created_at,
      };
    }
  );

  return {
    rows,
    total: count ?? 0,
    error: "",
  };
}

function InventoryLogsModalBody({
  onClose,
  storeId,
  storeTimezone = "Asia/Aden",
}: Omit<InventoryLogsModalProps, "isOpen">) {
  const [filter, setFilter] = useState<FilterType>("all");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(10);
  const [refreshTick, setRefreshTick] = useState(0);

  const [rows, setRows] = useState<InventoryLogRow[]>([]);
  const [totalItems, setTotalItems] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput);
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    let active = true;

    queryInventoryLogs({
      storeId,
      filter,
      search: debouncedSearch,
      page,
      pageSize,
    }).then((res) => {
      if (!active) return;
      if (res.error) {
        setError(res.error);
      } else {
        setError("");
        setRows(res.rows);
        setTotalItems(res.total);
      }
      setLoading(false);
    });

    return () => {
      active = false;
    };
  }, [storeId, filter, debouncedSearch, page, pageSize, refreshTick]);

  const handleFilterChange = (next: FilterType) => {
    if (next === filter) return;
    setLoading(true);
    setFilter(next);
    setPage(1);
  };

  const handlePageChange = (nextPage: number) => {
    setLoading(true);
    setPage(nextPage);
  };

  const handlePageSizeChange = (nextSize: number) => {
    setLoading(true);
    setPageSize(nextSize);
    setPage(1);
  };

  const handleRefresh = () => {
    setLoading(true);
    setRefreshTick((t) => t + 1);
  };

  const formatDate = (iso: string) => {
    try {
      return new Intl.DateTimeFormat("ar-YE", {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: storeTimezone || "Asia/Aden",
      }).format(new Date(iso));
    } catch {
      return new Date(iso).toLocaleString("ar");
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl text-right"
        dir="rtl"
      >
        {/* رأس المودال */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-emerald-50 text-emerald-600">
              <History size={20} />
            </span>
            <div>
              <h2 className="text-lg font-black text-slate-900 sm:text-xl">
                سجل المخزون (صادر / وارد)
              </h2>
              <p className="text-xs text-slate-500">
                توثيق تلقائي لكل عملية دخول أو خروج من مخزون متجرك.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleRefresh}
              disabled={loading}
              className="grid h-9 w-9 place-items-center rounded-xl border border-slate-200 bg-white text-slate-500 hover:bg-slate-50 hover:text-slate-800 transition cursor-pointer disabled:opacity-50"
              title="تحديث السجل"
              aria-label="تحديث السجل"
            >
              <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="grid h-9 w-9 place-items-center rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition cursor-pointer"
              aria-label="إغلاق"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* شريط الفلاتر والبحث */}
        <div className="flex flex-col gap-3 border-b border-slate-100 bg-slate-50/60 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ["all", "الكل"],
                ["in", "وارد (دخول)"],
                ["out", "صادر (خروج)"],
              ] as const
            ).map(([key, label]) => {
              const active = filter === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => handleFilterChange(key)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                    active
                      ? key === "in"
                        ? "bg-emerald-600 text-white shadow-xs"
                        : key === "out"
                        ? "bg-rose-600 text-white shadow-xs"
                        : "bg-slate-900 text-white shadow-xs"
                      : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  {key === "in" && <ArrowDownLeft size={13} />}
                  {key === "out" && <ArrowUpRight size={13} />}
                  {label}
                </button>
              );
            })}
          </div>

          <div className="relative w-full sm:max-w-xs">
            <Search
              size={15}
              className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => {
                setLoading(true);
                setSearchInput(e.target.value);
              }}
              placeholder="ابحث برقم المنتج (P-1001) أو رقم الطلب..."
              className="h-9 w-full rounded-xl border border-slate-200 bg-white pr-9 pl-8 text-xs outline-none focus:border-emerald-500 transition"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => {
                  setLoading(true);
                  setSearchInput("");
                }}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
                aria-label="مسح البحث"
              >
                <X size={13} />
              </button>
            )}
          </div>
        </div>

        {/* جدول الحركات */}
        <div className="flex-1 overflow-auto">
          {error ? (
            <div className="m-5 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-center text-sm font-bold text-rose-700">
              {error}
            </div>
          ) : loading ? (
            <div className="divide-y divide-slate-100 p-4">
              {[1, 2, 3, 4, 5].map((i) => (
                <div
                  key={i}
                  className="h-12 animate-pulse rounded-xl bg-slate-50 my-2"
                />
              ))}
            </div>
          ) : rows.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-16 px-6 text-center text-slate-400">
              <ClipboardList size={40} className="text-slate-200" />
              <p className="text-sm font-bold text-slate-600">
                {debouncedSearch || filter !== "all"
                  ? "لا توجد حركات مطابقة للبحث أو التصنيف المحدد."
                  : "لا توجد حركات مخزون مسجلة بعد."}
              </p>
              <p className="max-w-md text-xs text-slate-400">
                سيتم تسجيل كل عملية إضافة منتج، تعديل كمية، خصم طلب، إلغاء أو
                إرجاع تلقائياً هنا.
              </p>
            </div>
          ) : (
            <table className="w-full min-w-[640px] border-collapse text-right text-xs">
              <thead className="sticky top-0 z-10 border-b border-slate-100 bg-slate-50 text-[11px] font-bold text-slate-500">
                <tr>
                  <th className="px-4 py-3">الحركة</th>
                  <th className="px-4 py-3">رقم المنتج</th>
                  <th className="px-4 py-3">الكمية</th>
                  <th className="px-4 py-3">الرصيد (قبل ← بعد)</th>
                  <th className="px-4 py-3">السبب / المرجع</th>
                  <th className="px-4 py-3">التاريخ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((log) => {
                  const isIn = log.movement_type === "in";
                  const reasonText = REASON_LABELS[log.reason] || log.reason;

                  return (
                    <tr
                      key={log.id}
                      className="transition hover:bg-slate-50/70"
                    >
                      {/* النوع: وارد / صادر */}
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-black ${
                            isIn
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                              : "border-rose-200 bg-rose-50 text-rose-700"
                          }`}
                        >
                          {isIn ? (
                            <ArrowDownLeft size={12} />
                          ) : (
                            <ArrowUpRight size={12} />
                          )}
                          {isIn ? "وارد" : "صادر"}
                        </span>
                      </td>

                      {/* رقم المنتج (المرجع المحفوظ في السجل) + الاسم الحي إن وجد */}
                      <td className="px-4 py-3">
                        <div className="flex flex-col items-start gap-1">
                          <span
                            dir="ltr"
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-black text-slate-800"
                          >
                            <Hash size={10} className="text-slate-400" />
                            {log.product_code}
                          </span>
                          {log.current_product_name ? (
                            <span className="max-w-[190px] truncate text-[11px] font-medium text-slate-500">
                              {log.current_product_name}
                            </span>
                          ) : (
                            <span className="text-[10px] font-bold text-slate-400">
                              منتج محذوف من الكتالوج
                            </span>
                          )}
                        </div>
                      </td>

                      {/* الكمية */}
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          dir="ltr"
                          className={`inline-block font-mono text-sm font-black ${
                            isIn ? "text-emerald-600" : "text-rose-600"
                          }`}
                        >
                          {isIn ? `+${log.quantity}` : `-${log.quantity}`}
                        </span>
                      </td>

                      {/* الرصيد قبل ← بعد */}
                      <td className="px-4 py-3 whitespace-nowrap text-slate-500">
                        <span className="inline-flex items-center gap-1.5 font-bold">
                          <span className="text-slate-400">
                            {log.stock_before}
                          </span>
                          <span className="text-slate-300">←</span>
                          <span className="text-slate-900">
                            {log.stock_after}
                          </span>
                        </span>
                      </td>

                      {/* السبب والمرجع */}
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-slate-700">
                            {reasonText}
                          </span>
                          {log.order_code && (
                            <span
                              dir="ltr"
                              className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-black text-slate-700"
                            >
                              {log.order_code}
                            </span>
                          )}
                        </div>
                        {log.note && (
                          <p className="mt-0.5 max-w-[240px] truncate text-[11px] text-slate-400">
                            {log.note}
                          </p>
                        )}
                      </td>

                      {/* التاريخ */}
                      <td className="px-4 py-3 whitespace-nowrap text-slate-500">
                        {formatDate(log.created_at)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* شريط الترقيم (Pagination) */}
        <TablePagination
          totalItems={totalItems}
          page={page}
          pageSize={pageSize}
          onPageChange={handlePageChange}
          onPageSizeChange={handlePageSizeChange}
          pageSizeOptions={LOG_PAGE_SIZE_OPTIONS}
        />
      </div>
    </div>
  );
}

export function InventoryLogsModal({
  isOpen,
  ...rest
}: InventoryLogsModalProps) {
  if (!isOpen) return null;
  return <InventoryLogsModalBody {...rest} />;
}
