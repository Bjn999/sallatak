"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  BadgeCheck,
  Ban,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Gift,
  History,
  PackagePlus,
  Percent,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Store,
  X,
} from "lucide-react";
import { AdminShell } from "@/components/admin/admin-shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import ConfirmationModal from "@/components/ui/confirmation";
import {
  TablePagination,
  paginateItems,
} from "@/components/ui/table-pagination";
import { useToast } from "@/components/ui/toast";
import { createClient } from "@/lib/supabase/client";
import {
  DEPOSIT_REQUEST_TYPE_LABELS,
  REWARD_TYPE_META,
  formatGiftDateAr,
  formatGiftDateTimeAr,
  formatGiftRewardSummary,
  normalizeGiftCodeInput,
  type AdminGiftCodeItem,
  type DepositRequestKind,
  type GiftCodeDiscountType,
  type GiftCodeRewardType,
} from "@/lib/gift-codes";
import { getErrorMessage } from "@/lib/utils";

type StatusFilter = "all" | "active" | "depleted" | "expired" | "revoked";
type TypeFilter = "all" | GiftCodeRewardType;

type SimpleStoreOption = {
  id: string;
  name: string;
  slug: string;
};

type SimplePlanOption = {
  id: string;
  code: string;
  name: string;
  price_sar: number;
};

const STATUS_BADGES: Record<
  AdminGiftCodeItem["effective_status"],
  { label: string; className: string }
> = {
  active: {
    label: "نشط",
    className: "bg-emerald-50 text-emerald-700",
  },
  depleted: {
    label: "مستخدم بالكامل",
    className: "bg-slate-100 text-slate-600",
  },
  expired: {
    label: "منتهي الصلاحية",
    className: "bg-amber-50 text-amber-700",
  },
  revoked: {
    label: "موقوف",
    className: "bg-rose-50 text-rose-700",
  },
};

function renderTypeIcon(type: GiftCodeRewardType) {
  if (type === "plan_activation") return <Sparkles size={15} />;
  if (type === "extra_slots") return <PackagePlus size={15} />;
  if (type === "store_featured") return <BadgeCheck size={15} />;
  return <Percent size={15} />;
}

async function fetchAdminGiftCodesBundle(): Promise<{
  codes: AdminGiftCodeItem[];
  stores: SimpleStoreOption[];
  paidPlans: SimplePlanOption[];
}> {
  const db = createClient();
  const [codesRes, storesRes, plansRes] = await Promise.all([
    db.rpc("admin_get_platform_gift_codes"),
    db
      .from("stores")
      .select("id, name, slug")
      .order("created_at", { ascending: false })
      .limit(500),
    db
      .from("plans")
      .select("id, code, name, price_sar")
      .neq("code", "free")
      .eq("is_active", true)
      .order("sort_order", { ascending: true }),
  ]);

  if (codesRes.error) throw codesRes.error;

  const codes = Array.isArray(codesRes.data)
    ? (codesRes.data as AdminGiftCodeItem[]).map((row) => ({
        ...row,
        discount_value:
          row.discount_value !== null && row.discount_value !== undefined
            ? Number(row.discount_value)
            : null,
        max_discount_sar:
          row.max_discount_sar !== null && row.max_discount_sar !== undefined
            ? Number(row.max_discount_sar)
            : null,
        redemptions: Array.isArray(row.redemptions) ? row.redemptions : [],
      }))
    : [];

  const stores = Array.isArray(storesRes.data)
    ? (storesRes.data as SimpleStoreOption[])
    : [];

  const paidPlans = Array.isArray(plansRes.data)
    ? (plansRes.data as SimplePlanOption[]).map((p) => ({
        ...p,
        price_sar: Number(p.price_sar ?? 0),
      }))
    : [];

  return { codes, stores, paidPlans };
}

