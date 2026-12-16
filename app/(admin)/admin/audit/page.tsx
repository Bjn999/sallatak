"use client";

import { useEffect, useMemo, useState } from "react";
import { Eye, History, RefreshCw, Search, ShieldCheck, X } from "lucide-react";
import { AdminShell } from "@/components/admin/admin-shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  TablePagination,
  paginateItems,
} from "@/components/ui/table-pagination";
import { useToast } from "@/components/ui/toast";
import { createClient } from "@/lib/supabase/client";
import { getErrorMessage } from "@/lib/utils";

type AuditLogRow = {
  id: string;
  admin_id: string | null;
  admin_name: string;
  admin_email: string;
  action: string;
  target_type: string;
  target_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
};

type AuditCategory = "all" | "deposits" | "stores" | "config" | "payments";

const ACTION_META: Record<
  string,
  { label: string; tone: string; category: Exclude<AuditCategory, "all"> }
> = {
  approve_plan_upgrade: {
    label: "اعتماد ترقية باقة سنوية",
    tone: "bg-emerald-50 text-emerald-700",
    category: "deposits",
  },
  approve_extra_slots: {
    label: "اعتماد حزمة منتجات إضافية",
    tone: "bg-emerald-50 text-emerald-700",
    category: "deposits",
  },
  approve_store_featured: {
    label: "اعتماد توثيق وتمييز متجر",
    tone: "bg-sky-50 text-sky-700",
    category: "deposits",
  },
  create_platform_gift_codes: {
    label: "إنشاء أكواد / بطاقات هدايا",
    tone: "bg-emerald-50 text-emerald-700",
    category: "config",
  },
  revoke_platform_gift_code: {
    label: "إيقاف كود هدية",
    tone: "bg-rose-50 text-rose-700",
    category: "config",
  },
  create_platform_announcement: {
    label: "إنشاء شريط إعلان للمتاجر",
    tone: "bg-emerald-50 text-emerald-700",
    category: "config",
  },
  update_platform_announcement: {
    label: "تعديل شريط إعلان للمتاجر",
    tone: "bg-sky-50 text-sky-700",
    category: "config",
  },
  toggle_platform_announcement: {
    label: "تفعيل/إيقاف شريط إعلان",
    tone: "bg-amber-50 text-amber-700",
    category: "config",
  },
  delete_platform_announcement: {
    label: "حذف شريط إعلان",
    tone: "bg-rose-50 text-rose-700",
    category: "config",
  },
  reset_platform_announcement_dismissals: {
    label: "إعادة إظهار شريط إعلان للتجار",
    tone: "bg-violet-50 text-violet-700",
    category: "config",
  },
  send_custom_notification: {
    label: "إرسال إشعار مخصص للمتاجر",
    tone: "bg-sky-50 text-sky-700",
    category: "stores",
  },
  update_featured_pricing: {
    label: "تحديث تسعير توثيق المتاجر",
    tone: "bg-violet-50 text-violet-700",
    category: "config",
  },
  update_unified_transfer: {
    label: "تحديث بيانات الحوالة الموحدة",
    tone: "bg-emerald-50 text-emerald-700",
    category: "payments",
  },
  update_deposit_flow: {
    label: "تغيير طريقة استقبال طلبات الدفع",
    tone: "bg-sky-50 text-sky-700",
    category: "payments",
  },
  update_mobile_app_release: {
    label: "تحديث إصدار ورابط تطبيق الأندرويد",
    tone: "bg-emerald-50 text-emerald-700",
    category: "config",
  },
  reject_deposit_request: {
    label: "رفض طلب إيداع",
    tone: "bg-rose-50 text-rose-700",
    category: "deposits",
  },
  set_store_status: {
    label: "تغيير حالة متجر",
    tone: "bg-amber-50 text-amber-700",
    category: "stores",
  },
  toggle_store_featured: {
    label: "تعديل تمييز متجر",
    tone: "bg-amber-50 text-amber-700",
    category: "stores",
  },
  manage_store_subscription: {
    label: "تعديل اشتراك متجر",
    tone: "bg-sky-50 text-sky-700",
    category: "stores",
  },
  grant_product_addon: {
    label: "منح حزمة منتجات",
    tone: "bg-emerald-50 text-emerald-700",
    category: "stores",
  },
  revoke_product_addon: {
    label: "إلغاء حزمة منتجات",
    tone: "bg-rose-50 text-rose-700",
    category: "stores",
  },
  update_plan: {
    label: "تعديل باقة",
    tone: "bg-violet-50 text-violet-700",
    category: "config",
  },
  create_country: {
    label: "إضافة دولة",
    tone: "bg-sky-50 text-sky-700",
    category: "config",
  },
  update_country: {
    label: "تعديل دولة",
    tone: "bg-sky-50 text-sky-700",
    category: "config",
  },
  toggle_country_active: {
    label: "تغيير حالة دولة",
    tone: "bg-sky-50 text-sky-700",
    category: "config",
  },
  create_payment_account: {
    label: "إضافة حساب دفع",
    tone: "bg-emerald-50 text-emerald-700",
    category: "payments",
  },
  update_payment_account: {
    label: "تعديل حساب دفع",
    tone: "bg-sky-50 text-sky-700",
    category: "payments",
  },
  toggle_payment_account: {
    label: "تغيير حالة حساب دفع",
    tone: "bg-amber-50 text-amber-700",
    category: "payments",
  },
  delete_payment_account: {
    label: "حذف حساب دفع",
    tone: "bg-rose-50 text-rose-700",
    category: "payments",
  },
  update_platform_settings: {
    label: "تحديث إعدادات المنصة",
    tone: "bg-slate-100 text-slate-700",
    category: "payments",
  },
};

