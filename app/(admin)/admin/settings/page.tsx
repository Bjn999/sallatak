"use client";

import { useEffect, useMemo, useState } from "react";
import {
  BadgeCheck,
  CheckCircle2,
  Edit3,
  ExternalLink,
  Landmark,
  MessageCircle,
  Plus,
  ReceiptText,
  RefreshCw,
  Send,
  Settings,
  Smartphone,
  ToggleLeft,
  ToggleRight,
  Trash2,
  Wallet,
  X,
} from "lucide-react";
import Link from "next/link";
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
  DEFAULT_DEPOSIT_FLOW,
  DEFAULT_FEATURED_PRICING,
  DEFAULT_UNIFIED_TRANSFER,
  parseDepositFlowConfig,
  parseFeaturedPricing,
  parseUnifiedTransferConfig,
  type DepositFlowConfig,
  type DepositFlowMode,
  type FeaturedPricingConfig,
  type UnifiedTransferConfig,
} from "@/lib/store-utils";
import {
  DEFAULT_MOBILE_APP_RELEASE,
  parseMobileAppReleaseConfig,
  type MobileAppReleaseConfig,
} from "@/lib/mobile-app";
import { getErrorMessage } from "@/lib/utils";

type PaymentAccountCurrency = "SAR" | "YER" | "USD" | "ANY";

function formatAccountCurrency(code: string): string {
  switch (code) {
    case "ANY":
      return "أي عملة";
    case "SAR":
      return "ر.س";
    case "YER":
      return "ر.ي";
    case "USD":
      return "دولار";
    default:
      return code;
  }
}

type PaymentAccountRow = {
  id: string;
  bank_name: string;
  account_type: "bank" | "wallet";
  account_holder: string;
  account_number: string;
  currency: PaymentAccountCurrency;
  notes: string | null;
  is_active: boolean;
  sort_order: number;
};

type GeneralSettings = {
  support_whatsapp: string;
  support_email: string;
  deposit_instructions: string;
};

type SettingsTab = "payments" | "featured" | "mobile_app" | "general";

async function fetchSettingsData(): Promise<{
  accounts: PaymentAccountRow[];
  general: GeneralSettings;
  featuredPricing: FeaturedPricingConfig;
  unifiedTransfer: UnifiedTransferConfig;
  depositFlow: DepositFlowConfig;
  mobileRelease: MobileAppReleaseConfig;
}> {
  const db = createClient();
  const [
    { data: accData, error: accErr },
    { data: settingsData },
    { data: featuredData },
    { data: transferData },
    { data: flowData },
    { data: mobileData },
  ] = await Promise.all([
    db
      .from("payment_accounts")
      .select(
        "id, bank_name, account_type, account_holder, account_number, currency, notes, is_active, sort_order"
      )
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true }),
    db
      .from("platform_settings")
      .select("value")
      .eq("key", "general")
      .maybeSingle(),
    db
      .from("platform_settings")
      .select("value")
      .eq("key", "featured_pricing")
      .maybeSingle(),
    db
      .from("platform_settings")
      .select("value")
      .eq("key", "unified_transfer")
      .maybeSingle(),
    db
      .from("platform_settings")
      .select("value")
      .eq("key", "deposit_flow")
      .maybeSingle(),
    db
      .from("platform_settings")
      .select("value")
      .eq("key", "mobile_app_release")
      .maybeSingle(),
  ]);

  if (accErr) throw accErr;

  const rawGen = (settingsData?.value || {}) as Partial<GeneralSettings>;
  const general: GeneralSettings = {
    support_whatsapp: rawGen.support_whatsapp || "",
    support_email: rawGen.support_email || "",
    deposit_instructions:
      rawGen.deposit_instructions ||
      "يرجى التحويل إلى أحد الحسابات المعتمدة ثم رفع صورة واضحة لسند الإيداع ليتم التفعيل.",
  };

  return {
    accounts: ((accData || []) as PaymentAccountRow[]).map((a) => ({
      ...a,
      is_active: Boolean(a.is_active),
      sort_order: Number(a.sort_order ?? 0),
    })),
    general,
    featuredPricing: parseFeaturedPricing(featuredData?.value),
    unifiedTransfer: parseUnifiedTransferConfig(transferData?.value),
    depositFlow: parseDepositFlowConfig(flowData?.value, general.support_whatsapp),
    mobileRelease: parseMobileAppReleaseConfig(mobileData?.value),
  };
}