export default function AdminGiftCodesPage() {
  const toast = useToast();

  const [codes, setCodes] = useState<AdminGiftCodeItem[]>([]);
  const [stores, setStores] = useState<SimpleStoreOption[]>([]);
  const [paidPlans, setPaidPlans] = useState<SimplePlanOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Filters & Pagination
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Modals
  const [createOpen, setCreateOpen] = useState(false);
  const [generatedCodes, setGeneratedCodes] = useState<string[] | null>(null);
  const [historyItem, setHistoryItem] = useState<AdminGiftCodeItem | null>(
    null
  );
  const [revokeTarget, setRevokeTarget] = useState<AdminGiftCodeItem | null>(
    null
  );
  const [revokeReason, setRevokeReason] = useState("");
  const [revoking, setRevoking] = useState(false);

  // Create Form State
  const [rewardType, setRewardType] =
    useState<GiftCodeRewardType>("plan_activation");
  const [codeMode, setCodeMode] = useState<"auto" | "custom">("auto");
  const [customCode, setCustomCode] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [batchName, setBatchName] = useState("");
  const [selectedPlanId, setSelectedPlanId] = useState("");
  const [durationDays, setDurationDays] = useState(30);
  const [extraSlots, setExtraSlots] = useState(10);
  const [discountType, setDiscountType] =
    useState<GiftCodeDiscountType>("percent");
  const [discountValue, setDiscountValue] = useState("20");
  const [maxDiscountSar, setMaxDiscountSar] = useState("");
  const [applicableTypes, setApplicableTypes] = useState<DepositRequestKind[]>([
    "plan_upgrade",
    "extra_slots",
    "store_featured",
  ]);
  const [bypassEligibility, setBypassEligibility] = useState(false);
  const [maxUses, setMaxUses] = useState(1);
  const [assignedStoreId, setAssignedStoreId] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [note, setNote] = useState("");
  const [creating, setCreating] = useState(false);
  const [confirmCreateOpen, setConfirmCreateOpen] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  async function loadAllData(isRefresh = false) {
    if (isRefresh) setRefreshing(true);
    try {
      const bundle = await fetchAdminGiftCodesBundle();
      setCodes(bundle.codes);
      setStores(bundle.stores);
      setPaidPlans(bundle.paidPlans);
      setSelectedPlanId((prev) =>
        prev || (bundle.paidPlans.length > 0 ? bundle.paidPlans[0].id : "")
      );
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, "تعذر تحميل أكواد الهدايا."));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    let active = true;
    fetchAdminGiftCodesBundle()
      .then((bundle) => {
        if (!active) return;
        setCodes(bundle.codes);
        setStores(bundle.stores);
        setPaidPlans(bundle.paidPlans);
        setSelectedPlanId((prev) =>
          prev || (bundle.paidPlans.length > 0 ? bundle.paidPlans[0].id : "")
        );
      })
      .catch((err: unknown) => {
        if (!active) return;
        toast.error(getErrorMessage(err, "تعذر تحميل أكواد الهدايا."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [toast]);

  const stats = useMemo(() => {
    const active = codes.filter((c) => c.effective_status === "active").length;
    const depleted = codes.filter(
      (c) => c.effective_status === "depleted"
    ).length;
    const totalRedemptions = codes.reduce(
      (sum, c) => sum + Number(c.used_count ?? 0),
      0
    );
    return {
      total: codes.length,
      active,
      depleted,
      totalRedemptions,
    };
  }, [codes]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return codes.filter((item) => {
      if (statusFilter !== "all" && item.effective_status !== statusFilter) {
        return false;
      }
      if (typeFilter !== "all" && item.reward_type !== typeFilter) {
        return false;
      }
      if (!q) return true;
      return (
        item.code.toLowerCase().includes(q) ||
        (item.batch_name || "").toLowerCase().includes(q) ||
        (item.assigned_store_name || "").toLowerCase().includes(q) ||
        (item.note || "").toLowerCase().includes(q)
      );
    });
  }, [codes, statusFilter, typeFilter, searchQuery]);

  const { paginatedItems, safePage } = useMemo(
    () => paginateItems(filtered, page, pageSize),
    [filtered, page, pageSize]
  );

  const resetCreateForm = () => {
    setRewardType("plan_activation");
    setCodeMode("auto");
    setCustomCode("");
    setQuantity(1);
    setBatchName("");
    setDurationDays(30);
    setExtraSlots(10);
    setDiscountType("percent");
    setDiscountValue("20");
    setMaxDiscountSar("");
    setApplicableTypes(["plan_upgrade", "extra_slots", "store_featured"]);
    setBypassEligibility(false);
    setMaxUses(1);
    setAssignedStoreId("");
    setExpiresAt("");
    setNote("");
  };

  const toggleApplicableType = (kind: DepositRequestKind) => {
    setApplicableTypes((prev) =>
      prev.includes(kind) ? prev.filter((k) => k !== kind) : [...prev, kind]
    );
  };

  const handleCopyText = async (text: string, label?: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCode(text);
      toast.success(label || `تم نسخ الكود: ${text}`);
      setTimeout(() => {
        setCopiedCode((prev) => (prev === text ? null : prev));
      }, 1800);
    } catch {
      toast.warning("تعذر النسخ تلقائياً؛ يمكنك التحديد والنسخ يدوياً.");
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (rewardType === "deposit_discount" && applicableTypes.length === 0) {
      toast.warning("يرجى اختيار نوع طلب واحد على الأقل ينطبق عليه الخصم.");
      return;
    }

    const parsedDiscount = parseFloat(discountValue);
    if (
      rewardType === "deposit_discount" &&
      (!Number.isFinite(parsedDiscount) || parsedDiscount <= 0)
    ) {
      toast.warning("يرجى إدخال قيمة خصم صالحة أكبر من صفر.");
      return;
    }

    if (
      rewardType === "deposit_discount" &&
      discountType === "percent" &&
      parsedDiscount > 95
    ) {
      toast.warning(
        "الحد الأقصى للخصم على السند هو 95%. للتفعيل المجاني الكامل اختر نوع «تفعيل فوري»."
      );
      return;
    }

    setConfirmCreateOpen(true);
  };

  const executeCreateGiftCodes = async () => {
    const parsedDiscount = parseFloat(discountValue);
    const parsedMaxDiscount = maxDiscountSar.trim()
      ? parseFloat(maxDiscountSar)
      : null;

    setCreating(true);
    try {
      const db = createClient();
      const { data, error } = await db.rpc("admin_create_platform_gift_codes", {
        p_reward_type: rewardType,
        p_custom_code:
          codeMode === "custom" ? normalizeGiftCodeInput(customCode) : null,
        p_quantity: codeMode === "custom" ? 1 : Math.max(1, quantity),
        p_batch_name: batchName.trim() || null,
        p_plan_id:
          rewardType === "plan_activation" ? selectedPlanId || null : null,
        p_duration_days:
          rewardType === "plan_activation" || rewardType === "store_featured"
            ? Math.max(1, durationDays)
            : null,
        p_extra_slots:
          rewardType === "extra_slots" ? Math.max(1, extraSlots) : null,
        p_discount_type:
          rewardType === "deposit_discount" ? discountType : null,
        p_discount_value:
          rewardType === "deposit_discount" ? parsedDiscount : null,
        p_max_discount_sar:
          rewardType === "deposit_discount" &&
          discountType === "percent" &&
          parsedMaxDiscount &&
          parsedMaxDiscount > 0
            ? parsedMaxDiscount
            : null,
        p_applicable_request_types:
          rewardType === "deposit_discount" ? applicableTypes : null,
        p_bypass_eligibility:
          rewardType === "store_featured" ? bypassEligibility : false,
        p_max_uses: Math.max(1, maxUses),
        p_assigned_store_id: assignedStoreId || null,
        p_expires_at: expiresAt ? new Date(expiresAt).toISOString() : null,
        p_note: note.trim() || null,
      });

      if (error) throw error;

      const createdList = Array.isArray(data?.codes)
        ? (data.codes as string[])
        : [];
      setConfirmCreateOpen(false);
      setCreateOpen(false);
      resetCreateForm();
      setGeneratedCodes(createdList);
      toast.success(
        createdList.length > 1
          ? `تم توليد ${createdList.length} كود هدية بنجاح.`
          : `تم إنشاء الكود ${createdList[0] || ""} بنجاح.`
      );
      void loadAllData(true);
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, "تعذر إنشاء الكود."));
    } finally {
      setCreating(false);
    }
  };

  const handleConfirmRevoke = async () => {
    if (!revokeTarget) return;
    setRevoking(true);
    try {
      const db = createClient();
      const { error } = await db.rpc("admin_revoke_platform_gift_code", {
        p_code_id: revokeTarget.id,
        p_reason: revokeReason.trim() || null,
      });
      if (error) throw error;
      toast.success(`تم إيقاف الكود ${revokeTarget.code} بنجاح.`);
      setRevokeTarget(null);
      setRevokeReason("");
      void loadAllData(true);
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, "تعذر إيقاف الكود."));
    } finally {
      setRevoking(false);
    }
  };

  return (
    <AdminShell active="/admin/gift-codes">
      <div className="mx-auto max-w-7xl px-4 py-6 md:px-8 md:py-8">
        {/* رأس الصفحة */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-black text-slate-900">
              <Gift size={24} className="text-emerald-600" />
              أكواد وبطاقات الهدايا للمتاجر
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              إنشاء بطاقات تفعيل فورية للباقات والتوثيق وحصص المنتجات (بتمديد
              تراكمي)، أو أكواد خصم على سندات الإيداع.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadAllData(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 transition cursor-pointer disabled:opacity-60"
            >
              <RefreshCw
                size={15}
                className={refreshing ? "animate-spin" : ""}
              />
              تحديث
            </button>
            <Button
              type="button"
              onClick={() => {
                resetCreateForm();
                setCreateOpen(true);
              }}
            >
              <Plus size={16} />
              إنشاء كود / دفعة جديدة
            </Button>
          </div>
        </div>

        {/* بطاقات ملخصة */}
        <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Card className="p-4">
            <p className="text-xs font-bold text-slate-500">إجمالي الأكواد</p>
            <p className="mt-1.5 text-2xl font-black text-slate-900">
              {stats.total}
            </p>
          </Card>
          <Card className="p-4">
            <p className="text-xs font-bold text-emerald-600">أكواد نشطة</p>
            <p className="mt-1.5 text-2xl font-black text-emerald-700">
              {stats.active}
            </p>
          </Card>
          <Card className="p-4">
            <p className="text-xs font-bold text-slate-500">مستخدمة بالكامل</p>
            <p className="mt-1.5 text-2xl font-black text-slate-800">
              {stats.depleted}
            </p>
          </Card>
          <Card className="p-4">
            <p className="text-xs font-bold text-sky-600">
              إجمالي عمليات الاستخدام
            </p>
            <p className="mt-1.5 text-2xl font-black text-sky-700">
              {stats.totalRedemptions}
            </p>
          </Card>
        </div>

        {/* فلاتر البحث والحالة والنوع */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["all", "الكل"],
                ["active", "نشط"],
                ["depleted", "مستخدم بالكامل"],
                ["expired", "منتهي"],
                ["revoked", "موقوف"],
              ] as Array<[StatusFilter, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setStatusFilter(key);
                  setPage(1);
                }}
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

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={typeFilter}
              onChange={(e) => {
                setTypeFilter(e.target.value as TypeFilter);
                setPage(1);
              }}
              className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 outline-emerald-500"
            >
              <option value="all">كل الأنواع</option>
              <option value="plan_activation">تفعيل / تمديد باقة</option>
              <option value="extra_slots">حصص منتجات إضافية</option>
              <option value="store_featured">توثيق وتمييز المتجر</option>
              <option value="deposit_discount">خصم على سند الإيداع</option>
            </select>

            <div className="relative">
              <Search
                size={14}
                className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="بحث بالكود أو الدفعة أو المتجر..."
                className="h-9 w-56 rounded-xl border border-slate-200 bg-white pr-9 pl-3 text-xs outline-emerald-500"
              />
            </div>
          </div>
        </div>

        {/* جدول الأكواد */}
        <Card className="mt-5 overflow-hidden">
          {loading ? (
            <div className="p-10 text-center text-sm font-bold text-slate-400">
              جارٍ تحميل أكواد الهدايا...
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-14 text-slate-400">
              <Gift size={36} className="text-slate-200" />
              <p className="text-sm font-bold">
                لا توجد أكواد هدايا مطابقة حالياً.
              </p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  resetCreateForm();
                  setCreateOpen(true);
                }}
              >
                <Plus size={14} /> إنشاء أول كود هدية
              </Button>
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[880px] text-right text-sm">
                  <thead className="border-b border-slate-100 bg-slate-50/80 text-xs font-bold text-slate-500">
                    <tr>
                      <th className="px-4 py-3">الكود والدفعة</th>
                      <th className="px-4 py-3">النوع والمكافأة</th>
                      <th className="px-4 py-3">الاستخدام</th>
                      <th className="px-4 py-3">التخصيص والصلاحية</th>
                      <th className="px-4 py-3">الحالة</th>
                      <th className="px-4 py-3 text-left">إجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {paginatedItems.map((item) => {
                      const typeMeta = REWARD_TYPE_META[item.reward_type];
                      const statusMeta = STATUS_BADGES[item.effective_status];

                      return (
                        <tr
                          key={item.id}
                          className="hover:bg-slate-50/70 transition-colors"
                        >
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2">
                              <span
                                dir="ltr"
                                className="rounded-lg bg-slate-900 px-2.5 py-1 font-mono text-xs font-black tracking-wide text-white"
                              >
                                {item.code}
                              </span>
                              <button
                                type="button"
                                onClick={() => void handleCopyText(item.code)}
                                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                                title="نسخ الكود"
                              >
                                {copiedCode === item.code ? (
                                  <Check
                                    size={14}
                                    className="text-emerald-600"
                                  />
                                ) : (
                                  <Copy size={14} />
                                )}
                              </button>
                            </div>
                            {item.batch_name && (
                              <p className="mt-1 text-[11px] font-bold text-slate-500">
                                الدفعة: {item.batch_name}
                              </p>
                            )}
                            {item.note && (
                              <p className="mt-0.5 max-w-[230px] truncate text-[11px] text-slate-400">
                                {item.note}
                              </p>
                            )}
                          </td>

                          <td className="px-4 py-3">
                            <span
                              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-black ${typeMeta.badgeClass}`}
                            >
                              {renderTypeIcon(item.reward_type)}
                              {typeMeta.shortLabel}
                            </span>
                            <p className="mt-1 text-xs font-bold text-slate-800">
                              {formatGiftRewardSummary(item)}
                            </p>
                            {item.reward_type === "store_featured" &&
                              item.bypass_eligibility && (
                                <p className="mt-0.5 text-[10px] font-bold text-sky-600">
                                  يتجاوز شروط أهلية التوثيق
                                </p>
                              )}
                            {item.reward_type === "deposit_discount" && (
                              <p className="mt-0.5 text-[10px] text-slate-500">
                                ينطبق على:{" "}
                                {(item.applicable_request_types || [])
                                  .map(
                                    (t) =>
                                      DEPOSIT_REQUEST_TYPE_LABELS[t] || t
                                  )
                                  .join(" · ")}
                              </p>
                            )}
                          </td>

                          <td className="px-4 py-3 text-xs font-black text-slate-800 whitespace-nowrap">
                            {item.used_count} / {item.max_uses}
                            <div className="mt-1 h-1.5 w-20 overflow-hidden rounded-full bg-slate-100">
                              <div
                                className="h-full rounded-full bg-emerald-500"
                                style={{
                                  width: `${Math.min(
                                    100,
                                    Math.round(
                                      (item.used_count /
                                        Math.max(1, item.max_uses)) *
                                        100
                                    )
                                  )}%`,
                                }}
                              />
                            </div>
                          </td>

                          <td className="px-4 py-3 text-xs text-slate-600">
                            {item.assigned_store_name ? (
                              <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700">
                                <Store size={12} />
                                {item.assigned_store_name}
                              </span>
                            ) : (
                              <span className="text-[11px] font-bold text-slate-400">
                                متاح لأي متجر
                              </span>
                            )}
                            <p className="mt-1 flex items-center gap-1 text-[11px] text-slate-500">
                              <Clock size={11} />
                              {item.expires_at
                                ? `ينتهي: ${formatGiftDateAr(item.expires_at)}`
                                : "صلاحية مفتوحة"}
                            </p>
                          </td>

                          <td className="px-4 py-3 whitespace-nowrap">
                            <span
                              className={`inline-flex rounded-full px-2.5 py-1 text-xs font-black ${statusMeta.className}`}
                            >
                              {statusMeta.label}
                            </span>
                          </td>

                          <td className="px-4 py-3 text-left whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setHistoryItem(item)}
                                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                              >
                                <History size={13} />
                                السجل ({item.redemptions.length})
                              </button>
                              {item.effective_status === "active" && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRevokeTarget(item);
                                    setRevokeReason("");
                                  }}
                                  className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-bold text-rose-600 hover:bg-rose-50 cursor-pointer"
                                >
                                  <Ban size={13} />
                                  إيقاف
                                </button>
                              )}
                            </div>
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

      {/* مودال إنشاء كود / دفعة جديدة */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-3 backdrop-blur-xs md:p-6"
          onClick={() => !creating && setCreateOpen(false)}
          dir="rtl"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
              <div className="flex items-center gap-2.5">
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-emerald-50 text-emerald-600">
                  <Gift size={18} />
                </span>
                <div>
                  <h2 className="text-lg font-black text-slate-900">
                    إنشاء كود أو دفعة هدايا جديدة
                  </h2>
                  <p className="text-xs text-slate-500">
                    يدعم التمديد التراكمي تلقائياً للاشتراكات والتوثيق الساري.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                disabled={creating}
                className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X size={20} />
              </button>
            </div>

            <form
              onSubmit={handleCreateSubmit}
              className="flex-1 space-y-5 overflow-y-auto p-6"
            >
              {/* 1. اختيار نوع المكافأة */}
              <div>
                <label className="mb-2 block text-xs font-black text-slate-700">
                  نوع البطاقة / الكود
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  {(
                    [
                      "plan_activation",
                      "extra_slots",
                      "store_featured",
                      "deposit_discount",
                    ] as GiftCodeRewardType[]
                  ).map((t) => {
                    const active = rewardType === t;
                    return (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setRewardType(t)}
                        className={`flex items-center gap-2 rounded-2xl border p-3 text-right text-xs font-black transition cursor-pointer ${
                          active
                            ? "border-emerald-500 bg-emerald-50/70 text-emerald-900 ring-1 ring-emerald-500"
                            : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        <span
                          className={`grid h-8 w-8 shrink-0 place-items-center rounded-xl ${
                            active
                              ? "bg-emerald-600 text-white"
                              : "bg-slate-100 text-slate-500"
                          }`}
                        >
                          {renderTypeIcon(t)}
                        </span>
                        <span>{REWARD_TYPE_META[t].label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 2. تفاصيل المكافأة حسب النوع */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-4">
                {rewardType === "plan_activation" && (
                  <>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-bold text-slate-700">
                          الباقة المستهدفة
                        </label>
                        <select
                          value={selectedPlanId}
                          onChange={(e) => setSelectedPlanId(e.target.value)}
                          className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold outline-emerald-500"
                        >
                          {paidPlans.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} ({p.price_sar} ر.س)
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-bold text-slate-700">
                          مدة التفعيل / التمديد (بالأيام)
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={1825}
                          required
                          value={durationDays}
                          onChange={(e) =>
                            setDurationDays(Math.max(1, Number(e.target.value)))
                          }
                          className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold outline-emerald-500"
                        />
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {[30, 90, 180, 365].map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => setDurationDays(d)}
                          className={`rounded-lg px-3 py-1 text-xs font-bold cursor-pointer ${
                            durationDays === d
                              ? "bg-emerald-600 text-white"
                              : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                          }`}
                        >
                          {d === 365 ? "سنة (365 يوماً)" : `${d} يوماً`}
                        </button>
                      ))}
                    </div>
                  </>
                )}

                {rewardType === "extra_slots" && (
                  <>
                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-700">
                        عدد المنتجات الإضافية الممنوحة
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={1000}
                        required
                        value={extraSlots}
                        onChange={(e) =>
                          setExtraSlots(Math.max(1, Number(e.target.value)))
                        }
                        className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold outline-emerald-500"
                      />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {[10, 20, 30, 50, 100].map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => setExtraSlots(s)}
                          className={`rounded-lg px-3 py-1 text-xs font-bold cursor-pointer ${
                            extraSlots === s
                              ? "bg-violet-600 text-white"
                              : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                          }`}
                        >
                          +{s} منتج
                        </button>
                      ))}
                    </div>
                  </>
                )}

                {rewardType === "store_featured" && (
                  <>
                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-700">
                        مدة التوثيق والتمييز (بالأيام)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={1825}
                        required
                        value={durationDays}
                        onChange={(e) =>
                          setDurationDays(Math.max(1, Number(e.target.value)))
                        }
                        className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold outline-emerald-500"
                      />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {[14, 30, 90, 365].map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => setDurationDays(d)}
                          className={`rounded-lg px-3 py-1 text-xs font-bold cursor-pointer ${
                            durationDays === d
                              ? "bg-sky-600 text-white"
                              : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                          }`}
                        >
                          {d === 365 ? "سنة (365 يوماً)" : `${d} يوماً`}
                        </button>
                      ))}
                    </div>
                    <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-white p-3 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={bypassEligibility}
                        onChange={(e) => setBypassEligibility(e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded accent-sky-600"
                      />
                      <span>
                        <strong className="block text-slate-800">
                          تجاوز شروط أهلية التوثيق (للهدايا والشراكات الخاصة)
                        </strong>
                        <span className="text-slate-500">
                          إذا كان غير مفعّل، سيلتزم المتجر بشروط الأهلية المعتمدة
                          (الباقة الاحترافية، العمر، الطلبات، المنتجات، اكتمال
                          الهوية).
                        </span>
                      </span>
                    </label>
                  </>
                )}

                {rewardType === "deposit_discount" && (
                  <>
                    <div className="grid gap-3 sm:grid-cols-3">
                      <div>
                        <label className="mb-1 block text-xs font-bold text-slate-700">
                          نوع الخصم
                        </label>
                        <select
                          value={discountType}
                          onChange={(e) =>
                            setDiscountType(
                              e.target.value as GiftCodeDiscountType
                            )
                          }
                          className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold outline-emerald-500"
                        >
                          <option value="percent">نسبة مئوية (%)</option>
                          <option value="fixed_sar">مبلغ ثابت (ر.س)</option>
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-bold text-slate-700">
                          قيمة الخصم{" "}
                          {discountType === "percent" ? "(%)" : "(ر.س)"}
                        </label>
                        <input
                          type="number"
                          step="0.5"
                          min={0.5}
                          max={discountType === "percent" ? 95 : 10000}
                          required
                          value={discountValue}
                          onChange={(e) => setDiscountValue(e.target.value)}
                          className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold outline-emerald-500"
                        />
                      </div>
                      {discountType === "percent" && (
                        <div>
                          <label className="mb-1 block text-xs font-bold text-slate-700">
                            سقف الخصم ر.س (اختياري)
                          </label>
                          <input
                            type="number"
                            step="1"
                            min={1}
                            value={maxDiscountSar}
                            onChange={(e) => setMaxDiscountSar(e.target.value)}
                            placeholder="بلا حد"
                            className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-emerald-500"
                          />
                        </div>
                      )}
                    </div>

                    <div>
                      <p className="mb-1.5 text-xs font-bold text-slate-700">
                        أنواع الطلبات التي يقبلها كود الخصم:
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {(
                          [
                            "plan_upgrade",
                            "extra_slots",
                            "store_featured",
                          ] as DepositRequestKind[]
                        ).map((kind) => {
                          const checked = applicableTypes.includes(kind);
                          return (
                            <button
                              key={kind}
                              type="button"
                              onClick={() => toggleApplicableType(kind)}
                              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                                checked
                                  ? "border-amber-400 bg-amber-50 text-amber-900"
                                  : "border-slate-200 bg-white text-slate-500"
                              }`}
                            >
                              {checked && <Check size={13} />}
                              {DEPOSIT_REQUEST_TYPE_LABELS[kind]}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </>
                )}
              </div>

              {/* 3. إعدادات التوليد والاستخدام */}
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-bold text-slate-700">
                    طريقة إنشاء الكود
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setCodeMode("auto")}
                      className={`h-10 rounded-xl border text-xs font-bold cursor-pointer ${
                        codeMode === "auto"
                          ? "border-slate-900 bg-slate-900 text-white"
                          : "border-slate-200 bg-white text-slate-600"
                      }`}
                    >
                      توليد عشوائي آمن
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCodeMode("custom");
                        setQuantity(1);
                      }}
                      className={`h-10 rounded-xl border text-xs font-bold cursor-pointer ${
                        codeMode === "custom"
                          ? "border-slate-900 bg-slate-900 text-white"
                          : "border-slate-200 bg-white text-slate-600"
                      }`}
                    >
                      كود مخصص (حملة)
                    </button>
                  </div>
                </div>

                {codeMode === "custom" ? (
                  <div>
                    <label className="mb-1.5 block text-xs font-bold text-slate-700">
                      نص الكود المخصص (إنجليزي وأرقام)
                    </label>
                    <input
                      type="text"
                      required
                      dir="ltr"
                      maxLength={32}
                      value={customCode}
                      onChange={(e) =>
                        setCustomCode(normalizeGiftCodeInput(e.target.value))
                      }
                      placeholder="مثال: RAMADAN30"
                      className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-left font-mono text-sm font-black uppercase outline-emerald-500"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="mb-1.5 block text-xs font-bold text-slate-700">
                      عدد الأكواد في الدفعة (1 إلى 100)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      required
                      value={quantity}
                      onChange={(e) =>
                        setQuantity(
                          Math.min(100, Math.max(1, Number(e.target.value)))
                        )
                      }
                      className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold outline-emerald-500"
                    />
                  </div>
                )}

                <div>
                  <label className="mb-1.5 block text-xs font-bold text-slate-700">
                    حد الاستخدام لكل كود
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={10000}
                    required
                    value={maxUses}
                    onChange={(e) =>
                      setMaxUses(Math.max(1, Number(e.target.value)))
                    }
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold outline-emerald-500"
                  />
                  <p className="mt-1 text-[11px] text-slate-400">
                    1 لبطاقة فردية، أو أكثر لأكواد الحملات (كل متجر يستخدمه مرة
                    واحدة).
                  </p>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-bold text-slate-700">
                    اسم الدفعة / الحملة (اختياري)
                  </label>
                  <input
                    type="text"
                    value={batchName}
                    onChange={(e) => setBatchName(e.target.value)}
                    placeholder="مثال: دفعة موزعي صنعاء - مارس"
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-emerald-500"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-bold text-slate-700">
                    تخصيص لمتجر محدد (اختياري)
                  </label>
                  <select
                    value={assignedStoreId}
                    onChange={(e) => setAssignedStoreId(e.target.value)}
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold outline-emerald-500"
                  >
                    <option value="">متاح لأي متجر</option>
                    {stores.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.slug})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-bold text-slate-700">
                    تاريخ انتهاء الصلاحية (اختياري)
                  </label>
                  <input
                    type="datetime-local"
                    value={expiresAt}
                    onChange={(e) => setExpiresAt(e.target.value)}
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs outline-emerald-500"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-700">
                  ملاحظة إدارية داخلية (اختياري)
                </label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="مثال: هدية ترحيبية للتجار الجدد أو تعويض..."
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-emerald-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 pt-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setCreateOpen(false)}
                  disabled={creating}
                >
                  إلغاء
                </Button>
                <Button type="submit" disabled={creating}>
                  <Gift size={16} />
                  {creating
                    ? "جارٍ التوليد..."
                    : codeMode === "auto" && quantity > 1
                    ? `توليد ${quantity} كود الآن`
                    : "إنشاء الكود الآن"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* مودال عرض الأكواد المُولّدة للنسخ السريع */}
      {generatedCodes && generatedCodes.length > 0 && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-xs"
          dir="rtl"
        >
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl">
            <div className="flex items-center gap-2.5 text-emerald-700">
              <CheckCircle2 size={24} />
              <h3 className="text-lg font-black text-slate-900">
                تم توليد {generatedCodes.length === 1 ? "الكود" : "الأكواد"}{" "}
                بنجاح
              </h3>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              انسخ الأكواد الآن لتسليمها للمتاجر أو الموزعين.
            </p>

            <div className="mt-4 max-h-60 space-y-1.5 overflow-y-auto rounded-2xl border border-slate-200 bg-slate-50 p-3">
              {generatedCodes.map((c) => (
                <div
                  key={c}
                  className="flex items-center justify-between rounded-xl bg-white px-3 py-2 shadow-2xs"
                >
                  <span
                    dir="ltr"
                    className="font-mono text-sm font-black text-slate-900"
                  >
                    {c}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyText(c)}
                    className="rounded-lg px-2 py-1 text-xs font-bold text-emerald-700 hover:bg-emerald-50 cursor-pointer"
                  >
                    نسخ
                  </button>
                </div>
              ))}
            </div>

            <div className="mt-5 flex items-center gap-2">
              <Button
                type="button"
                className="flex-1"
                onClick={() =>
                  void handleCopyText(
                    generatedCodes.join("\n"),
                    `تم نسخ جميع الأكواد (${generatedCodes.length}).`
                  )
                }
              >
                <Copy size={15} />
                نسخ الكل ({generatedCodes.length})
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => setGeneratedCodes(null)}
              >
                إغلاق
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* مودال سجل استخدام الكود */}
      {historyItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-xs"
          onClick={() => setHistoryItem(null)}
          dir="rtl"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[85vh] w-full max-w-xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
              <div>
                <h3 className="text-base font-black text-slate-900">
                  سجل استخدام الكود{" "}
                  <span dir="ltr" className="font-mono text-emerald-700">
                    {historyItem.code}
                  </span>
                </h3>
                <p className="text-xs text-slate-500">
                  {formatGiftRewardSummary(historyItem)} ·{" "}
                  {historyItem.used_count} / {historyItem.max_uses} مستخدم
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryItem(null)}
                className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {historyItem.redemptions.length === 0 ? (
                <p className="rounded-2xl bg-slate-50 py-10 text-center text-xs font-bold text-slate-400">
                  لم يُستخدم هذا الكود من قِبل أي متجر بعد.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {historyItem.redemptions.map((r) => (
                    <div
                      key={r.id}
                      className="flex items-start justify-between gap-3 rounded-2xl border border-slate-100 bg-slate-50/70 p-3.5 text-xs"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-black text-slate-900">
                            {r.store_name}
                          </span>
                          {r.store_slug && (
                            <Link
                              href={`/store/${r.store_slug}`}
                              target="_blank"
                              className="text-[11px] font-bold text-emerald-700 hover:underline"
                            >
                              فتح المتجر
                            </Link>
                          )}
                        </div>
                        <p className="mt-1 text-[11px] text-slate-500">
                          {formatGiftDateTimeAr(r.created_at)}
                          {r.discount_applied_sar > 0 &&
                            ` · خصم ${r.discount_applied_sar} ر.س`}
                        </p>
                      </div>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-black ${
                          r.status === "applied"
                            ? "bg-emerald-50 text-emerald-700"
                            : r.status === "reserved"
                            ? "bg-amber-50 text-amber-700"
                            : "bg-slate-200 text-slate-600"
                        }`}
                      >
                        {r.status === "applied"
                          ? "مفعّل"
                          : r.status === "reserved"
                          ? "محجوز مع سند"
                          : "مُحرر (سند مرفوض)"}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* مودال تأكيد إيقاف كود */}
      {revokeTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-xs"
          onClick={() => !revoking && setRevokeTarget(null)}
          dir="rtl"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl"
          >
            <h3 className="text-lg font-black text-slate-900">
              إيقاف الكود{" "}
              <span dir="ltr" className="font-mono text-rose-600">
                {revokeTarget.code}
              </span>
            </h3>
            <p className="mt-1 text-xs leading-5 text-slate-500">
              لن يتمكن أي متجر من استخدام هذا الكود بعد إيقافه (لا يؤثر ذلك على
              المتاجر التي فعّلته سابقاً).
            </p>
            <input
              type="text"
              value={revokeReason}
              onChange={(e) => setRevokeReason(e.target.value)}
              placeholder="سبب الإيقاف (اختياري)..."
              className="mt-4 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-rose-500 focus:bg-white"
            />
            <div className="mt-5 flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setRevokeTarget(null)}
                disabled={revoking}
              >
                إلغاء
              </Button>
              <Button
                type="button"
                onClick={() => void handleConfirmRevoke()}
                disabled={revoking}
                className="bg-rose-600 hover:bg-rose-700"
              >
                <Ban size={15} />
                {revoking ? "جارٍ الإيقاف..." : "تأكيد الإيقاف"}
              </Button>
            </div>
          </div>
        </div>
      )}
      <ConfirmationModal
        isOpen={confirmCreateOpen}
        onClose={() => !creating && setConfirmCreateOpen(false)}
        onConfirm={() => void executeCreateGiftCodes()}
        title="تأكيد إنشاء أكواد الهدايا"
        description={`سيتم إنشاء ${
          codeMode === "custom"
            ? `الكود المخصص (${normalizeGiftCodeInput(customCode) || "—"})`
            : `${Math.max(1, quantity)} كود تلقائي`
        } من نوع «${REWARD_TYPE_META[rewardType].shortLabel}» بحد أقصى ${Math.max(
          1,
          maxUses
        )} استخدام لكل كود.`}
        confirmText="تأكيد الإنشاء"
        variant="success"
        isLoading={creating}
      />
    </AdminShell>
  );
}