const TARGET_LABELS: Record<string, string> = {
  deposit_request: "طلب إيداع",
  store: "متجر",
  store_product_addon: "حزمة منتجات",
  plan: "باقة",
  country: "دولة",
  payment_account: "حساب دفع",
  platform_settings: "إعدادات المنصة",
};

function formatDateTimeAr(value: string) {
  return new Date(value).toLocaleString("ar-YE", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function summarizeDetails(details: Record<string, unknown>): string {
  if (!details || Object.keys(details).length === 0) return "—";
  const parts: string[] = [];
  if (typeof details.bank_name === "string") parts.push(details.bank_name);
  if (typeof details.name_ar === "string") parts.push(details.name_ar);
  if (typeof details.code === "string") parts.push(`الكود: ${details.code}`);
  if (typeof details.plan_code === "string")
    parts.push(`الباقة: ${details.plan_code}`);
  if (typeof details.status === "string")
    parts.push(`الحالة: ${details.status}`);
  if (typeof details.slots_added === "number")
    parts.push(`+${details.slots_added} منتج`);
  if (typeof details.amount === "number") parts.push(`${details.amount} ر.س`);
  if (typeof details.reason === "string" && details.reason)
    parts.push(`السبب: ${details.reason}`);
  if (typeof details.note === "string" && details.note)
    parts.push(`ملاحظة: ${details.note}`);

  if (parts.length > 0) return parts.join(" • ");
  return `${Object.keys(details).length} حقول مسجلة`;
}

async function fetchAuditLogs(): Promise<AuditLogRow[]> {
  const db = createClient();
  const { data, error } = await db.rpc("get_admin_audit_logs", {
    p_limit: 200,
  });
  if (error) throw error;
  return (data || []) as AuditLogRow[];
}

export default function AdminAuditPage() {
  const toast = useToast();
  const [logs, setLogs] = useState<AuditLogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [category, setCategory] = useState<AuditCategory>("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [selectedLog, setSelectedLog] = useState<AuditLogRow | null>(null);

  useEffect(() => {
    let active = true;
    fetchAuditLogs()
      .then((list) => {
        if (active) setLogs(list);
      })
      .catch((err: unknown) => {
        if (active) toast.error(getErrorMessage(err, "تعذر تحميل سجل التدقيق."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [toast]);

  async function reloadLogs() {
    setRefreshing(true);
    try {
      const list = await fetchAuditLogs();
      setLogs(list);
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, "تعذر تحديث سجل التدقيق."));
    } finally {
      setRefreshing(false);
    }
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((log) => {
      const meta = ACTION_META[log.action];
      if (category !== "all" && meta?.category !== category) return false;
      if (!q) return true;
      const summary = summarizeDetails(log.details).toLowerCase();
      return (
        log.action.toLowerCase().includes(q) ||
        (meta?.label || "").toLowerCase().includes(q) ||
        log.admin_name.toLowerCase().includes(q) ||
        log.admin_email.toLowerCase().includes(q) ||
        summary.includes(q)
      );
    });
  }, [logs, category, search]);

  const { paginatedItems: paginatedLogs, safePage } = useMemo(
    () => paginateItems(filtered, page, pageSize),
    [filtered, page, pageSize]
  );

  return (
    <AdminShell active="/admin/audit">
      <div className="mx-auto max-w-7xl px-4 py-6 md:px-8 md:py-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-black text-slate-900">
              سجل تدقيق إجراءات الإدارة
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              توثيق تلقائي لجميع عمليات اعتماد السندات، تعديلات المتاجر والاشتراكات، الباقات، الدول، وحسابات الدفع.
            </p>
          </div>
          <button
            type="button"
            onClick={reloadLogs}
            disabled={refreshing}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 transition cursor-pointer disabled:opacity-60"
          >
            <RefreshCw size={15} className={refreshing ? "animate-spin" : ""} />
            تحديث السجل
          </button>
        </div>

        {/* البحث والتصنيف */}
        <div className="mt-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative w-full lg:max-w-sm">
            <Search
              size={16}
              className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ابحث بنوع العملية، المدير، أو التفاصيل..."
              className="h-10 w-full rounded-xl border border-slate-200 bg-white pr-10 pl-3 text-sm outline-emerald-500"
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ["all", "الكل"],
                ["deposits", "السندات"],
                ["stores", "المتاجر والاشتراكات"],
                ["config", "الباقات والدول"],
                ["payments", "الدفع والإعدادات"],
              ] as Array<[AuditCategory, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setCategory(key)}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                  category === key
                    ? "bg-slate-900 text-white"
                    : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <Card className="mt-5 overflow-hidden">
          {loading ? (
            <div className="p-10 text-center text-sm font-bold text-slate-400">
              جارٍ تحميل سجل التدقيق...
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-14 text-slate-400">
              <History size={36} className="text-slate-200" />
              <p className="text-sm font-bold">
                لا توجد عمليات مسجلة مطابقة لهذا التصنيف.
              </p>
            </div>
          ) : (
            <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-right text-sm">
                <thead className="border-b border-slate-100 bg-slate-50/80 text-xs font-bold text-slate-500">
                  <tr>
                    <th className="px-4 py-3">الإجراء</th>
                    <th className="px-4 py-3">النطاق</th>
                    <th className="px-4 py-3">المنفّذ</th>
                    <th className="px-4 py-3">ملخص التعديل</th>
                    <th className="px-4 py-3">التاريخ والوقت</th>
                    <th className="px-4 py-3 text-left">التفاصيل</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginatedLogs.map((log) => {
                    const meta = ACTION_META[log.action] || {
                      label: log.action,
                      tone: "bg-slate-100 text-slate-700",
                      category: "config",
                    };

                    return (
                      <tr
                        key={log.id}
                        className="hover:bg-slate-50/70 transition-colors"
                      >
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-1 text-xs font-black ${meta.tone}`}
                          >
                            {meta.label}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-xs font-bold text-slate-600 whitespace-nowrap">
                          {TARGET_LABELS[log.target_type] || log.target_type}
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <p className="font-bold text-slate-800">
                            {log.admin_name}
                          </p>
                          {log.admin_email && (
                            <p className="text-[11px] text-slate-400" dir="ltr">
                              {log.admin_email}
                            </p>
                          )}
                        </td>
                        <td className="max-w-xs px-4 py-3 text-xs text-slate-600">
                          <p className="truncate">
                            {summarizeDetails(log.details)}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">
                          {formatDateTimeAr(log.created_at)}
                        </td>
                        <td className="px-4 py-3 text-left whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setSelectedLog(log)}
                            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-900 hover:text-white hover:border-slate-900 transition cursor-pointer"
                          >
                            <Eye size={13} />
                            عرض
                          </button>
                        </td>
                      </tr>
                    );
                  })}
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

      {/* نافذة تفاصيل السجل */}
      {selectedLog && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-xs"
          dir="rtl"
        >
          <div className="flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
              <div className="flex items-center gap-2">
                <ShieldCheck size={18} className="text-emerald-600" />
                <h2 className="text-lg font-black text-slate-900">
                  تفاصيل سجل التدقيق
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedLog(null)}
                className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                aria-label="إغلاق"
              >
                <X size={20} />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-6 text-xs">
              <div className="grid grid-cols-2 gap-3 rounded-2xl border border-slate-100 bg-slate-50 p-4">
                <div>
                  <p className="text-slate-400">الإجراء</p>
                  <p className="mt-0.5 font-black text-slate-900">
                    {ACTION_META[selectedLog.action]?.label ||
                      selectedLog.action}
                  </p>
                </div>
                <div>
                  <p className="text-slate-400">النطاق</p>
                  <p className="mt-0.5 font-bold text-slate-800">
                    {TARGET_LABELS[selectedLog.target_type] ||
                      selectedLog.target_type}
                  </p>
                </div>
                <div>
                  <p className="text-slate-400">المنفّذ</p>
                  <p className="mt-0.5 font-bold text-slate-800">
                    {selectedLog.admin_name}
                  </p>
                  <p className="text-[11px] text-slate-400" dir="ltr">
                    {selectedLog.admin_email}
                  </p>
                </div>
                <div>
                  <p className="text-slate-400">التوقيت</p>
                  <p className="mt-0.5 font-bold text-slate-700">
                    {formatDateTimeAr(selectedLog.created_at)}
                  </p>
                </div>
                {selectedLog.target_id && (
                  <div className="col-span-2">
                    <p className="text-slate-400">معرّف العنصر</p>
                    <p className="mt-0.5 font-mono text-[11px] text-slate-600" dir="ltr">
                      {selectedLog.target_id}
                    </p>
                  </div>
                )}
              </div>

              <div>
                <p className="mb-1.5 font-bold text-slate-600">
                  البيانات المسجلة (JSON)
                </p>
                <pre
                  dir="ltr"
                  className="overflow-x-auto rounded-2xl bg-slate-900 p-4 font-mono text-[11px] leading-5 text-emerald-300"
                >
                  {JSON.stringify(selectedLog.details || {}, null, 2)}
                </pre>
              </div>
            </div>

            <div className="flex justify-end border-t border-slate-100 px-6 py-3.5">
              <Button
                type="button"
                variant="outline"
                onClick={() => setSelectedLog(null)}
              >
                إغلاق
              </Button>
            </div>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
