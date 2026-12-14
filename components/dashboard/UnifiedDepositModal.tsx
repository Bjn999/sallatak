"use client";

import React, { useEffect, useState } from "react";
import {
  AlertCircle,
  BadgeCheck,
  Check,
  CheckCircle2,
  Clock,
  Gift,
  Loader2,
  MessageCircle,
  PackagePlus,
  Percent,
  ShieldCheck,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import ConfirmationModal from "@/components/ui/confirmation";
import { PaymentAccountsBox } from "@/components/dashboard/PaymentAccountsBox";
import { useToast } from "@/components/ui/toast";
import { createClient } from "@/lib/supabase/client";
import {
  calculateProratedCarryoverDays,
  DEFAULT_DEPOSIT_FLOW,
  normalizeWhatsAppDigits,
  parseDepositFlowConfig,
  type DepositFlowConfig,
} from "@/lib/store-utils";
import {
  BANK_RECEIPTS_BUCKET,
  formatFileSize,
  MAX_UPLOAD_BYTES,
  prepareDepositReceiptFile,
} from "@/lib/upload";
import {
  DEPOSIT_REQUEST_TYPE_LABELS,
  doesInstantCodeMatchDepositKind,
  formatGiftDateAr,
  formatGiftRewardSummary,
  isInstantRewardType,
  normalizeGiftCodeInput,
  type GiftCodePreviewResult,
  type GiftCodeRedeemResult,
} from "@/lib/gift-codes";
import { triggerPushNotification } from "@/lib/push-client";
import { getErrorMessage } from "@/lib/utils";

export interface SubmittedDeposit {
  id: string;
  request_type: string;
  requested_extra_slots: number;
  featured_period?: "monthly" | "yearly" | null;
  requested_featured_days?: number;
  amount: number;
  original_amount?: number | null;
  discount_amount?: number;
  gift_code?: string | null;
  currency: string;
  sender_name: string | null;
  sender_phone: string | null;
  transfer_reference?: string | null;
  payment_method?: "whatsapp_request" | "direct_receipt" | null;
  status: string;
  note: string | null;
  created_at: string;
}

export type DepositPaymentRequest =
  | {
      kind: "plan_upgrade";
      isRenewal?: boolean;
      targetPlanCode?: "basic_annual" | "pro_annual";
      currentPlanCode?: string;
      currentSubscriptionStatus?: string;
      currentSubscriptionExpiresAt?: string | null;
      amountSar?: number;
      freeMaxProducts?: number;
      basicMaxProducts?: number;
      basicPriceSar?: number;
      proMaxProducts?: number;
      extraSlotSize?: number;
      extraSlotPriceSar?: number;
    }
  | {
      kind: "store_featured";
      period: "monthly" | "yearly";
      days: number;
      amountSar: number;
    }
  | {
      kind: "extra_slots";
      bundles: number;
      slotsAdded: number;
      amountSar: number;
    };

interface UnifiedDepositModalProps {
  request: DepositPaymentRequest | null;
  onClose: () => void;
  userId: string;
  storeId: string;
  storeName?: string;
  defaultSenderName?: string;
  defaultSenderPhone?: string;
  initialGiftCode?: string;
  onSuccess?: (deposit: SubmittedDeposit) => void;
  onGiftRedeemed?: (result: GiftCodeRedeemResult) => Promise<void> | void;
}

function buildReceiptUploadPath(
  userId: string,
  fileTag: string,
  safeExt: string
): string {
  return `${userId}/${Date.now()}-${fileTag}.${safeExt}`;
}

function renderRequestIcon(kind: DepositPaymentRequest["kind"]) {
  if (kind === "store_featured") return <BadgeCheck size={20} />;
  if (kind === "extra_slots") return <PackagePlus size={20} />;
  return <Sparkles size={20} />;
}

interface LivePlanSnapshot {
  freeMax: number;
  hasBasicPlan: boolean;
  basicName: string;
  basicMax: number;
  basicPriceSar: number;
  proName: string;
  proMax: number;
  proPriceSar: number;
  extraSlotSize: number;
  extraSlotPriceSar: number;
}

function getRequestPresentation(
  request: DepositPaymentRequest,
  livePlans: LivePlanSnapshot,
  isWhatsAppMode: boolean,
  selectedPlanCode: "basic_annual" | "pro_annual"
) {
  if (request.kind === "store_featured") {
    const periodLabel = request.period === "yearly" ? "سنوي" : "شهري";
    return {
      title: "توثيق وتمييز المتجر",
      subtitle: isWhatsAppMode
        ? "أرسل طلب التوثيق الآن وسنتواصل معك عبر واتساب لإتمام الدفع وتفعيل الشارة."
        : "حوّل المبلغ ثم ارفع سند الإيداع لتفعيل التوثيق فور المراجعة.",
      cardTitle: `توثيق متجر (${periodLabel} · ${request.days} يوماً)`,
      cardBadge: "محدد للتفعيل",
      amountSar: request.amountSar,
      periodSuffix: `/ ${request.days} يوماً`,
      accentBox: "border-sky-200 bg-sky-50/60",
      accentIconBg: "bg-sky-50 text-sky-600",
      accentCheckBg: "bg-sky-600",
      accentPrice: "text-sky-700",
      bullets: [
        "شارة «متجر موثّق ✓» في صفحة متجرك والتذييل",
        "ظهور متجرك في قسم المتاجر الموثّقة بالصفحة الرئيسية",
      ],
      successMessage: isWhatsAppMode
        ? "تم تسجيل طلب توثيق متجرك بنجاح؛ يمكنك المبادرة بالتواصل عبر واتساب الآن لإتمام الدفع وتفعيل الشارة فوراً."
        : "سيقوم فريق الإدارة بمراجعة سند التحويل وتفعيل توثيق وتمييز متجرك في أقرب وقت.",
      submitLabelPrefix: isWhatsAppMode
        ? "إرسال طلب التوثيق"
        : "إرسال سند التوثيق",
    };
  }

  if (request.kind === "extra_slots") {
    return {
      title: "زيادة حصة المنتجات",
      subtitle: isWhatsAppMode
        ? "أرسل طلب الحصة الإضافية الآن وسنتواصل معك عبر واتساب لإتمام الدفع والتفعيل."
        : "حوّل المبلغ ثم ارفع سند الإيداع لإضافة الحصة الإضافية لمتجرك.",
      cardTitle: `إضافة +${request.slotsAdded} منتج إضافي`,
      cardBadge: `${request.bundles} ${request.bundles === 1 ? "حزمة" : "حزم"}`,
      amountSar: request.amountSar,
      periodSuffix: "لمرة واحدة",
      accentBox: "border-emerald-200 bg-emerald-50/60",
      accentIconBg: "bg-emerald-50 text-emerald-600",
      accentCheckBg: "bg-emerald-600",
      accentPrice: "text-emerald-700",
      bullets: [
        `زيادة فورية بمقدار +${request.slotsAdded} منتج إلى حد متجرك`,
        "تُشترى لمرة واحدة وتبقى مفعّلة مع كل تجديد سنوي",
      ],
      successMessage: isWhatsAppMode
        ? `تم تسجيل طلب إضافة +${request.slotsAdded} منتج بنجاح؛ يمكنك التواصل عبر واتساب الآن لإتمام الدفع والتفعيل فوراً.`
        : `سيقوم فريق الإدارة بمراجعة السند وإضافة +${request.slotsAdded} منتج إلى حصة متجرك في أقرب وقت.`,
      submitLabelPrefix: isWhatsAppMode
        ? `إرسال طلب إضافة +${request.slotsAdded} منتج`
        : `إرسال سند إضافة +${request.slotsAdded} منتج`,
    };
  }

  const freeMax = request.freeMaxProducts ?? livePlans.freeMax;
  const isBasicSelected =
    selectedPlanCode === "basic_annual" && livePlans.hasBasicPlan;

  if (isBasicSelected) {
    const basicPrice = livePlans.basicPriceSar;
    const basicMax = livePlans.basicMax;
    const isSamePlanRenewal =
      request.currentPlanCode === "basic_annual" &&
      request.currentSubscriptionStatus === "active";

    return {
      title: isSamePlanRenewal
        ? "تجديد الباقة الأساسية"
        : "الاشتراك في الباقة الأساسية",
      subtitle: isWhatsAppMode
        ? "أرسل طلبك الآن وسنتواصل معك عبر واتساب لإتمام الدفع وتفعيل الباقة فوراً."
        : "حوّل مبلغ الاشتراك ثم ارفع سند الإيداع لتفعيل الباقة فور المراجعة.",
      cardTitle: livePlans.basicName,
      cardBadge: isSamePlanRenewal ? "تجديد سنوي" : "باقة سنوية",
      amountSar: basicPrice,
      periodSuffix: "/ سنوياً",
      accentBox: "border-sky-200 bg-sky-50/60",
      accentIconBg: "bg-sky-50 text-sky-600",
      accentCheckBg: "bg-sky-600",
      accentPrice: "text-sky-700",
      bullets: [
        `حتى ${basicMax} منتجاً أساسياً بدلاً من ${freeMax} منتجات`,
        "تخصيص ألوان المتجر الـ 6 + صورة الغلاف + خصومات المنتجات",
        "إمكانية الترقية للاحترافية لاحقاً مع ترحيل الأيام المتبقية",
      ],
      successMessage: isWhatsAppMode
        ? "تم تسجيل طلب الباقة الأساسية بنجاح؛ يمكنك التواصل عبر واتساب الآن لإتمام الدفع وتفعيل الباقة فوراً."
        : "سيقوم فريق الإدارة بمراجعة بيانات التحويل وتفعيل الباقة الأساسية السنوية في أقرب وقت.",
      submitLabelPrefix: isWhatsAppMode
        ? isSamePlanRenewal
          ? "إرسال طلب تجديد الأساسية"
          : "إرسال طلب الباقة الأساسية"
        : "إرسال سند الإيداع",
    };
  }

  const amountSar =
    request.targetPlanCode === "basic_annual"
      ? livePlans.proPriceSar
      : request.amountSar ?? livePlans.proPriceSar;
  const proMax = request.proMaxProducts ?? livePlans.proMax;
  const slotSize = request.extraSlotSize ?? livePlans.extraSlotSize;
  const slotPrice = request.extraSlotPriceSar ?? livePlans.extraSlotPriceSar;
  const isProRenewal =
    request.isRenewal && request.currentPlanCode !== "basic_annual";

  return {
    title: isProRenewal
      ? "تجديد الباقة الاحترافية"
      : "ترقية إلى الباقة الاحترافية",
    subtitle: isWhatsAppMode
      ? "أرسل طلبك الآن وسنتواصل معك عبر واتساب لإتمام الدفع وتفعيل الباقة فوراً."
      : "حوّل مبلغ الاشتراك ثم ارفع سند الإيداع لتفعيل الباقة فور المراجعة.",
    cardTitle: livePlans.proName,
    cardBadge: isProRenewal ? "تجديد سنوي" : "ترقية سنوية",
    amountSar,
    periodSuffix: "/ سنوياً",
    accentBox: "border-emerald-200 bg-emerald-50/60",
    accentIconBg: "bg-emerald-50 text-emerald-600",
    accentCheckBg: "bg-emerald-600",
    accentPrice: "text-emerald-700",
    bullets: [
      `حتى ${proMax} منتجاً أساسياً بدلاً من ${freeMax} منتجات`,
      "خصومات المنتجات + ألوان المتجر الـ 6 + الغلاف + الشريط الإعلاني",
      `حزم إضافية (+${slotSize} منتجات بـ ${slotPrice} ر.س) + أهلية توثيق المتجر`,
    ],
    successMessage: isWhatsAppMode
      ? "تم تسجيل طلب الباقة الاحترافية بنجاح؛ يمكنك التواصل عبر واتساب الآن لإتمام الدفع وتفعيل الباقة فوراً."
      : "سيقوم فريق الإدارة بمراجعة بيانات التحويل وتفعيل الباقة الاحترافية السنوية في أقرب وقت.",
    submitLabelPrefix: isWhatsAppMode
      ? isProRenewal
        ? "إرسال طلب التجديد"
        : "إرسال طلب الباقة الاحترافية"
      : "إرسال سند الإيداع",
  };
}

function UnifiedDepositModalBody({
  request,
  onClose,
  userId,
  storeId,
  storeName = "",
  defaultSenderName = "",
  defaultSenderPhone = "",
  initialGiftCode = "",
  onSuccess,
  onGiftRedeemed,
}: Omit<UnifiedDepositModalProps, "request"> & {
  request: DepositPaymentRequest;
}) {
  const toast = useToast();
  const [senderName, setSenderName] = useState(defaultSenderName);
  const [senderPhone, setSenderPhone] = useState(defaultSenderPhone);
  const [transferReference, setTransferReference] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preparingFile, setPreparingFile] = useState(false);
  const [fileNote, setFileNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [submittedDeposit, setSubmittedDeposit] =
    useState<SubmittedDeposit | null>(null);
  const [depositFlow, setDepositFlow] = useState<DepositFlowConfig>(
    DEFAULT_DEPOSIT_FLOW
  );
  const [loadingFlow, setLoadingFlow] = useState(true);

  // حالة الكود الموحّدة الذكية (تقبل أكواد الخصم + بطاقات التفعيل الفورية بدون صدام)
  const [codeInput, setCodeInput] = useState(() =>
    normalizeGiftCodeInput(initialGiftCode)
  );
  const [checkingCode, setCheckingCode] = useState(
    () => normalizeGiftCodeInput(initialGiftCode).length >= 3
  );
  const [redeemingInstant, setRedeemingInstant] = useState(false);
  const [codeError, setCodeError] = useState("");
  const [codePreview, setCodePreview] = useState<GiftCodePreviewResult | null>(
    null
  );
  const [instantSuccess, setInstantSuccess] =
    useState<GiftCodeRedeemResult | null>(null);

  const [openedAtMs] = useState(() => Date.now());
  const [selectedPlanCode, setSelectedPlanCode] = useState<
    "basic_annual" | "pro_annual"
  >(() =>
    request.kind === "plan_upgrade" && request.targetPlanCode === "basic_annual"
      ? "basic_annual"
      : "pro_annual"
  );

  const [livePlans, setLivePlans] = useState<LivePlanSnapshot>({
    freeMax: request.kind === "plan_upgrade" ? request.freeMaxProducts ?? 10 : 10,
    hasBasicPlan: false,
    basicName: "الباقة الأساسية (سنوية)",
    basicMax:
      request.kind === "plan_upgrade" ? request.basicMaxProducts ?? 25 : 25,
    basicPriceSar:
      request.kind === "plan_upgrade" ? request.basicPriceSar ?? 100 : 100,
    proName: "الباقة الاحترافية (سنوية)",
    proMax: request.kind === "plan_upgrade" ? request.proMaxProducts ?? 50 : 50,
    proPriceSar:
      request.kind === "plan_upgrade" ? request.amountSar ?? 200 : 200,
    extraSlotSize:
      request.kind === "plan_upgrade" ? request.extraSlotSize ?? 10 : 10,
    extraSlotPriceSar:
      request.kind === "plan_upgrade" ? request.extraSlotPriceSar ?? 5 : 5,
  });

  // جلب القيم الحية للباقات إذا فُتح المودال من خارج صفحة الإعدادات
  useEffect(() => {
    if (request.kind !== "plan_upgrade") return;
    let active = true;
    const db = createClient();
    db.from("plans")
      .select(
        "code, name, max_products, price_sar, extra_slot_size, extra_slot_price_sar, is_active"
      )
      .in("code", ["free", "basic_annual", "pro_annual"])
      .then(({ data }) => {
        if (!active || !Array.isArray(data)) return;
        type Row = {
          code: string;
          name?: string | null;
          max_products?: number | null;
          price_sar?: number | null;
          extra_slot_size?: number | null;
          extra_slot_price_sar?: number | null;
          is_active?: boolean | null;
        };
        const rows = data as Row[];
        const freeRow = rows.find((r) => r.code === "free");
        const basicRow = rows.find(
          (r) => r.code === "basic_annual" && r.is_active !== false
        );
        const proRow = rows.find((r) => r.code === "pro_annual");
        setLivePlans((prev) => ({
          freeMax:
            freeRow && Number(freeRow.max_products) > 0
              ? Number(freeRow.max_products)
              : prev.freeMax,
          hasBasicPlan: Boolean(basicRow),
          basicName: basicRow?.name?.trim() || prev.basicName,
          basicMax:
            basicRow && Number(basicRow.max_products) > 0
              ? Number(basicRow.max_products)
              : prev.basicMax,
          basicPriceSar:
            basicRow && Number(basicRow.price_sar) > 0
              ? Number(basicRow.price_sar)
              : prev.basicPriceSar,
          proName: proRow?.name?.trim()
            ? proRow.name.replace("المدفوعة", "الاحترافية")
            : prev.proName,
          proMax:
            proRow && Number(proRow.max_products) > 0
              ? Number(proRow.max_products)
              : prev.proMax,
          proPriceSar:
            proRow && Number(proRow.price_sar) > 0
              ? Number(proRow.price_sar)
              : prev.proPriceSar,
          extraSlotSize:
            proRow && Number(proRow.extra_slot_size) > 0
              ? Number(proRow.extra_slot_size)
              : prev.extraSlotSize,
          extraSlotPriceSar:
            proRow && Number(proRow.extra_slot_price_sar) > 0
              ? Number(proRow.extra_slot_price_sar)
              : prev.extraSlotPriceSar,
        }));
      });
    return () => {
      active = false;
    };
  }, [request.kind]);

  // جلب وضع استقبال الطلبات (واتساب أو إيداع مباشر) + رقم واتساب المنصة
  useEffect(() => {
    let active = true;
    const db = createClient();
    db.from("platform_settings")
      .select("key, value")
      .in("key", ["deposit_flow", "general"])
      .then(({ data }) => {
        if (!active) return;
        const rows = (data || []) as Array<{ key: string; value: unknown }>;
        const flowRow = rows.find((r) => r.key === "deposit_flow");
        const genRow = rows.find((r) => r.key === "general");
        const supportWa =
          genRow?.value &&
          typeof genRow.value === "object" &&
          typeof (genRow.value as Record<string, unknown>).support_whatsapp ===
            "string"
            ? String((genRow.value as Record<string, unknown>).support_whatsapp)
            : "";
        setDepositFlow(parseDepositFlowConfig(flowRow?.value, supportWa));
        setLoadingFlow(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const isWhatsAppMode = depositFlow.mode === "whatsapp_request";
  const effectiveSelectedPlanCode: "basic_annual" | "pro_annual" =
    livePlans.hasBasicPlan ? selectedPlanCode : "pro_annual";
  const isCurrentActiveBasic =
    request.kind === "plan_upgrade" &&
    request.currentPlanCode === "basic_annual" &&
    request.currentSubscriptionStatus === "active";
  const isCurrentActivePro =
    request.kind === "plan_upgrade" &&
    request.currentPlanCode === "pro_annual" &&
    request.currentSubscriptionStatus === "active" &&
    !request.isRenewal;
  const showPlanPicker =
    request.kind === "plan_upgrade" &&
    livePlans.hasBasicPlan &&
    !isCurrentActivePro;
  const basicToProCarryoverDays =
    request.kind === "plan_upgrade" &&
    isCurrentActiveBasic &&
    effectiveSelectedPlanCode === "pro_annual"
      ? calculateProratedCarryoverDays(
          request.currentSubscriptionExpiresAt,
          livePlans.basicPriceSar,
          livePlans.proPriceSar,
          openedAtMs
        )
      : 0;
  const meta = getRequestPresentation(
    request,
    livePlans,
    isWhatsAppMode,
    effectiveSelectedPlanCode
  );

  const verifyGiftOrDiscountCode = async (
    rawCode: string,
    baseAmountSar: number
  ) => {
    const clean = normalizeGiftCodeInput(rawCode);
    if (clean.length < 3) {
      setCodeError("يرجى إدخال كود صحيح.");
      setCodePreview(null);
      return;
    }

    setCheckingCode(true);
    setCodeError("");
    try {
      const db = createClient();
      const { data, error } = await db.rpc("preview_platform_gift_code", {
        p_store_id: storeId,
        p_code: clean,
        p_request_type: request.kind,
        p_base_amount: baseAmountSar,
      });

      if (error) throw error;
      const result = data as GiftCodePreviewResult;
      setCodePreview(result);
      setCodeInput(result.code || clean);
    } catch (err: unknown) {
      setCodePreview(null);
      setCodeError(getErrorMessage(err, "تعذر التحقق من الكود."));
    } finally {
      setCheckingCode(false);
    }
  };

  // تطبيق تلقائي إذا فُتح المودال قادماً من بطاقة الكود في الإعدادات مع كود مسبق
  useEffect(() => {
    const cleanInitial = normalizeGiftCodeInput(initialGiftCode);
    if (cleanInitial.length < 3) return;
    let active = true;
    const db = createClient();

    db.rpc("preview_platform_gift_code", {
      p_store_id: storeId,
      p_code: cleanInitial,
      p_request_type: request.kind,
      p_base_amount: meta.amountSar,
    }).then(({ data, error }) => {
      if (!active) return;
      if (error) {
        setCodePreview(null);
        setCodeError(getErrorMessage(error, "تعذر التحقق من الكود."));
      } else {
        const result = data as GiftCodePreviewResult;
        setCodePreview(result);
        setCodeInput(result.code || cleanInitial);
        setCodeError("");
      }
      setCheckingCode(false);
    });

    return () => {
      active = false;
    };
  }, [initialGiftCode, storeId, request.kind, meta.amountSar]);

  const clearAppliedCode = () => {
    setCodeInput("");
    setCodePreview(null);
    setCodeError("");
  };

  const isAppliedDiscount =
    codePreview?.reward_type === "deposit_discount" &&
    codePreview.matches_request_type !== false &&
    Number(codePreview.discount_amount ?? 0) > 0 &&
    codePreview.final_amount !== null &&
    codePreview.final_amount !== undefined;

  const isInstantCode =
    codePreview !== null && isInstantRewardType(codePreview.reward_type);

  const isInstantMatchingModal =
    isInstantCode &&
    codePreview !== null &&
    doesInstantCodeMatchDepositKind(codePreview.reward_type, request.kind);

  const effectiveAmountSar = isAppliedDiscount
    ? Number(codePreview.final_amount)
    : meta.amountSar;

  const appliedDiscountSar = isAppliedDiscount
    ? Number(codePreview.discount_amount ?? 0)
    : 0;

  const handleInstantRedeem = async () => {
    if (!codePreview || !isInstantCode) return;
    setRedeemingInstant(true);
    setCodeError("");
    try {
      const db = createClient();
      const { data, error } = await db.rpc("redeem_platform_gift_code", {
        p_store_id: storeId,
        p_code: codePreview.code,
      });

      if (error) throw error;
      const result = data as GiftCodeRedeemResult;
      setInstantSuccess(result);
      toast.success(result.message || "تم تفعيل الهدية بنجاح!");
      if (onGiftRedeemed) {
        await onGiftRedeemed(result);
      }
    } catch (err: unknown) {
      const msg = getErrorMessage(err, "تعذر تفعيل بطاقة الهدية.");
      setCodeError(msg);
      toast.error(msg);
    } finally {
      setRedeemingInstant(false);
    }
  };

  const handleReceiptSelect = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const raw = e.target.files?.[0];
    e.target.value = "";
    if (!raw) return;

    setPreparingFile(true);
    setFileNote("");
    try {
      const { file: readyFile, wasCompressed } =
        await prepareDepositReceiptFile(raw);
      setFile(readyFile);
      if (wasCompressed) {
        setFileNote(
          `تم ضغط الصورة تلقائياً إلى ${formatFileSize(readyFile.size)}.`
        );
      }
    } catch (err: unknown) {
      setFile(null);
      toast.warning(
        getErrorMessage(
          err,
          "يرجى اختيار صورة أو ملف PDF بحجم لا يتجاوز 1 ميجابايت."
        )
      );
    } finally {
      setPreparingFile(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const cleanName = senderName.trim();
    const cleanPhone = senderPhone.trim();

    if (cleanName.length < 2) {
      toast.warning(
        isWhatsAppMode
          ? "يرجى إدخال اسمك الكامل."
          : "يرجى إدخال اسم المُودِع أو صاحب الحوالة."
      );
      return;
    }

    if (cleanPhone.length < 6) {
      toast.warning(
        isWhatsAppMode
          ? "يرجى إدخال رقم الواتساب للتواصل."
          : "يرجى إدخال رقم هاتف المُودِع للتواصل."
      );
      return;
    }

    if (!isWhatsAppMode) {
      if (!file) {
        toast.warning("يرجى رفع صورة أو ملف PDF لسند الإيداع أولاً.");
        return;
      }

      if (file.size > MAX_UPLOAD_BYTES) {
        toast.warning("حجم سند الإيداع يجب ألا يتجاوز 1 ميجابايت.");
        return;
      }
    }

    setConfirmSubmitOpen(true);
  };

  const executeDepositSubmit = async () => {
    const cleanName = senderName.trim();
    const cleanPhone = senderPhone.trim();
    setConfirmSubmitOpen(false);
    setSubmitting(true);
    const supabase = createClient();
    let uploadedPath: string | null = null;

    try {
      let planId: string | undefined;
      let resolvedAmount = effectiveAmountSar;

      if (request.kind === "plan_upgrade") {
        const { data: targetPlan, error: planErr } = await supabase
          .from("plans")
          .select("id, price_sar")
          .eq("code", effectiveSelectedPlanCode)
          .single();

        if (planErr || !targetPlan) {
          throw new Error(
            "تعذر العثور على الباقة المختارة. يرجى المحاولة لاحقاً."
          );
        }
        planId = targetPlan.id;
        if (!isAppliedDiscount) {
          resolvedAmount = Number(targetPlan.price_sar ?? resolvedAmount);
        }
      }

      if (!isWhatsAppMode && file) {
        const rawExt = file.name.split(".").pop()?.toLowerCase() || "jpg";
        const safeExt = /^[a-z0-9]{2,5}$/.test(rawExt) ? rawExt : "jpg";
        const fileTag =
          request.kind === "store_featured"
            ? `featured-${request.period}`
            : request.kind === "extra_slots"
            ? "slots"
            : "upgrade";
        uploadedPath = buildReceiptUploadPath(userId, fileTag, safeExt);

        const { error: uploadErr } = await supabase.storage
          .from(BANK_RECEIPTS_BUCKET)
          .upload(uploadedPath, file, {
            contentType: file.type || undefined,
          });
        if (uploadErr) throw uploadErr;
      }

      const insertPayload: Record<string, unknown> = {
        store_id: storeId,
        request_type: request.kind,
        requested_extra_slots:
          request.kind === "extra_slots" ? request.slotsAdded : 0,
        amount: resolvedAmount,
        currency: "SAR",
        sender_name: cleanName,
        sender_phone: cleanPhone,
        transfer_reference: isWhatsAppMode
          ? null
          : transferReference.trim() || null,
        receipt_path: uploadedPath,
        payment_method: isWhatsAppMode ? "whatsapp_request" : "direct_receipt",
      };

      if (isAppliedDiscount && codePreview?.code) {
        insertPayload.gift_code = codePreview.code;
      }

      if (planId) {
        insertPayload.plan_id = planId;
      }
      if (request.kind === "store_featured") {
        insertPayload.featured_period = request.period;
        insertPayload.requested_featured_days = request.days;
      }

      const { data: created, error: insertErr } = await supabase
        .from("deposit_requests")
        .insert(insertPayload)
        .select(
          "id, request_type, requested_extra_slots, featured_period, requested_featured_days, amount, original_amount, discount_amount, gift_code, currency, sender_name, sender_phone, transfer_reference, payment_method, status, note, created_at"
        )
        .single();

      if (insertErr) {
        if (uploadedPath) {
          await supabase.storage
            .from(BANK_RECEIPTS_BUCKET)
            .remove([uploadedPath]);
        }
        throw insertErr;
      }

      setSubmittedDeposit((created as SubmittedDeposit) || null);
      setSubmitted(true);
      if (created?.id) {
        triggerPushNotification({
          event: "new_deposit",
          depositId: String(created.id),
        });
      }
      if (created && onSuccess) {
        onSuccess(created as SubmittedDeposit);
      }
    } catch (err: unknown) {
      toast.error(
        getErrorMessage(
          err,
          isWhatsAppMode
            ? "حدث خطأ أثناء إرسال الطلب."
            : "حدث خطأ أثناء إرسال سند الإيداع."
        )
      );
    } finally {
      setSubmitting(false);
    }
  };

  const platformWaDigits = normalizeWhatsAppDigits(depositFlow.whatsapp_number);
  const whatsappConfirmUrl = (() => {
    if (!platformWaDigits) return "";
    const finalAmount = submittedDeposit?.amount ?? effectiveAmountSar;
    const appliedCode = submittedDeposit?.gift_code ?? (isAppliedDiscount ? codePreview?.code : null);
    const shortId = submittedDeposit?.id
      ? submittedDeposit.id.slice(0, 8).toUpperCase()
      : "";
    const lines = [
      "مرحباً إدارة منصة سلتك 👋",
      "أرسلت طلب خدمة من لوحة التحكم وأرغب في إتمام الدفع والتفعيل:",
      storeName ? `• المتجر: ${storeName}` : "",
      `• الخدمة: ${meta.cardTitle}`,
      appliedCode
        ? `• المبلغ المطلوب: ${finalAmount} ر.س (بعد كود الخصم: ${appliedCode})`
        : `• المبلغ المطلوب: ${finalAmount} ر.س`,
      `• الاسم: ${senderName.trim() || defaultSenderName}`,
      `• رقم التواصل: ${senderPhone.trim() || defaultSenderPhone}`,
      shortId ? `• رقم الطلب: #${shortId}` : "",
    ].filter(Boolean);
    return `https://wa.me/${platformWaDigits}?text=${encodeURIComponent(
      lines.join("\n")
    )}`;
  })();

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-3 backdrop-blur-sm sm:p-5"
      onClick={() => !submitting && !redeemingInstant && onClose()}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl bg-white text-right shadow-2xl"
        dir="rtl"
      >
        {/* ترويسة مدمجة وواضحة */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:px-6">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${meta.accentIconBg}`}
            >
              {renderRequestIcon(request.kind)}
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-lg font-black text-slate-900 sm:text-xl">
                {meta.title}
              </h2>
              <p className="truncate text-xs text-slate-500">{meta.subtitle}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={submitting || redeemingInstant}
            className="shrink-0 rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
            aria-label="إغلاق"
          >
            <X size={20} />
          </button>
        </div>

        {/* جسم المودال */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden p-4 sm:p-6">
          {instantSuccess ? (
            <div className="mx-auto max-w-md rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-center">
              <CheckCircle2 size={44} className="mx-auto text-emerald-600" />
              <h3 className="mt-3 text-lg font-black text-emerald-950">
                {instantSuccess.message}
              </h3>
              {instantSuccess.new_ends_at && (
                <p className="mt-1.5 text-xs font-bold text-emerald-800">
                  تاريخ انتهاء الباقة الجديد:{" "}
                  {formatGiftDateAr(instantSuccess.new_ends_at)}
                </p>
              )}
              {instantSuccess.new_featured_until && (
                <p className="mt-1.5 text-xs font-bold text-emerald-800">
                  تاريخ انتهاء التوثيق الجديد:{" "}
                  {formatGiftDateAr(instantSuccess.new_featured_until)}
                </p>
              )}
              {instantSuccess.new_limit && (
                <p className="mt-1.5 text-xs font-bold text-emerald-800">
                  الحد الفعلي الجديد للمنتجات: {instantSuccess.new_limit} منتجاً
                </p>
              )}
              <Button onClick={onClose} className="mt-5 w-full">
                تم، ممتاز!
              </Button>
            </div>
          ) : submitted ? (
            isWhatsAppMode ? (
              <div className="mx-auto max-w-md rounded-2xl border border-emerald-200 bg-emerald-50/70 p-6 text-center">
                <CheckCircle2 size={42} className="mx-auto text-emerald-600" />
                <h3 className="mt-3 text-lg font-black text-emerald-950">
                  تم استلام طلبك بنجاح!
                </h3>
                <p className="mt-1.5 text-xs leading-6 text-emerald-900/90">
                  {meta.successMessage}
                </p>

                <div className="mt-4 rounded-xl border border-emerald-200/80 bg-white/90 p-3.5 text-right text-xs space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">الخدمة</span>
                    <span className="font-black text-slate-900">
                      {meta.cardTitle}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">المبلغ المطلوب</span>
                    <span className="font-black text-emerald-700">
                      {submittedDeposit?.amount ?? effectiveAmountSar} ر.س
                    </span>
                  </div>
                  {submittedDeposit?.id && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500">رقم الطلب</span>
                      <span
                        dir="ltr"
                        className="font-mono font-black text-slate-700"
                      >
                        #{submittedDeposit.id.slice(0, 8).toUpperCase()}
                      </span>
                    </div>
                  )}
                </div>

                {whatsappConfirmUrl && (
                  <a
                    href={whatsappConfirmUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-4 py-3 text-sm font-black text-white shadow-sm hover:bg-emerald-700 transition"
                  >
                    <MessageCircle size={18} />
                    تواصل عبر واتساب لإتمام الدفع الآن
                  </a>
                )}

                <p className="mt-3 flex items-center justify-center gap-1.5 text-[11px] leading-5 text-slate-600">
                  <Clock size={13} className="shrink-0 text-emerald-600" />
                  يمكنك المبادرة عبر واتساب الآن لتسريع التفعيل، أو انتظار تواصلنا
                  معك خلال 24 ساعة كحد أقصى.
                </p>

                <Button
                  type="button"
                  variant="outline"
                  onClick={onClose}
                  className="mt-4 w-full bg-white"
                >
                  إغلاق
                </Button>
              </div>
            ) : (
              <div className="mx-auto max-w-md rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-center">
                <CheckCircle2 size={40} className="mx-auto text-emerald-600" />
                <h3 className="mt-3 text-lg font-black text-emerald-900">
                  تم استلام سند الإيداع بنجاح
                </h3>
                <p className="mt-1.5 text-xs leading-6 text-emerald-800">
                  {meta.successMessage}
                </p>
                <div className="mt-4 rounded-xl border border-emerald-200/80 bg-white/85 p-3.5 text-right text-xs leading-6 text-slate-700">
                  <p className="flex items-center gap-1.5 font-black text-emerald-900">
                    <Clock size={14} className="shrink-0 text-emerald-600" />
                    مدة المراجعة والتفعيل
                  </p>
                  <p className="mt-1 text-[11.5px] leading-5 text-slate-600">
                    تتم مراجعة السند والرد عليه <b>خلال 24 ساعة كحد أقصى</b> (حسب
                    ضغط الطلبات، وغالباً في وقت أسرع). لا داعي للقلق إن لم يظهر
                    التغيير فوراً؛ سيتفعّل طلبك تلقائياً فور الاعتماد ويمكنك متابعة
                    حالته من <b>سجل طلبات الإيداع</b>.
                  </p>
                </div>
                <Button onClick={onClose} className="mt-5 w-full">
                  حسناً
                </Button>
              </div>
            )
          ) : loadingFlow ? (
            <div className="flex flex-col items-center justify-center gap-2.5 py-16 text-slate-400">
              <Loader2 size={28} className="animate-spin text-emerald-600" />
              <p className="text-xs font-bold">جارٍ تجهيز تفاصيل الطلب...</p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* شريط الكود الذكي الموحّد (كود خصم أو بطاقة هدية) */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-black text-slate-800">
                    <Gift size={15} className="text-emerald-600" />
                    هل لديك كود خصم أو بطاقة هدية؟
                  </span>
                  {codePreview && (
                    <button
                      type="button"
                      onClick={clearAppliedCode}
                      disabled={submitting || redeemingInstant}
                      className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                    >
                      إزالة الكود
                    </button>
                  )}
                </div>

                <div className="mt-2 flex gap-2">
                  <input
                    type="text"
                    dir="ltr"
                    value={codeInput}
                    onChange={(e) => {
                      setCodeInput(normalizeGiftCodeInput(e.target.value));
                      if (codeError) setCodeError("");
                      if (codePreview) setCodePreview(null);
                    }}
                    placeholder="أدخل الكود هنا (مثال: SAVE-2026 أو GIFT-...)"
                    maxLength={36}
                    disabled={checkingCode || submitting || redeemingInstant}
                    className="h-9 flex-1 rounded-xl border border-slate-200 bg-white px-3 text-left font-mono text-xs font-black uppercase outline-emerald-500"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={
                      checkingCode ||
                      submitting ||
                      redeemingInstant ||
                      codeInput.trim().length < 3
                    }
                    onClick={() =>
                      void verifyGiftOrDiscountCode(codeInput, meta.amountSar)
                    }
                    className="h-9 shrink-0"
                  >
                    {checkingCode ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      "تطبيق"
                    )}
                  </Button>
                </div>

                {codeError && (
                  <p className="mt-2 flex items-center gap-1.5 text-[11px] font-bold text-rose-600">
                    <AlertCircle size={13} className="shrink-0" />
                    {codeError}
                  </p>
                )}

                {/* حالة 1: كود خصم مطبّق بنجاح */}
                {isAppliedDiscount && codePreview && (
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-900">
                    <span className="flex items-center gap-1.5">
                      <Percent size={14} className="text-emerald-600" />
                      تم تطبيق الخصم ({formatGiftRewardSummary(codePreview)}) ·
                      وفّرت {appliedDiscountSar} ر.س!
                    </span>
                    <span className="font-black text-emerald-700">
                      {isWhatsAppMode ? "المبلغ النهائي:" : "الصافي للتحويل:"}{" "}
                      {effectiveAmountSar} ر.س
                    </span>
                  </div>
                )}

                {/* حالة 2: كود خصم لكنه مخصص لخدمة أخرى أو يتجاوز المبلغ */}
                {codePreview?.reward_type === "deposit_discount" &&
                  codePreview.matches_request_type === false && (
                    <div className="mt-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900">
                      <p className="flex items-center gap-1.5">
                        <AlertCircle size={14} className="shrink-0" />
                        {codePreview.mismatch_reason ||
                          "هذا الكود غير مخصص لهذا النوع من الطلبات."}
                      </p>
                      {(codePreview.applicable_request_types || []).length >
                        0 && (
                        <p className="mt-1 text-[11px] font-normal text-amber-800">
                          الطلبات المشمولة بهذا الكود:{" "}
                          {(codePreview.applicable_request_types || [])
                            .map((t) => DEPOSIT_REQUEST_TYPE_LABELS[t])
                            .join("، ")}
                        </p>
                      )}
                    </div>
                  )}

                {/* حالة 3: بطاقة تفعيل فورية لخدمة مختلفة عن المودال المفتوح */}
                {isInstantCode && !isInstantMatchingModal && codePreview && (
                  <div className="mt-2.5 rounded-xl border border-sky-200 bg-sky-50 p-3 text-xs">
                    <p className="font-black text-sky-950">
                      🎁 هذا الكود هو بطاقة تفعيل فورية لـ «
                      {formatGiftRewardSummary(codePreview)}» وليس خصماً على «
                      {DEPOSIT_REQUEST_TYPE_LABELS[request.kind]}».
                    </p>
                    {!codePreview.eligible && codePreview.ineligible_reason ? (
                      <p className="mt-1 font-bold text-amber-800">
                        {codePreview.ineligible_reason}
                      </p>
                    ) : (
                      <p className="mt-1 text-sky-800">
                        يمكنك تفعيل هذه الهدية مجاناً الآن مباشرة، أو إزالة
                        الكود ومتابعة طلبك الحالي.
                      </p>
                    )}
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      {codePreview.eligible && (
                        <Button
                          type="button"
                          size="sm"
                          disabled={redeemingInstant}
                          onClick={() => void handleInstantRedeem()}
                        >
                          {redeemingInstant ? (
                            <Loader2 size={14} className="animate-spin" />
                          ) : (
                            <CheckCircle2 size={14} />
                          )}
                          تفعيل ({formatGiftRewardSummary(codePreview)}) الآن
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={redeemingInstant}
                        onClick={clearAppliedCode}
                      >
                        إزالة الكود ومتابعة الطلب
                      </Button>
                    </div>
                  </div>
                )}
              </div>

              {/* حالة 4 (Auto-Pivot): بطاقة تفعيل فورية مطابقة للمودال -> إخفاء التحويل والسند بالكامل! */}
              {isInstantMatchingModal && codePreview ? (
                <div className="rounded-3xl border-2 border-emerald-200 bg-emerald-50/70 p-6 text-center">
                  <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-emerald-600 text-white shadow-sm">
                    <Gift size={28} />
                  </span>
                  <h3 className="mt-3 text-lg font-black text-emerald-950">
                    بطاقة تفعيل فورية — مجاناً بدون تحويل أو سند!
                  </h3>
                  <p className="mt-1 text-sm font-bold text-emerald-800">
                    {formatGiftRewardSummary(codePreview)}
                  </p>

                  {codePreview.reward_type === "plan_activation" &&
                    codePreview.projected_ends_at && (
                      <p className="mt-1.5 text-xs font-bold text-emerald-700">
                        {codePreview.is_extension
                          ? `تمديد تراكمي فوق اشتراكك الحالي حتى: ${formatGiftDateAr(
                              codePreview.projected_ends_at
                            )}`
                          : `يستمر الاشتراك حتى تاريخ: ${formatGiftDateAr(
                              codePreview.projected_ends_at
                            )}`}
                      </p>
                    )}

                  {codePreview.reward_type === "store_featured" &&
                    codePreview.eligible &&
                    codePreview.projected_featured_until && (
                      <p className="mt-1.5 text-xs font-bold text-emerald-700">
                        {codePreview.is_extension
                          ? `تمديد تراكمي للتوثيق حتى: ${formatGiftDateAr(
                              codePreview.projected_featured_until
                            )}`
                          : `يستمر التوثيق حتى تاريخ: ${formatGiftDateAr(
                              codePreview.projected_featured_until
                            )}`}
                      </p>
                    )}

                  {codePreview.reward_type === "extra_slots" &&
                    codePreview.eligible && (
                      <p className="mt-1.5 text-xs font-bold text-emerald-700">
                        سيرتفع حد متجرك من {codePreview.current_limit} إلى{" "}
                        {codePreview.projected_limit} منتجاً فوراً.
                      </p>
                    )}

                  {!codePreview.eligible && codePreview.ineligible_reason && (
                    <div className="mx-auto mt-3 max-w-md rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-bold text-amber-800">
                      {codePreview.ineligible_reason}
                    </div>
                  )}

                  <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                    <Button
                      type="button"
                      size="lg"
                      disabled={!codePreview.eligible || redeemingInstant}
                      onClick={() => void handleInstantRedeem()}
                    >
                      {redeemingInstant ? (
                        <>
                          <Loader2 size={16} className="animate-spin" />
                          جارٍ التفعيل الفوري...
                        </>
                      ) : (
                        <>
                          <CheckCircle2 size={16} />
                          تفعيل الآن مجاناً
                        </>
                      )}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={redeemingInstant}
                      onClick={clearAppliedCode}
                    >
                      {isWhatsAppMode
                        ? "إزالة الكود والعودة للطلب"
                        : "إزالة الكود والعودة للتحويل البنكي"}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  {/* اختيار الباقة السريع (الأساسية 100 ر.س / الاحترافية 200 ر.س) */}
                  {showPlanPicker && (
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      {(
                        [
                          {
                            code: "basic_annual" as const,
                            name: livePlans.basicName,
                            price: livePlans.basicPriceSar,
                            badge: isCurrentActiveBasic
                              ? "تجديد باقتك الحالية"
                              : "اقتصادية",
                            summary: `حتى ${livePlans.basicMax} منتجاً + ألوان المتجر والغلاف + خصومات المنتجات`,
                          },
                          {
                            code: "pro_annual" as const,
                            name: livePlans.proName,
                            price: livePlans.proPriceSar,
                            badge: isCurrentActiveBasic
                              ? "ترقية للاحترافية"
                              : "الأكثر طلباً",
                            summary: `حتى ${livePlans.proMax} منتجاً + الخصومات + الإعلان + الحزم + التوثيق`,
                          },
                        ] as const
                      ).map((opt) => {
                        const active = effectiveSelectedPlanCode === opt.code;
                        return (
                          <button
                            key={opt.code}
                            type="button"
                            disabled={submitting || checkingCode}
                            onClick={() => {
                              if (selectedPlanCode === opt.code) return;
                              setSelectedPlanCode(opt.code);
                              if (
                                codePreview?.reward_type ===
                                  "deposit_discount" &&
                                codePreview.code
                              ) {
                                void verifyGiftOrDiscountCode(
                                  codePreview.code,
                                  opt.price
                                );
                              }
                            }}
                            className={`flex flex-col items-start rounded-2xl border-2 p-3.5 text-right transition cursor-pointer ${
                              active
                                ? opt.code === "pro_annual"
                                  ? "border-emerald-600 bg-emerald-50/60 shadow-xs"
                                  : "border-sky-600 bg-sky-50/60 shadow-xs"
                                : "border-slate-200 bg-white hover:border-slate-300"
                            }`}
                          >
                            <div className="flex w-full items-center justify-between gap-2">
                              <span className="text-xs font-black text-slate-900">
                                {opt.name}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
                                  active
                                    ? opt.code === "pro_annual"
                                      ? "bg-emerald-600 text-white"
                                      : "bg-sky-600 text-white"
                                    : "bg-slate-100 text-slate-500"
                                }`}
                              >
                                {opt.badge}
                              </span>
                            </div>
                            <p className="mt-1 text-base font-black text-emerald-700">
                              {opt.price} ر.س
                              <span className="mr-1 text-[10px] font-bold text-slate-400">
                                / سنوياً
                              </span>
                            </p>
                            <p className="mt-1 text-[11px] leading-4 text-slate-600">
                              {opt.summary}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {basicToProCarryoverDays > 0 && (
                    <div className="rounded-2xl border border-emerald-200 bg-emerald-50/80 px-3.5 py-2.5 text-xs font-bold text-emerald-900">
                      ✨ ترحيل تلقائي لرصيدك المتبقي: عند الترقية من الباقة
                      الأساسية، ستحصل على <b>سنة كاملة + {basicToProCarryoverDays} يوماً إضافياً</b>{" "}
                      في الباقة الاحترافية تلقائياً (محسوبة بنسبة سعر الباقتين).
                    </div>
                  )}

                  <div className="grid gap-5 md:grid-cols-12 md:items-start">
                  {/* العمود الأيمن: ملخص الخدمة + حسابات الإيداع */}
                  <div className="min-w-0 space-y-4 md:col-span-6">
                    <div className={`rounded-2xl border p-4 ${meta.accentBox}`}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-white ${meta.accentCheckBg}`}
                          >
                            <Check size={12} />
                          </span>
                          <div className="min-w-0">
                            <h3 className="truncate text-sm font-black text-slate-900">
                              {meta.cardTitle}
                            </h3>
                            <p
                              className={`text-[11px] font-bold ${meta.accentPrice}`}
                            >
                              {meta.cardBadge}
                            </p>
                          </div>
                        </div>

                        <div className="shrink-0 text-left">
                          {isAppliedDiscount && (
                            <p className="text-xs font-bold text-slate-400 line-through">
                              {meta.amountSar} ر.س
                            </p>
                          )}
                          <p
                            className={`text-lg font-black ${meta.accentPrice}`}
                          >
                            {effectiveAmountSar} ر.س
                          </p>
                          <p className="text-[10px] font-bold text-slate-500">
                            {meta.periodSuffix}
                          </p>
                        </div>
                      </div>

                      <ul className="mt-3 space-y-1 border-t border-slate-200/70 pt-2.5 text-[11px] font-bold text-slate-700">
                        {meta.bullets.map((bullet) => (
                          <li key={bullet} className="flex items-center gap-1.5">
                            <Check
                              size={13}
                              className={`shrink-0 ${meta.accentPrice}`}
                            />
                            <span>{bullet}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {isWhatsAppMode ? (
                      <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/40 p-4">
                        <p className="flex items-center gap-1.5 text-xs font-black text-emerald-950">
                          <ShieldCheck size={15} className="text-emerald-600" />
                          كيف تتم عملية الدفع والتفعيل؟
                        </p>
                        <ol className="mt-2.5 space-y-2 text-[11.5px] leading-5 text-slate-700">
                          <li className="flex items-start gap-2">
                            <span className="mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full bg-emerald-600 text-[10px] font-black text-white">
                              1
                            </span>
                            <span>
                              أرسل طلبك الآن من النموذج المقابل{" "}
                              <b>دون الحاجة للتحويل المسبق</b>.
                            </span>
                          </li>
                          <li className="flex items-start gap-2">
                            <span className="mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full bg-emerald-600 text-[10px] font-black text-white">
                              2
                            </span>
                            <span>
                              تواصل معنا مباشرة عبر <b>واتساب المنصة</b> (أو انتظر
                              تواصلنا معك) لتزويدك ببيانات الإيداع وتفعيل الخدمة
                              فوراً.
                            </span>
                          </li>
                        </ol>
                      </div>
                    ) : (
                      <PaymentAccountsBox amountSar={effectiveAmountSar} />
                    )}
                  </div>

                  {/* العمود الأيسر: بيانات التواصل أو بيانات التحويل ورفع السند */}
                  <form
                    onSubmit={handleSubmit}
                    className="flex min-w-0 flex-col justify-between space-y-4 rounded-2xl border border-slate-100 bg-slate-50/50 p-4 md:col-span-6"
                  >
                    <div className="min-w-0 space-y-3.5">
                      <p className="text-xs font-black text-slate-800">
                        {isWhatsAppMode
                          ? "بيانات التواصل لإتمام الطلب عبر واتساب"
                          : "تأكيد بيانات التحويل وسند الإيداع"}
                      </p>

                      <div>
                        <label className="mb-1 block text-xs font-bold text-slate-700">
                          {isWhatsAppMode
                            ? "اسمك الكامل"
                            : "اسم المُودِع / صاحب الحوالة"}
                        </label>
                        <input
                          type="text"
                          required
                          value={senderName}
                          onChange={(e) => setSenderName(e.target.value)}
                          placeholder={
                            isWhatsAppMode
                              ? "مثال: محمد علي"
                              : "الاسم الثلاثي كما في السند"
                          }
                          className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-emerald-500"
                        />
                      </div>

                      {isWhatsAppMode ? (
                        <div>
                          <label className="mb-1 block text-xs font-bold text-slate-700">
                            رقم الواتساب للتواصل
                          </label>
                          <input
                            type="tel"
                            required
                            dir="ltr"
                            value={senderPhone}
                            onChange={(e) => setSenderPhone(e.target.value)}
                            placeholder="777000000"
                            className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-left text-sm outline-emerald-500"
                          />
                          <p className="mt-1.5 text-[11px] text-slate-500">
                            سنتواصل معك على هذا الرقم عبر واتساب لتأكيد بيانات
                            الدفع وتفعيل الخدمة، كما سيظهر لك زر واتساب مباشر
                            فور إرسال الطلب.
                          </p>
                        </div>
                      ) : (
                        <>
                          <div className="grid gap-3 sm:grid-cols-2">
                            <div>
                              <label className="mb-1 block text-xs font-bold text-slate-700">
                                رقم هاتف المُودِع
                              </label>
                              <input
                                type="tel"
                                required
                                dir="ltr"
                                value={senderPhone}
                                onChange={(e) => setSenderPhone(e.target.value)}
                                placeholder="777000000"
                                className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-left text-sm outline-emerald-500"
                              />
                            </div>

                            <div>
                              <label className="mb-1 block text-xs font-bold text-slate-700">
                                رقم الحوالة / العملية (اختياري)
                              </label>
                              <input
                                type="text"
                                maxLength={80}
                                dir="ltr"
                                value={transferReference}
                                onChange={(e) =>
                                  setTransferReference(e.target.value)
                                }
                                placeholder="مثال: 98451230"
                                className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-left font-mono text-sm outline-emerald-500"
                              />
                            </div>
                          </div>

                          <div className="min-w-0">
                            <label className="mb-1 block text-xs font-bold text-slate-700">
                              سند الإيداع (صورة أو PDF · حتى 1 ميجابايت)
                            </label>
                            <label
                              className={`flex w-full min-w-0 cursor-pointer flex-col items-center justify-center gap-1.5 overflow-hidden rounded-2xl border-2 border-dashed border-slate-200 bg-white p-4 text-center text-xs font-bold text-slate-500 hover:border-emerald-400 hover:bg-emerald-50/30 transition ${
                                preparingFile
                                  ? "pointer-events-none opacity-70"
                                  : ""
                              }`}
                            >
                              <div className="flex w-full min-w-0 items-center justify-center gap-2">
                                {preparingFile ? (
                                  <Loader2
                                    size={16}
                                    className="shrink-0 animate-spin text-emerald-600"
                                  />
                                ) : (
                                  <Upload size={16} className="shrink-0" />
                                )}
                                {preparingFile ? (
                                  <span className="truncate">
                                    جارٍ تجهيز وضغط الملف...
                                  </span>
                                ) : file ? (
                                  <span className="flex min-w-0 max-w-full items-center gap-1.5">
                                    <span
                                      dir="ltr"
                                      title={file.name}
                                      className="min-w-0 truncate text-slate-800"
                                    >
                                      {file.name}
                                    </span>
                                    <span className="shrink-0 rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                                      {formatFileSize(file.size)}
                                    </span>
                                  </span>
                                ) : (
                                  <span className="truncate">
                                    اختر صورة أو PDF لسند الإيداع
                                  </span>
                                )}
                              </div>
                              <span className="text-[11px] font-normal text-slate-400">
                                يتم ضغط الصور الكبيرة تلقائياً لتسريع الرفع
                              </span>
                              <input
                                type="file"
                                accept="image/jpeg,image/png,image/webp,.pdf"
                                disabled={preparingFile || submitting}
                                className="hidden"
                                onChange={handleReceiptSelect}
                              />
                            </label>
                            {fileNote && (
                              <p className="mt-1.5 text-[11px] font-bold text-emerald-700">
                                {fileNote}
                              </p>
                            )}
                          </div>
                        </>
                      )}
                    </div>

                    <div className="flex items-center gap-2.5 pt-1">
                      <Button
                        type="button"
                        variant="outline"
                        onClick={onClose}
                        disabled={submitting || preparingFile}
                        className="flex-1"
                      >
                        إلغاء
                      </Button>
                      <Button
                        type="submit"
                        disabled={submitting || preparingFile}
                        className="flex-[1.8]"
                      >
                        {submitting
                          ? "جارٍ الإرسال..."
                          : `${meta.submitLabelPrefix} (${effectiveAmountSar} ر.س)`}
                      </Button>
                    </div>
                  </form>
                </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      <ConfirmationModal
        isOpen={confirmSubmitOpen}
        onClose={() => setConfirmSubmitOpen(false)}
        onConfirm={() => void executeDepositSubmit()}
        isLoading={submitting}
        variant="success"
        title={
          request.kind === "store_featured"
            ? "تأكيد طلب التوثيق"
            : request.kind === "extra_slots"
            ? "تأكيد طلب الإضافة"
            : "تأكيد تقديم طلب الإيداع"
        }
        description={`هل أنت متأكد من إرسال طلب «${meta.cardTitle}» بقيمة ${effectiveAmountSar} ر.س؟\n${
          isWhatsAppMode
            ? "سيتم تسجيل الطلب لتتمكن من إتمام الدفع عبر واتساب وتفعيل الخدمة."
            : "سيتم رفع سند الإيداع وإرسال الطلب لمراجعة الإدارة."
        }`}
        confirmText="تأكيد وإرسال"
        cancelText="تراجع"
      />
    </div>
  );
}

export function UnifiedDepositModal({
  request,
  initialGiftCode = "",
  ...rest
}: UnifiedDepositModalProps) {
  if (!request) return null;
  const modalKey =
    request.kind === "store_featured"
      ? `featured-${request.period}-${request.amountSar}-${initialGiftCode}`
      : request.kind === "extra_slots"
      ? `slots-${request.bundles}-${request.amountSar}-${initialGiftCode}`
      : `upgrade-${request.isRenewal ? "renew" : "new"}-${
          request.targetPlanCode ?? "pro"
        }-${request.amountSar ?? "live"}-${initialGiftCode}`;
  return (
    <UnifiedDepositModalBody
      key={modalKey}
      request={request}
      initialGiftCode={initialGiftCode}
      {...rest}
    />
  );
}