function PaymentAccountModalBody({
  account,
  onClose,
  onSaved,
}: {
  account: PaymentAccountRow | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const toast = useToast();
  const isEdit = Boolean(account);

  const [bankName, setBankName] = useState(account?.bank_name || "");
  const [accountType, setAccountType] = useState<"bank" | "wallet">(
    account?.account_type || "bank"
  );
  const [accountHolder, setAccountHolder] = useState(
    account?.account_holder || ""
  );
  const [accountNumber, setAccountNumber] = useState(
    account?.account_number || ""
  );
  const [currency, setCurrency] = useState<PaymentAccountCurrency>(
    account?.currency || "SAR"
  );
  const [notes, setNotes] = useState(account?.notes || "");
  const [sortOrder, setSortOrder] = useState(String(account?.sort_order ?? 1));
  const [isActive, setIsActive] = useState(account?.is_active ?? true);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    if (bankName.trim().length < 2) {
      toast.warning("يرجى إدخال اسم البنك أو المحفظة.");
      return;
    }
    if (accountHolder.trim().length < 2) {
      toast.warning("يرجى إدخال اسم صاحب الحساب.");
      return;
    }
    if (accountNumber.trim().length < 3) {
      toast.warning("يرجى إدخال رقم الحساب أو المحفظة.");
      return;
    }

    setSaving(true);
    try {
      const db = createClient();
      const parsedSort = parseInt(sortOrder, 10);
      const payload = {
        bank_name: bankName.trim(),
        account_type: accountType,
        account_holder: accountHolder.trim(),
        account_number: accountNumber.trim(),
        currency,
        notes: notes.trim() || null,
        sort_order: Number.isFinite(parsedSort) ? parsedSort : 0,
        is_active: isActive,
        updated_at: new Date().toISOString(),
      };

      if (isEdit && account) {
        const { error } = await db
          .from("payment_accounts")
          .update(payload)
          .eq("id", account.id);
        if (error) throw error;

        await db.rpc("log_admin_action", {
          p_action: "update_payment_account",
          p_target_type: "payment_account",
          p_target_id: account.id,
          p_details: {
            bank_name: payload.bank_name,
            account_number: payload.account_number,
            is_active: payload.is_active,
          },
        });
        toast.success(`تم تحديث حساب "${payload.bank_name}" بنجاح.`);
      } else {
        const { data: inserted, error } = await db
          .from("payment_accounts")
          .insert(payload)
          .select("id")
          .single();
        if (error) throw error;

        await db.rpc("log_admin_action", {
          p_action: "create_payment_account",
          p_target_type: "payment_account",
          p_target_id: inserted?.id || null,
          p_details: {
            bank_name: payload.bank_name,
            account_number: payload.account_number,
          },
        });
        toast.success(`تمت إضافة حساب "${payload.bank_name}" بنجاح.`);
      }

      await onSaved();
      onClose();
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, "تعذر حفظ حساب الدفع."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-xs"
      dir="rtl"
    >
      <div className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <h2 className="text-lg font-black text-slate-900">
            {isEdit ? "تعديل حساب الدفع" : "إضافة حساب بنكي أو محفظة"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
            aria-label="إغلاق"
          >
            <X size={20} />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex-1 space-y-4 overflow-y-auto p-6"
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-xs font-bold text-slate-700">
              اسم البنك أو المحفظة
              <input
                type="text"
                required
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                placeholder="مثال: بنك الكريمي / محفظة جوالي"
                className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-emerald-500 focus:bg-white"
              />
            </label>

            <label className="block text-xs font-bold text-slate-700">
              النوع
              <select
                value={accountType}
                onChange={(e) =>
                  setAccountType(e.target.value as "bank" | "wallet")
                }
                className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-emerald-500"
              >
                <option value="bank">حساب بنكي</option>
                <option value="wallet">محفظة إلكترونية</option>
              </select>
            </label>

            <label className="block text-xs font-bold text-slate-700">
              اسم صاحب الحساب
              <input
                type="text"
                required
                value={accountHolder}
                onChange={(e) => setAccountHolder(e.target.value)}
                placeholder="الاسم الكامل للمستفيد"
                className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-emerald-500 focus:bg-white"
              />
            </label>

            <label className="block text-xs font-bold text-slate-700">
              رقم الحساب / المحفظة
              <input
                type="text"
                required
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value)}
                placeholder="123456789"
                className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-sm outline-emerald-500 focus:bg-white"
                dir="ltr"
              />
            </label>

            <label className="block text-xs font-bold text-slate-700">
              عملة الحساب
              <select
                value={currency}
                onChange={(e) =>
                  setCurrency(e.target.value as PaymentAccountCurrency)
                }
                className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-emerald-500"
              >
                <option value="SAR">ريال سعودي (SAR)</option>
                <option value="ANY">أي عملة (محفظة / حساب متعدد العملات)</option>
                <option value="YER">ريال يمني (YER)</option>
                <option value="USD">دولار أمريكي (USD)</option>
              </select>
            </label>

            <label className="block text-xs font-bold text-slate-700">
              ترتيب العرض
              <input
                type="number"
                value={sortOrder}
                onChange={(e) => setSortOrder(e.target.value)}
                className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-emerald-500 focus:bg-white"
                dir="ltr"
              />
            </label>

            <label className="block text-xs font-bold text-slate-700 sm:col-span-2">
              ملاحظات إضافية للتاجر (اختياري)
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="مثال: حساب رقم مميز أو تحويل سريع..."
                className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-emerald-500 focus:bg-white"
              />
            </label>
          </div>

          <label className="flex items-center justify-between rounded-2xl border border-slate-200 px-4 py-3 cursor-pointer">
            <span className="text-xs font-bold text-slate-700">
              إظهار الحساب للتجار في شاشات الترقية وشراء الحزم
            </span>
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="h-5 w-5 accent-emerald-600 cursor-pointer"
            />
          </label>

          <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={saving}
            >
              إلغاء
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "جارٍ الحفظ..." : isEdit ? "حفظ التعديلات" : "إضافة الحساب"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function AdminSettingsPage() {
  const toast = useToast();
  const [tab, setTab] = useState<SettingsTab>("payments");
  const [accounts, setAccounts] = useState<PaymentAccountRow[]>([]);
  const [general, setGeneral] = useState<GeneralSettings>({
    support_whatsapp: "",
    support_email: "",
    deposit_instructions: "",
  });
  const [featuredPricing, setFeaturedPricing] =
    useState<FeaturedPricingConfig>(DEFAULT_FEATURED_PRICING);
  const [unifiedTransfer, setUnifiedTransfer] = useState<UnifiedTransferConfig>(
    DEFAULT_UNIFIED_TRANSFER
  );
  const [depositFlow, setDepositFlow] = useState<DepositFlowConfig>(
    DEFAULT_DEPOSIT_FLOW
  );
  const [mobileRelease, setMobileRelease] = useState<MobileAppReleaseConfig>(
    DEFAULT_MOBILE_APP_RELEASE
  );
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [savingGeneral, setSavingGeneral] = useState(false);
  const [savingFeatured, setSavingFeatured] = useState(false);
  const [savingTransfer, setSavingTransfer] = useState(false);
  const [savingFlow, setSavingFlow] = useState(false);
  const [savingMobileRelease, setSavingMobileRelease] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [modalState, setModalState] = useState<{
    open: boolean;
    account: PaymentAccountRow | null;
  }>({ open: false, account: null });
  const [deleteTarget, setDeleteTarget] = useState<PaymentAccountRow | null>(
    null
  );
  const [pendingSaveAction, setPendingSaveAction] = useState<
    | null
    | "featured"
    | "general"
    | "deposit_flow"
    | "unified_transfer"
    | "mobile_release"
  >(null);

  useEffect(() => {
    let active = true;
    fetchSettingsData()
      .then((res) => {
        if (!active) return;
        setAccounts(res.accounts);
        setGeneral(res.general);
        setFeaturedPricing(res.featuredPricing);
        setUnifiedTransfer(res.unifiedTransfer);
        setDepositFlow(res.depositFlow);
        setMobileRelease(res.mobileRelease);
      })
      .catch((err: unknown) => {
        if (active) toast.error(getErrorMessage(err, "تعذر تحميل الإعدادات."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [toast]);

  async function reloadData() {
    setRefreshing(true);
    try {
      const res = await fetchSettingsData();
      setAccounts(res.accounts);
      setGeneral(res.general);
      setFeaturedPricing(res.featuredPricing);
      setUnifiedTransfer(res.unifiedTransfer);
      setDepositFlow(res.depositFlow);
      setMobileRelease(res.mobileRelease);
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, "تعذر تحديث الإعدادات."));
    } finally {
      setRefreshing(false);
    }
  }

  async function handleToggleAccount(acc: PaymentAccountRow) {
    setBusyId(acc.id);
    try {
      const db = createClient();
      const nextVal = !acc.is_active;
      const { error } = await db
        .from("payment_accounts")
        .update({ is_active: nextVal, updated_at: new Date().toISOString() })
        .eq("id", acc.id);
      if (error) throw error;

      setAccounts((prev) =>
        prev.map((a) => (a.id === acc.id ? { ...a, is_active: nextVal } : a))
      );
      await db.rpc("log_admin_action", {
        p_action: "toggle_payment_account",
        p_target_type: "payment_account",
        p_target_id: acc.id,
        p_details: { bank_name: acc.bank_name, is_active: nextVal },
      });
      toast.success(
        nextVal
          ? `تم تفعيل حساب "${acc.bank_name}".`
          : `تم إخفاء حساب "${acc.bank_name}".`
      );
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, "تعذر تحديث حالة الحساب."));
    } finally {
      setBusyId(null);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setBusyId(deleteTarget.id);
    try {
      const db = createClient();
      const { error } = await db
        .from("payment_accounts")
        .delete()
        .eq("id", deleteTarget.id);
      if (error) throw error;

      await db.rpc("log_admin_action", {
        p_action: "delete_payment_account",
        p_target_type: "payment_account",
        p_target_id: deleteTarget.id,
        p_details: {
          bank_name: deleteTarget.bank_name,
          account_number: deleteTarget.account_number,
        },
      });
      setAccounts((prev) => prev.filter((a) => a.id !== deleteTarget.id));
      toast.success(`تم حذف حساب "${deleteTarget.bank_name}".`);
      setDeleteTarget(null);
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, "تعذر حذف الحساب."));
    } finally {
      setBusyId(null);
    }
  }

  async function handleSaveFeaturedPricing(e: React.FormEvent) {
    e.preventDefault();

    const mPrice = Number(featuredPricing.monthly_price_sar);
    const mDays = Math.round(Number(featuredPricing.monthly_days));
    const yPrice = Number(featuredPricing.yearly_price_sar);
    const yDays = Math.round(Number(featuredPricing.yearly_days));
    const minAge = Math.round(Number(featuredPricing.min_store_age_days));
    const minOrders = Math.round(Number(featuredPricing.min_completed_orders));
    const minProducts = Math.round(
      Number(featuredPricing.min_available_products)
    );

    if (!Number.isFinite(mPrice) || mPrice <= 0 || !Number.isFinite(mDays) || mDays < 1) {
      toast.warning("يرجى إدخال سعر ومدة صحيحة للتوثيق الشهري.");
      return;
    }
    if (!Number.isFinite(yPrice) || yPrice <= 0 || !Number.isFinite(yDays) || yDays < 1) {
      toast.warning("يرجى إدخال سعر ومدة صحيحة للتوثيق السنوي.");
      return;
    }
    if (
      !Number.isFinite(minAge) ||
      minAge < 0 ||
      !Number.isFinite(minOrders) ||
      minOrders < 0 ||
      !Number.isFinite(minProducts) ||
      minProducts < 0
    ) {
      toast.warning("قيم شروط الأهلية يجب أن تكون أرقاماً صحيحة (0 أو أكثر).");
      return;
    }

    setPendingSaveAction("featured");
  }

  async function executeSaveFeaturedPricing() {
    const mPrice = Number(featuredPricing.monthly_price_sar);
    const mDays = Math.round(Number(featuredPricing.monthly_days));
    const yPrice = Number(featuredPricing.yearly_price_sar);
    const yDays = Math.round(Number(featuredPricing.yearly_days));
    const minAge = Math.round(Number(featuredPricing.min_store_age_days));
    const minOrders = Math.round(Number(featuredPricing.min_completed_orders));
    const minProducts = Math.round(
      Number(featuredPricing.min_available_products)
    );

    setSavingFeatured(true);
    try {
      const db = createClient();
      const payload: FeaturedPricingConfig = {
        monthly_price_sar: mPrice,
        monthly_days: mDays,
        yearly_price_sar: yPrice,
        yearly_days: yDays,
        min_store_age_days: minAge,
        min_completed_orders: minOrders,
        min_available_products: minProducts,
        require_complete_profile: Boolean(
          featuredPricing.require_complete_profile
        ),
      };

      const { error } = await db.from("platform_settings").upsert({
        key: "featured_pricing",
        value: payload,
        updated_at: new Date().toISOString(),
      });
      if (error) throw error;

      setFeaturedPricing(payload);
      await db.rpc("log_admin_action", {
        p_action: "update_featured_pricing",
        p_target_type: "platform_settings",
        p_target_id: null,
        p_details: payload,
      });
      toast.success("تم حفظ أسعار وشروط توثيق المتاجر بنجاح.");
      setPendingSaveAction(null);
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, "تعذر حفظ إعدادات التوثيق."));
    } finally {
      setSavingFeatured(false);
    }
  }

  function handleSaveGeneral(e: React.FormEvent) {
    e.preventDefault();
    setPendingSaveAction("general");
  }

  async function executeSaveGeneral() {
    setSavingGeneral(true);
    try {
      const db = createClient();
      const payload = {
        support_whatsapp: general.support_whatsapp.trim(),
        support_email: general.support_email.trim(),
        deposit_instructions: general.deposit_instructions.trim(),
      };

      const { error } = await db.from("platform_settings").upsert({
        key: "general",
        value: payload,
        updated_at: new Date().toISOString(),
      });
      if (error) throw error;

      await db.rpc("log_admin_action", {
        p_action: "update_platform_settings",
        p_target_type: "platform_settings",
        p_target_id: null,
        p_details: payload,
      });
      toast.success("تم حفظ إعدادات المنصة بنجاح.");
      setPendingSaveAction(null);
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, "تعذر حفظ إعدادات المنصة."));
    } finally {
      setSavingGeneral(false);
    }
  }

  function handleSaveDepositFlow(e: React.FormEvent) {
    e.preventDefault();
    const cleanWa = depositFlow.whatsapp_number.trim();
    if (depositFlow.mode === "whatsapp_request" && cleanWa.replace(/\D/g, "").length < 7) {
      toast.warning("يرجى إدخال رقم واتساب صحيح لاستقبال طلبات الترقية والدفع.");
      return;
    }

    setPendingSaveAction("deposit_flow");
  }

  async function executeSaveDepositFlow() {
    const cleanWa = depositFlow.whatsapp_number.trim();
    setSavingFlow(true);
    try {
      const db = createClient();
      const payload: DepositFlowConfig = {
        mode: depositFlow.mode,
        whatsapp_number: cleanWa || DEFAULT_DEPOSIT_FLOW.whatsapp_number,
      };

      const { error } = await db.from("platform_settings").upsert({
        key: "deposit_flow",
        value: payload,
        updated_at: new Date().toISOString(),
      });
      if (error) throw error;

      setDepositFlow(payload);
      await db.rpc("log_admin_action", {
        p_action: "update_deposit_flow",
        p_target_type: "platform_settings",
        p_target_id: null,
        p_details: payload,
      });
      toast.success(
        payload.mode === "whatsapp_request"
          ? "تم تفعيل وضع «الطلب والتواصل عبر واتساب» بنجاح."
          : "تم تفعيل وضع «الإيداع المباشر ورفع السند» بنجاح."
      );
      setPendingSaveAction(null);
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, "تعذر حفظ طريقة استقبال طلبات الدفع."));
    } finally {
      setSavingFlow(false);
    }
  }

  function handleSaveMobileRelease(e: React.FormEvent) {
    e.preventDefault();
    const ver = mobileRelease.version.trim();
    const url = mobileRelease.universal_url.trim();
    if (!/^\d+\.\d+(\.\d+)?$/.test(ver)) {
      toast.warning("يرجى إدخال رقم إصدار صحيح مثل 1.1.0 أو 1.0.1");
      return;
    }
    if (!/^https?:\/\//i.test(url)) {
      toast.warning("يرجى إدخال رابط تحميل صحيح يبدأ بـ https://");
      return;
    }
    setPendingSaveAction("mobile_release");
  }

  async function executeSaveMobileRelease() {
    setSavingMobileRelease(true);
    try {
      const db = createClient();
      const nowIso = new Date().toISOString();
      const payload: MobileAppReleaseConfig = {
        version: mobileRelease.version.trim(),
        universal_url: mobileRelease.universal_url.trim(),
        arm64_url:
          mobileRelease.arm64_url.trim() || mobileRelease.universal_url.trim(),
        armeabi_url:
          mobileRelease.armeabi_url.trim() ||
          mobileRelease.universal_url.trim(),
        release_notes:
          mobileRelease.release_notes.trim() ||
          DEFAULT_MOBILE_APP_RELEASE.release_notes,
        force_update: Boolean(mobileRelease.force_update),
        updated_at: nowIso,
      };

      const { error } = await db.from("platform_settings").upsert({
        key: "mobile_app_release",
        value: payload,
        updated_at: nowIso,
      });
      if (error) throw error;

      setMobileRelease(payload);
      await db.rpc("log_admin_action", {
        p_action: "update_mobile_app_release",
        p_target_type: "platform_settings",
        p_target_id: null,
        p_details: {
          version: payload.version,
          universal_url: payload.universal_url,
          force_update: payload.force_update,
        },
      });

      void fetch("/api/admin/revalidate-landing", { method: "POST" }).catch(
        () => {}
      );
      toast.success(
        `تم حفظ إصدار تطبيق الأندرويد (v${payload.version}) وتحديث صفحة التحميل والتنبيهات.`
      );
      setPendingSaveAction(null);
    } catch (err: unknown) {
      toast.error(
        getErrorMessage(err, "تعذر حفظ إعدادات إصدار تطبيق الأندرويد.")
      );
    } finally {
      setSavingMobileRelease(false);
    }
  }

  function handleSaveUnifiedTransfer(e: React.FormEvent) {
    e.preventDefault();

    const cleanName = unifiedTransfer.recipient_name.trim();
    const cleanPhone = unifiedTransfer.phone.trim();

    if (cleanName.length < 3) {
      toast.warning("يرجى إدخال اسم المستلم الكامل للحوالة.");
      return;
    }
    if (cleanPhone.length < 6) {
      toast.warning("يرجى إدخال رقم هاتف المستلم بشكل صحيح.");
      return;
    }

    setPendingSaveAction("unified_transfer");
  }

  async function executeSaveUnifiedTransfer() {
    const cleanName = unifiedTransfer.recipient_name.trim();
    const cleanPhone = unifiedTransfer.phone.trim();
    const cleanTitle =
      unifiedTransfer.title.trim() || DEFAULT_UNIFIED_TRANSFER.title;

    setSavingTransfer(true);
    try {
      const db = createClient();
      const payload: UnifiedTransferConfig = {
        enabled: Boolean(unifiedTransfer.enabled),
        title: cleanTitle,
        recipient_name: cleanName,
        city: unifiedTransfer.city.trim(),
        phone: cleanPhone,
        note: unifiedTransfer.note.trim(),
      };

      const { error } = await db.from("platform_settings").upsert({
        key: "unified_transfer",
        value: payload,
        updated_at: new Date().toISOString(),
      });
      if (error) throw error;

      setUnifiedTransfer(payload);
      await db.rpc("log_admin_action", {
        p_action: "update_unified_transfer",
        p_target_type: "platform_settings",
        p_target_id: null,
        p_details: payload,
      });
      toast.success("تم حفظ بيانات الحوالة عبر الشبكة الموحدة بنجاح.");
      setPendingSaveAction(null);
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, "تعذر حفظ بيانات الحوالة."));
    } finally {
      setSavingTransfer(false);
    }
  }

  const { paginatedItems: paginatedAccounts, safePage } = useMemo(
    () => paginateItems(accounts, page, pageSize),
    [accounts, page, pageSize]
  );

  return (
    <AdminShell active="/admin/settings">
      <div className="mx-auto max-w-6xl px-4 py-6 md:px-8 md:py-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-black text-slate-900">
              إعدادات النظام وحسابات الدفع
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              إدارة الحسابات البنكية والمحافظ الظاهرة للتجار عند الترقية، بالإضافة إلى إعدادات المنصة العامة.
            </p>
          </div>
          <button
            type="button"
            onClick={reloadData}
            disabled={refreshing}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 transition cursor-pointer disabled:opacity-60"
          >
            <RefreshCw size={15} className={refreshing ? "animate-spin" : ""} />
            تحديث
          </button>
        </div>

        {/* التبويبات */}
        <div className="mt-6 flex flex-wrap gap-2 border-b border-slate-200">
          {(
            [
              ["payments", "حسابات الدفع والإيداع", Landmark],
              ["featured", "توثيق وتمييز المتاجر", BadgeCheck],
              ["mobile_app", "تطبيق الأندرويد", Smartphone],
              ["general", "الإعدادات العامة", Settings],
            ] as const
          ).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-bold transition cursor-pointer ${
                tab === key
                  ? "border-emerald-600 text-emerald-700"
                  : "border-transparent text-slate-400 hover:text-slate-600"
              }`}
            >
              <Icon size={16} />
              {label}
            </button>
          ))}
        </div>

        {tab === "payments" && (
          <div className="mt-6 space-y-6">
            {/* مفتاح التحكم بطريقة استقبال طلبات الترقية والدفع */}
            <Card className="border-emerald-200/80 bg-gradient-to-l from-emerald-50/40 via-white to-white p-6">
              <form onSubmit={handleSaveDepositFlow} className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-emerald-600 text-white">
                      <MessageCircle size={19} />
                    </span>
                    <div>
                      <h2 className="text-base font-black text-slate-900">
                        طريقة استقبال طلبات الترقية والخدمات المدفوعة
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-500">
                        اختر كيف يُكمل التاجر طلب الترقية أو التوثيق أو الحزم الإضافية؛ يمكنك التبديل بين الوضعين في أي وقت دون فقدان أي بيانات.
                      </p>
                    </div>
                  </div>
                </div>

                <div className="grid gap-3 md:grid-cols-2">
                  {(
                    [
                      {
                        value: "whatsapp_request" as DepositFlowMode,
                        title: "طلب ترقية والتواصل عبر واتساب",
                        badge: "موصى به حالياً",
                        icon: MessageCircle,
                        desc: "يُرسل التاجر طلبه بدون رفع سند مسبق، وتُخفى أرقام حساباتك عن الواجهة، ثم يُتاح له زر واتساب جاهز لإتمام الدفع معك مباشرة قبل الاعتماد.",
                      },
                      {
                        value: "direct_receipt" as DepositFlowMode,
                        title: "إيداع مباشر مع رفع سند الإيداع",
                        badge: "للمرحلة التوسعية",
                        icon: ReceiptText,
                        desc: "تظهر بيانات الحوالة الموحدة وقائمة الحسابات البنكية للتجار مباشرة داخل النافذة، ويُلزم التاجر برفع صورة أو PDF لسند التحويل.",
                      },
                    ] as const
                  ).map((opt) => {
                    const selected = depositFlow.mode === opt.value;
                    const OptIcon = opt.icon;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() =>
                          setDepositFlow((prev) => ({
                            ...prev,
                            mode: opt.value,
                          }))
                        }
                        className={`flex flex-col items-start rounded-2xl border-2 p-4 text-right transition cursor-pointer ${
                          selected
                            ? "border-emerald-600 bg-emerald-50/50 shadow-xs"
                            : "border-slate-200 bg-white hover:border-slate-300"
                        }`}
                      >
                        <div className="flex w-full items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-2 text-sm font-black text-slate-900">
                            <OptIcon
                              size={16}
                              className={
                                selected ? "text-emerald-600" : "text-slate-400"
                              }
                            />
                            {opt.title}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-black ${
                              selected
                                ? "bg-emerald-600 text-white"
                                : "bg-slate-100 text-slate-500"
                            }`}
                          >
                            {selected && <CheckCircle2 size={11} />}
                            {selected ? "الوضع النشط" : opt.badge}
                          </span>
                        </div>
                        <p className="mt-2 text-xs leading-5 text-slate-600">
                          {opt.desc}
                        </p>
                      </button>
                    );
                  })}
                </div>

                <div className="grid gap-4 sm:grid-cols-12 sm:items-end">
                  <label className="block text-xs font-bold text-slate-700 sm:col-span-8">
                    رقم واتساب المنصة لاستلام طلبات الدفع والتأكيد (مع رمز الدولة)
                    <input
                      type="tel"
                      dir="ltr"
                      value={depositFlow.whatsapp_number}
                      onChange={(e) =>
                        setDepositFlow((prev) => ({
                          ...prev,
                          whatsapp_number: e.target.value,
                        }))
                      }
                      placeholder="967733182782"
                      className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-left font-mono text-sm font-bold outline-emerald-500"
                    />
                  </label>
                  <div className="sm:col-span-4 flex justify-end">
                    <Button
                      type="submit"
                      size="sm"
                      disabled={savingFlow}
                      className="h-10 w-full sm:w-auto"
                    >
                      {savingFlow ? "جارٍ الحفظ..." : "حفظ طريقة الاستقبال"}
                    </Button>
                  </div>
                </div>
              </form>
            </Card>

            {depositFlow.mode === "whatsapp_request" && (
              <div className="rounded-2xl border border-amber-200/80 bg-amber-50/70 px-4 py-3 text-xs font-bold text-amber-900">
                ملاحظة: بيانات الحوالة الموحدة وقائمة الحسابات أدناه محفوظة وجاهزة، لكنها{" "}
                <b>مخفية حالياً عن التجار</b> لأن الوضع النشط هو «طلب ترقية والتواصل عبر واتساب». ستظهر للتجار تلقائياً متى ما بدّلت إلى وضع «الإيداع المباشر».
              </div>
            )}

            {/* بيانات الحوالة الثابتة عبر الشبكة الموحدة (تظهر أعلى قائمة الحسابات في مودال الإيداع) */}
            <Card className="p-6">
              <form onSubmit={handleSaveUnifiedTransfer} className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-emerald-50 text-emerald-600">
                      <Send size={19} />
                    </span>
                    <div>
                      <h2 className="text-base font-black text-slate-900">
                        بيانات الحوالة عبر الشبكة الموحدة
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-500">
                        تظهر هذه البيانات بشكل ثابت وواضح أعلى قائمة الحسابات المنسدلة في نافذة الإيداع، ويمكنك تعديلها في أي وقت.
                      </p>
                    </div>
                  </div>

                  <label className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={unifiedTransfer.enabled}
                      onChange={(e) =>
                        setUnifiedTransfer((prev) => ({
                          ...prev,
                          enabled: e.target.checked,
                        }))
                      }
                      className="h-4 w-4 rounded accent-emerald-600"
                    />
                    إظهار في نافذة الإيداع
                  </label>
                </div>

                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <label className="block text-xs font-bold text-slate-700 sm:col-span-2">
                    عنوان طريقة الحوالة
                    <input
                      type="text"
                      required
                      value={unifiedTransfer.title}
                      onChange={(e) =>
                        setUnifiedTransfer((prev) => ({
                          ...prev,
                          title: e.target.value,
                        }))
                      }
                      placeholder="حوالة عبر الشبكة الموحدة (أي بنك أو صرافة)"
                      className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-emerald-500 focus:bg-white"
                    />
                  </label>

                  <label className="block text-xs font-bold text-slate-700">
                    اسم المستلم الكامل
                    <input
                      type="text"
                      required
                      value={unifiedTransfer.recipient_name}
                      onChange={(e) =>
                        setUnifiedTransfer((prev) => ({
                          ...prev,
                          recipient_name: e.target.value,
                        }))
                      }
                      placeholder="الاسم الرباعي للمستلم"
                      className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-bold outline-emerald-500 focus:bg-white"
                    />
                  </label>

                  <label className="block text-xs font-bold text-slate-700">
                    المدينة / الموقع
                    <input
                      type="text"
                      value={unifiedTransfer.city}
                      onChange={(e) =>
                        setUnifiedTransfer((prev) => ({
                          ...prev,
                          city: e.target.value,
                        }))
                      }
                      placeholder="مثال: المكلا"
                      className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-emerald-500 focus:bg-white"
                    />
                  </label>

                  <label className="block text-xs font-bold text-slate-700">
                    رقم هاتف المستلم
                    <input
                      type="tel"
                      required
                      dir="ltr"
                      value={unifiedTransfer.phone}
                      onChange={(e) =>
                        setUnifiedTransfer((prev) => ({
                          ...prev,
                          phone: e.target.value,
                        }))
                      }
                      placeholder="733182782"
                      className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-left font-mono text-sm font-bold outline-emerald-500 focus:bg-white"
                    />
                  </label>

                  <label className="block text-xs font-bold text-slate-700 sm:col-span-3">
                    ملاحظة إضافية (اختياري)
                    <input
                      type="text"
                      value={unifiedTransfer.note}
                      onChange={(e) =>
                        setUnifiedTransfer((prev) => ({
                          ...prev,
                          note: e.target.value,
                        }))
                      }
                      placeholder="مثال: التحويل بالريال السعودي فقط"
                      className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-emerald-500 focus:bg-white"
                    />
                  </label>
                </div>

                <div className="flex justify-end border-t border-slate-100 pt-3">
                  <Button type="submit" size="sm" disabled={savingTransfer}>
                    {savingTransfer
                      ? "جارٍ الحفظ..."
                      : "حفظ بيانات الحوالة الموحدة"}
                  </Button>
                </div>
              </form>
            </Card>

            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs font-bold text-slate-500">
                  تظهر الحسابات المفعّلة داخل القائمة المنسدلة «الحسابات البنكية والمحافظ» في نافذة الإيداع.
                </p>
                <Button
                  size="sm"
                  onClick={() => setModalState({ open: true, account: null })}
                >
                  <Plus size={15} />
                  إضافة حساب / محفظة
                </Button>
              </div>

            <Card className="overflow-hidden">
              {loading ? (
                <div className="p-10 text-center text-sm font-bold text-slate-400">
                  جارٍ تحميل حسابات الدفع...
                </div>
              ) : accounts.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2 py-14 text-slate-400">
                  <Landmark size={36} className="text-slate-200" />
                  <p className="text-sm font-bold">
                    لا توجد حسابات دفع مضافة بعد.
                  </p>
                </div>
              ) : (
                <>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[780px] text-right text-sm">
                    <thead className="border-b border-slate-100 bg-slate-50/80 text-xs font-bold text-slate-500">
                      <tr>
                        <th className="px-4 py-3">البنك / المحفظة</th>
                        <th className="px-4 py-3">النوع</th>
                        <th className="px-4 py-3">صاحب الحساب</th>
                        <th className="px-4 py-3">رقم الحساب</th>
                        <th className="px-4 py-3">الحالة</th>
                        <th className="px-4 py-3 text-left">الإجراءات</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {paginatedAccounts.map((acc) => {
                        const Icon =
                          acc.account_type === "wallet" ? Wallet : Landmark;
                        return (
                          <tr
                            key={acc.id}
                            className="hover:bg-slate-50/70 transition-colors"
                          >
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-2 font-black text-slate-900">
                                <Icon size={15} className="text-emerald-600" />
                                <span>{acc.bank_name}</span>
                              </div>
                              {acc.notes && (
                                <p className="mt-0.5 text-[11px] text-slate-400">
                                  {acc.notes}
                                </p>
                              )}
                            </td>
                            <td className="px-4 py-3 text-xs font-bold text-slate-600 whitespace-nowrap">
                              {acc.account_type === "wallet"
                                ? "محفظة إلكترونية"
                                : "حساب بنكي"}
                            </td>
                            <td className="px-4 py-3 text-xs font-bold text-slate-800">
                              {acc.account_holder}
                            </td>
                            <td className="px-4 py-3 text-xs whitespace-nowrap">
                              <span
                                className="font-mono font-black text-slate-900"
                                dir="ltr"
                              >
                                {acc.account_number}
                              </span>
                              <span
                                className={`mr-1.5 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                  acc.currency === "ANY"
                                    ? "bg-sky-50 text-sky-700"
                                    : "bg-slate-100 text-slate-500"
                                }`}
                              >
                                {formatAccountCurrency(acc.currency)}
                              </span>
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap">
                              <span
                                className={`inline-flex rounded-full px-2.5 py-1 text-xs font-black ${
                                  acc.is_active
                                    ? "bg-emerald-50 text-emerald-700"
                                    : "bg-slate-100 text-slate-500"
                                }`}
                              >
                                {acc.is_active ? "مفعّل" : "مخفي"}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-left whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={busyId === acc.id}
                                  onClick={() => handleToggleAccount(acc)}
                                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100 transition cursor-pointer"
                                >
                                  {acc.is_active ? (
                                    <ToggleRight
                                      size={15}
                                      className="text-emerald-600"
                                    />
                                  ) : (
                                    <ToggleLeft
                                      size={15}
                                      className="text-slate-400"
                                    />
                                  )}
                                  {acc.is_active ? "إخفاء" : "تفعيل"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setModalState({ open: true, account: acc })
                                  }
                                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-900 hover:text-white hover:border-slate-900 transition cursor-pointer"
                                >
                                  <Edit3 size={13} />
                                  تعديل
                                </button>
                                <button
                                  type="button"
                                  disabled={busyId === acc.id}
                                  onClick={() => setDeleteTarget(acc)}
                                  className="rounded-xl border border-rose-100 bg-rose-50/50 p-1.5 text-rose-600 hover:bg-rose-100 transition cursor-pointer"
                                  title="حذف الحساب"
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <TablePagination
                  totalItems={accounts.length}
                  page={safePage}
                  pageSize={pageSize}
                  onPageChange={setPage}
                  onPageSizeChange={setPageSize}
                />
                </>
              )}
            </Card>
            </div>
          </div>
        )}

        {tab === "featured" && (
          <form
            onSubmit={handleSaveFeaturedPricing}
            className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-2 xl:items-start"
          >
            {/* العمود الأيمن: التسعير والمدة */}
            <Card className="p-6">
              <div className="flex items-start gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-sky-50 text-sky-600">
                  <BadgeCheck size={22} />
                </span>
                <div>
                  <h2 className="text-lg font-black text-slate-900">
                    تسعير ومدة توثيق وتمييز المتاجر
                  </h2>
                  <p className="mt-1 text-xs leading-5 text-slate-500">
                    تحكّم في أسعار ومدد التوثيق (شهري / سنوي) الظاهرة لمشتركي الباقة
                    الاحترافية السارية. أي تعديل يُطبّق فوراً على الطلبات الجديدة.
                  </p>
                </div>
              </div>

              <div className="mt-6 space-y-4">
                <div className="rounded-2xl border border-sky-100 bg-sky-50/40 p-4">
                  <h3 className="text-sm font-black text-slate-900">
                    خيار التوثيق الشهري
                  </h3>
                  <div className="mt-3 grid gap-4 sm:grid-cols-2">
                    <label className="block text-xs font-bold text-slate-700">
                      السعر (ريال سعودي)
                      <input
                        type="number"
                        min={1}
                        step="0.5"
                        required
                        value={featuredPricing.monthly_price_sar}
                        onChange={(e) =>
                          setFeaturedPricing((prev) => ({
                            ...prev,
                            monthly_price_sar: Number(e.target.value),
                          }))
                        }
                        className="mt-1.5 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold outline-emerald-500"
                        dir="ltr"
                      />
                    </label>
                    <label className="block text-xs font-bold text-slate-700">
                      المدة (بالأيام)
                      <input
                        type="number"
                        min={1}
                        step={1}
                        required
                        value={featuredPricing.monthly_days}
                        onChange={(e) =>
                          setFeaturedPricing((prev) => ({
                            ...prev,
                            monthly_days: Number(e.target.value),
                          }))
                        }
                        className="mt-1.5 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold outline-emerald-500"
                        dir="ltr"
                      />
                    </label>
                  </div>
                </div>

                <div className="rounded-2xl border border-emerald-100 bg-emerald-50/40 p-4">
                  <h3 className="text-sm font-black text-slate-900">
                    خيار التوثيق السنوي
                  </h3>
                  <div className="mt-3 grid gap-4 sm:grid-cols-2">
                    <label className="block text-xs font-bold text-slate-700">
                      السعر (ريال سعودي)
                      <input
                        type="number"
                        min={1}
                        step="0.5"
                        required
                        value={featuredPricing.yearly_price_sar}
                        onChange={(e) =>
                          setFeaturedPricing((prev) => ({
                            ...prev,
                            yearly_price_sar: Number(e.target.value),
                          }))
                        }
                        className="mt-1.5 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold outline-emerald-500"
                        dir="ltr"
                      />
                    </label>
                    <label className="block text-xs font-bold text-slate-700">
                      المدة (بالأيام)
                      <input
                        type="number"
                        min={1}
                        step={1}
                        required
                        value={featuredPricing.yearly_days}
                        onChange={(e) =>
                          setFeaturedPricing((prev) => ({
                            ...prev,
                            yearly_days: Number(e.target.value),
                          }))
                        }
                        className="mt-1.5 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold outline-emerald-500"
                        dir="ltr"
                      />
                    </label>
                  </div>
                </div>
              </div>
            </Card>

            {/* العمود الأيسر: شروط وقيود أهلية التوثيق */}
            <Card className="p-6">
              <div className="flex items-start gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-amber-50 text-amber-600">
                  <Settings size={20} />
                </span>
                <div>
                  <h2 className="text-lg font-black text-slate-900">
                    شروط وقيود الأهلية للتوثيق
                  </h2>
                  <p className="mt-1 text-xs leading-5 text-slate-500">
                    الحد الأدنى الذي يجب أن يستوفيه المتجر المشترك في الباقة الاحترافية
                    قبل إتاحة طلب التوثيق. ضع <b>0</b> لتعطيل أي شرط رقمي.
                  </p>
                </div>
              </div>

              <div className="mt-5 grid gap-4 sm:grid-cols-3">
                <label className="block text-xs font-bold text-slate-700">
                  عمر المتجر (يوماً)
                  <input
                    type="number"
                    min={0}
                    step={1}
                    required
                    value={featuredPricing.min_store_age_days}
                    onChange={(e) =>
                      setFeaturedPricing((prev) => ({
                        ...prev,
                        min_store_age_days: Number(e.target.value),
                      }))
                    }
                    className="mt-1.5 h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-bold outline-emerald-500 focus:bg-white"
                    dir="ltr"
                  />
                </label>

                <label className="block text-xs font-bold text-slate-700">
                  الطلبات المكتملة
                  <input
                    type="number"
                    min={0}
                    step={1}
                    required
                    value={featuredPricing.min_completed_orders}
                    onChange={(e) =>
                      setFeaturedPricing((prev) => ({
                        ...prev,
                        min_completed_orders: Number(e.target.value),
                      }))
                    }
                    className="mt-1.5 h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-bold outline-emerald-500 focus:bg-white"
                    dir="ltr"
                  />
                </label>

                <label className="block text-xs font-bold text-slate-700">
                  المنتجات المتوفرة
                  <input
                    type="number"
                    min={0}
                    step={1}
                    required
                    value={featuredPricing.min_available_products}
                    onChange={(e) =>
                      setFeaturedPricing((prev) => ({
                        ...prev,
                        min_available_products: Number(e.target.value),
                      }))
                    }
                    className="mt-1.5 h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-bold outline-emerald-500 focus:bg-white"
                    dir="ltr"
                  />
                </label>
              </div>

              <label className="mt-5 flex cursor-pointer items-start justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                <div>
                  <p className="text-xs font-black text-slate-900">
                    اشتراط اكتمال هوية وبيانات المتجر
                  </p>
                  <p className="mt-1 text-[11px] leading-5 text-slate-500">
                    يُلزم المتجر برفع <b>الشعار</b> وكتابة <b>وصف واضح</b> وتحديد{" "}
                    <b>المدينة، العنوان التفصيلي، ساعات العمل، ورقم التواصل</b> قبل طلب
                    التوثيق.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={featuredPricing.require_complete_profile}
                  onChange={(e) =>
                    setFeaturedPricing((prev) => ({
                      ...prev,
                      require_complete_profile: e.target.checked,
                    }))
                  }
                  className="mt-1 h-5 w-5 shrink-0 accent-emerald-600 cursor-pointer"
                />
              </label>

              <p className="mt-4 rounded-xl bg-slate-50 px-3.5 py-2.5 text-[11px] font-bold text-slate-500">
                ملاحظة: يمكنك دائماً منح التوثيق يدوياً لأي متجر موثوق من صفحة «إدارة
                المتاجر» بغض النظر عن هذه القيود.
              </p>

              <div className="mt-5">
                <Button type="submit" disabled={savingFeatured} className="w-full">
                  {savingFeatured
                    ? "جارٍ الحفظ..."
                    : "حفظ أسعار وشروط التوثيق"}
                </Button>
              </div>
            </Card>
          </form>
        )}

        {tab === "mobile_app" && (
          <Card className="mt-6 max-w-2xl p-6">
            <form onSubmit={handleSaveMobileRelease} className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-emerald-600 text-white">
                    <Smartphone size={19} />
                  </span>
                  <div>
                    <h2 className="text-base font-black text-slate-900">
                      إصدار تطبيق الأندرويد ورابط التحميل
                    </h2>
                    <p className="mt-0.5 text-xs leading-5 text-slate-500">
                      يحدّث هذا القسم صفحة التحميل{" "}
                      <span className="font-mono text-emerald-700" dir="ltr">
                        /download
                      </span>{" "}
                      ويرسل تنبيه «يتوفر تحديث جديد» تلقائياً لكل تاجر يفتح التطبيق بإصدار أقدم.
                    </p>
                  </div>
                </div>
                <Link
                  href="/download"
                  target="_blank"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 transition"
                >
                  <ExternalLink size={13} />
                  معاينة صفحة التحميل
                </Link>
              </div>

              <div className="grid gap-4 md:grid-cols-3">
                <label className="block text-xs font-bold text-slate-700">
                  رقم الإصدار الأحدث *
                  <input
                    type="text"
                    required
                    value={mobileRelease.version}
                    onChange={(e) =>
                      setMobileRelease((prev) => ({
                        ...prev,
                        version: e.target.value,
                      }))
                    }
                    placeholder="1.1.0"
                    className="mt-1.5 h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-mono font-bold outline-emerald-500 focus:bg-white"
                    dir="ltr"
                  />
                </label>

                <label className="block text-xs font-bold text-slate-700 md:col-span-2">
                  رابط تحميل ملف APK المباشر (Cloudflare R2) *
                  <input
                    type="url"
                    required
                    value={mobileRelease.universal_url}
                    onChange={(e) =>
                      setMobileRelease((prev) => ({
                        ...prev,
                        universal_url: e.target.value,
                      }))
                    }
                    placeholder="https://dl.sallatak.xyz/sallatak-universal.apk"
                    className="mt-1.5 h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-emerald-500 focus:bg-white"
                    dir="ltr"
                  />
                </label>
              </div>

              <label className="block text-xs font-bold text-slate-700">
                ما الجديد في هذا الإصدار (يظهر في صفحة التحميل وفي نافذة التحديث داخل التطبيق)
                <textarea
                  rows={3}
                  value={mobileRelease.release_notes}
                  onChange={(e) =>
                    setMobileRelease((prev) => ({
                      ...prev,
                      release_notes: e.target.value,
                    }))
                  }
                  placeholder="مثال: إضافة الإعلانات والعروض، تحسين سرعة تحميل صور المنتجات، وشعار التحميل الجديد."
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm outline-emerald-500 focus:bg-white"
                />
              </label>

              <label className="flex items-start gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={mobileRelease.force_update}
                  onChange={(e) =>
                    setMobileRelease((prev) => ({
                      ...prev,
                      force_update: e.target.checked,
                    }))
                  }
                  className="mt-0.5 h-4 w-4 rounded accent-amber-600"
                />
                <span>
                  <span className="block text-xs font-black text-slate-800">
                    تحديث إجباري (إخفاء زر «لاحقاً» داخل التطبيق)
                  </span>
                  <span className="mt-0.5 block text-[11px] leading-5 text-slate-500">
                    اتركه غير مفعّل في التحديثات العادية ليتمكن التاجر من اختيار «تحميل الآن» أو «لاحقاً» (ويُذكّر عند الفتح القادم).
                  </span>
                </span>
              </label>

              <Button type="submit" disabled={savingMobileRelease}>
                {savingMobileRelease
                  ? "جارٍ الحفظ..."
                  : "حفظ إصدار ورابط التطبيق"}
              </Button>
            </form>
          </Card>
        )}

        {tab === "general" && (
          <Card className="mt-6 max-w-2xl p-6">
            <h2 className="text-lg font-black text-slate-900">
              إعدادات المنصة العامة
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              بيانات الدعم الفني والتعليمات العامة لمنصة سلتك.
            </p>

            <form onSubmit={handleSaveGeneral} className="mt-5 space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block text-xs font-bold text-slate-700">
                  رقم واتساب الدعم الفني
                  <input
                    type="text"
                    value={general.support_whatsapp}
                    onChange={(e) =>
                      setGeneral((prev) => ({
                        ...prev,
                        support_whatsapp: e.target.value,
                      }))
                    }
                    placeholder="967777000000"
                    className="mt-1.5 h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-emerald-500 focus:bg-white"
                    dir="ltr"
                  />
                </label>

                <label className="block text-xs font-bold text-slate-700">
                  البريد الإلكتروني للدعم
                  <input
                    type="email"
                    value={general.support_email}
                    onChange={(e) =>
                      setGeneral((prev) => ({
                        ...prev,
                        support_email: e.target.value,
                      }))
                    }
                    placeholder="support@sallatak.com"
                    className="mt-1.5 h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-emerald-500 focus:bg-white"
                    dir="ltr"
                  />
                </label>
              </div>

              <label className="block text-xs font-bold text-slate-700">
                تعليمات التحويل والإيداع الافتراضية
                <textarea
                  rows={3}
                  value={general.deposit_instructions}
                  onChange={(e) =>
                    setGeneral((prev) => ({
                      ...prev,
                      deposit_instructions: e.target.value,
                    }))
                  }
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm outline-emerald-500 focus:bg-white"
                />
              </label>

              <Button type="submit" disabled={savingGeneral}>
                {savingGeneral ? "جارٍ الحفظ..." : "حفظ الإعدادات العامة"}
              </Button>
            </form>
          </Card>
        )}
      </div>

      {modalState.open && (
        <PaymentAccountModalBody
          key={modalState.account?.id || "new"}
          account={modalState.account}
          onClose={() => setModalState({ open: false, account: null })}
          onSaved={reloadData}
        />
      )}

      {/* نافذة تأكيد حذف حساب الدفع */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-xs"
          dir="rtl"
        >
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl">
            <h3 className="text-lg font-black text-slate-900">
              حذف حساب الدفع؟
            </h3>
            <p className="mt-2 text-sm text-slate-600">
              هل أنت متأكد من حذف حساب <b>{deleteTarget.bank_name}</b> (
              <span dir="ltr" className="font-mono">
                {deleteTarget.account_number}
              </span>
              )؟ يمكنك إخفاؤه بدلاً من حذفه إذا كنت تخطط لاستخدامه لاحقاً.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDeleteTarget(null)}
                disabled={busyId !== null}
              >
                إلغاء
              </Button>
              <Button
                type="button"
                onClick={handleConfirmDelete}
                disabled={busyId !== null}
                className="bg-rose-600 hover:bg-rose-700"
              >
                {busyId ? "جارٍ الحذف..." : "تأكيد الحذف"}
              </Button>
            </div>
          </div>
        </div>
      )}
      <ConfirmationModal
        isOpen={pendingSaveAction !== null}
        onClose={() => {
          if (
            savingFeatured ||
            savingGeneral ||
            savingFlow ||
            savingTransfer ||
            savingMobileRelease
          )
            return;
          setPendingSaveAction(null);
        }}
        onConfirm={() => {
          if (pendingSaveAction === "featured") void executeSaveFeaturedPricing();
          else if (pendingSaveAction === "general") void executeSaveGeneral();
          else if (pendingSaveAction === "deposit_flow") void executeSaveDepositFlow();
          else if (pendingSaveAction === "unified_transfer") void executeSaveUnifiedTransfer();
          else if (pendingSaveAction === "mobile_release") void executeSaveMobileRelease();
        }}
        title={
          pendingSaveAction === "featured"
            ? "تأكيد حفظ إعدادات التوثيق"
            : pendingSaveAction === "general"
            ? "تأكيد حفظ الإعدادات العامة"
            : pendingSaveAction === "deposit_flow"
            ? "تأكيد تغيير آلية طلبات الدفع"
            : pendingSaveAction === "mobile_release"
            ? "تأكيد تحديث إصدار تطبيق الأندرويد"
            : "تأكيد حفظ بيانات الحوالة الموحدة"
        }
        description={
          pendingSaveAction === "featured"
            ? "سيتم تطبيق أسعار وشروط أهلية توثيق المتاجر الجديدة مباشرة على جميع التجار."
            : pendingSaveAction === "general"
            ? "سيتم تحديث بيانات الدعم الفني وتعليمات التحويل الظاهرة في المنصة."
            : pendingSaveAction === "deposit_flow"
            ? `سيتم اعتماد وضع «${
                depositFlow.mode === "whatsapp_request"
                  ? "الطلب والتواصل عبر واتساب"
                  : "الإيداع المباشر ورفع السند"
              }» لجميع المتاجر فوراً.`
            : pendingSaveAction === "mobile_release"
            ? `سيتم اعتماد الإصدار v${mobileRelease.version.trim()} وتحديث صفحة التحميل /download وتنبيه جميع مستخدمي التطبيق ذوي الإصدارات الأقدم.`
            : "سيتم تحديث بيانات الحوالة عبر الشبكة الموحدة الظاهرة في شاشات الدفع."
        }
        confirmText="تأكيد الحفظ"
        variant="success"
        isLoading={
          savingFeatured ||
          savingGeneral ||
          savingFlow ||
          savingTransfer ||
          savingMobileRelease
        }
      />
    </AdminShell>
  );
}
