"use client";

import React, { useState } from "react";
import {
  BadgeCheck,
  Check,
  CheckCircle2,
  Loader2,
  PackagePlus,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { PaymentAccountsBox } from "@/components/dashboard/PaymentAccountsBox";
import { useToast } from "@/components/ui/toast";
import { createClient } from "@/lib/supabase/client";
import {
  BANK_RECEIPTS_BUCKET,
  formatFileSize,
  MAX_UPLOAD_BYTES,
  prepareDepositReceiptFile,
} from "@/lib/upload";
import { getErrorMessage } from "@/lib/utils";

export interface SubmittedDeposit {
  id: string;
  request_type: string;
  requested_extra_slots: number;
  featured_period?: "monthly" | "yearly" | null;
  requested_featured_days?: number;
  amount: number;
  currency: string;
  sender_name: string | null;
  sender_phone: string | null;
  status: string;
  note: string | null;
  created_at: string;
}

export type DepositPaymentRequest =
  | {
      kind: "plan_upgrade";
      isRenewal?: boolean;
      amountSar?: number;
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
  defaultSenderName?: string;
  defaultSenderPhone?: string;
  onSuccess?: (deposit: SubmittedDeposit) => void;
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

function getRequestPresentation(request: DepositPaymentRequest) {
  if (request.kind === "store_featured") {
    const periodLabel = request.period === "yearly" ? "سنوي" : "شهري";
    return {
      title: "توثيق وتمييز المتجر",
      subtitle: "ارفع سند الإيداع لتفعيل شارة «متجر موثّق ✓» وعرض متجرك بالرئيسية.",
      cardTitle: `توثيق متجر (${periodLabel} · ${request.days} يوماً)`,
      cardBadge: "محدد للتفعيل",
      amountSar: request.amountSar,
      periodSuffix: `/ ${request.days} يوماً`,
      accentBox: "border-sky-500 bg-sky-50/40",
      accentIconBg: "bg-sky-50 text-sky-600",
      accentCheckBg: "bg-sky-600",
      accentPrice: "text-sky-700",
      bullets: [
        "شارة «متجر موثّق ✓» داخل صفحة متجرك وفي التذييل",
        "ظهور متجرك في قسم المتاجر الموثّقة والمميزة بالصفحة الرئيسية",
        "يتم تمديد المدة تلقائياً عند التجديد المبكر",
      ],
      successMessage:
        "سيقوم فريق الإدارة بمراجعة سند التحويل وتفعيل توثيق وتمييز متجرك في أقرب وقت.",
      submitLabel: `إرسال سند توثيق المتجر (${request.amountSar} ر.س)`,
    };
  }

  if (request.kind === "extra_slots") {
    return {
      title: "زيادة حصة المنتجات",
      subtitle: "ارفع سند الإيداع لإضافة الحصة الإضافية إلى متجرك فور المراجعة.",
      cardTitle: `إضافة +${request.slotsAdded} منتج إضافي`,
      cardBadge: `${request.bundles} ${request.bundles === 1 ? "حزمة" : "حزم"}`,
      amountSar: request.amountSar,
      periodSuffix: "لمرة واحدة",
      accentBox: "border-emerald-500 bg-emerald-50/40",
      accentIconBg: "bg-emerald-50 text-emerald-600",
      accentCheckBg: "bg-emerald-600",
      accentPrice: "text-emerald-700",
      bullets: [
        `زيادة فورية بمقدار +${request.slotsAdded} منتج إلى حد متجرك الحالي`,
        "تُشترى لمرة واحدة وتبقى مفعّلة تلقائياً مع كل تجديد سنوي",
        "يمكنك طلب حزم إضافية أخرى في أي وقت",
      ],
      successMessage: `سيقوم فريق الإدارة بمراجعة السند وإضافة +${request.slotsAdded} منتج إلى حصة متجرك في أقرب وقت.`,
      submitLabel: `إرسال سند إضافة +${request.slotsAdded} منتج (${request.amountSar} ر.س)`,
    };
  }

  const amountSar = request.amountSar ?? 100;
  return {
    title: request.isRenewal
      ? "تجديد الاشتراك السنوي"
      : "ترقية إلى الباقة المدفوعة",
    subtitle: "ارفع سند الإيداع مع بيانات التحويل لتفعيل الباقة فور مراجعتها.",
    cardTitle: "الباقة المدفوعة (سنوية)",
    cardBadge: request.isRenewal ? "تجديد الاشتراك" : "محددة للترقية",
    amountSar,
    periodSuffix: "/ سنوياً",
    accentBox: "border-emerald-500 bg-emerald-50/40",
    accentIconBg: "bg-emerald-50 text-emerald-600",
    accentCheckBg: "bg-emerald-600",
    accentPrice: "text-emerald-700",
    bullets: [
      "حتى 50 منتجاً أساسياً بدلاً من 10 منتجات",
      "إمكانية شراء حزم إضافية (+10 منتجات لمرة واحدة)",
      "أهلية طلب توثيق وتمييز المتجر بشارة «متجر موثّق ✓»",
    ],
    successMessage:
      "سيقوم فريق الإدارة بمراجعة بيانات التحويل وتفعيل اشتراكك السنوي في أقرب وقت.",
    submitLabel: "إرسال سند الإيداع للمراجعة",
  };
}

function UnifiedDepositModalBody({
  request,
  onClose,
  userId,
  storeId,
  defaultSenderName = "",
  defaultSenderPhone = "",
  onSuccess,
}: Omit<UnifiedDepositModalProps, "request"> & {
  request: DepositPaymentRequest;
}) {
  const toast = useToast();
  const [senderName, setSenderName] = useState(defaultSenderName);
  const [senderPhone, setSenderPhone] = useState(defaultSenderPhone);
  const [file, setFile] = useState<File | null>(null);
  const [preparingFile, setPreparingFile] = useState(false);
  const [fileNote, setFileNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const meta = getRequestPresentation(request);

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
          `تم ضغط الصورة تلقائياً إلى ${formatFileSize(readyFile.size)} لتسريع الرفع.`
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
      toast.warning("يرجى إدخال اسم المُودِع أو صاحب الحوالة.");
      return;
    }

    if (cleanPhone.length < 6) {
      toast.warning("يرجى إدخال رقم الهاتف أو المحفظة المُحوَّل منها.");
      return;
    }

    if (!file) {
      toast.warning("يرجى رفع صورة أو ملف PDF لسند الإيداع أولاً.");
      return;
    }

    if (file.size > MAX_UPLOAD_BYTES) {
      toast.warning("حجم سند الإيداع يجب ألا يتجاوز 1 ميجابايت.");
      return;
    }

    setSubmitting(true);
    const supabase = createClient();
    let uploadedPath: string | null = null;

    try {
      let planId: string | undefined;
      let resolvedAmount = meta.amountSar;

      if (request.kind === "plan_upgrade") {
        const { data: proPlan, error: planErr } = await supabase
          .from("plans")
          .select("id, price_sar")
          .eq("code", "pro_annual")
          .single();

        if (planErr || !proPlan) {
          throw new Error(
            "تعذر العثور على الباقة المدفوعة. يرجى المحاولة لاحقاً."
          );
        }
        planId = proPlan.id;
        resolvedAmount = Number(proPlan.price_sar ?? resolvedAmount);
      }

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

      const insertPayload: Record<string, unknown> = {
        store_id: storeId,
        request_type: request.kind,
        requested_extra_slots:
          request.kind === "extra_slots" ? request.slotsAdded : 0,
        amount: resolvedAmount,
        currency: "SAR",
        sender_name: cleanName,
        sender_phone: cleanPhone,
        receipt_path: uploadedPath,
      };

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
          "id, request_type, requested_extra_slots, featured_period, requested_featured_days, amount, currency, sender_name, sender_phone, status, note, created_at"
        )
        .single();

      if (insertErr) {
        await supabase.storage.from(BANK_RECEIPTS_BUCKET).remove([uploadedPath]);
        throw insertErr;
      }

      setSubmitted(true);
      if (created && onSuccess) {
        onSuccess(created as SubmittedDeposit);
      }
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, "حدث خطأ أثناء إرسال سند الإيداع."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
      onClick={() => !submitting && onClose()}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-3xl bg-white p-6 text-right shadow-2xl"
        dir="rtl"
      >
        <button
          type="button"
          onClick={onClose}
          disabled={submitting}
          className="absolute left-5 top-5 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
          aria-label="إغلاق"
        >
          <X size={20} />
        </button>

        <div className="flex items-center gap-2.5 pl-8">
          <span
            className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${meta.accentIconBg}`}
          >
            {renderRequestIcon(request.kind)}
          </span>
          <div>
            <h2 className="text-xl font-black text-slate-900">{meta.title}</h2>
            <p className="text-xs text-slate-500">{meta.subtitle}</p>
          </div>
        </div>

        {/* ملخص الخدمة المختارة */}
        <div className={`mt-5 rounded-2xl border-2 p-4 ${meta.accentBox}`}>
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2">
              <span
                className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-white ${meta.accentCheckBg}`}
              >
                <Check size={14} />
              </span>
              <div>
                <h3 className="font-black text-slate-900">{meta.cardTitle}</h3>
                <p className={`text-[11px] font-bold ${meta.accentPrice}`}>
                  {meta.cardBadge}
                </p>
              </div>
            </div>
            <div className="shrink-0 text-left">
              <p className={`text-xl font-black ${meta.accentPrice}`}>
                {meta.amountSar} ر.س{" "}
                <span className="text-xs font-bold text-slate-500">
                  {meta.periodSuffix}
                </span>
              </p>
              <p className="text-[11px] font-bold text-slate-500">
                أو ما يعادله بالعملة المحلية
              </p>
            </div>
          </div>

          <ul className="mt-3 space-y-1.5 border-t border-slate-200/70 pt-3 text-xs font-bold text-slate-700">
            {meta.bullets.map((bullet) => (
              <li key={bullet} className="flex items-center gap-2">
                <Check size={14} className={`shrink-0 ${meta.accentPrice}`} />
                <span>{bullet}</span>
              </li>
            ))}
          </ul>
        </div>

        {submitted ? (
          <div className="mt-6 rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-center">
            <CheckCircle2 size={36} className="mx-auto text-emerald-600" />
            <h3 className="mt-3 text-base font-black text-emerald-900">
              تم استلام سند الإيداع بنجاح
            </h3>
            <p className="mt-1 text-xs leading-6 text-emerald-800">
              {meta.successMessage}
            </p>
            <Button onClick={onClose} className="mt-4 w-full">
              حسناً
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            {/* بيانات حسابات الدفع الديناميكية */}
            <PaymentAccountsBox amountSar={meta.amountSar} />

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">
                  اسم المُودِع / صاحب الحوالة
                </label>
                <input
                  type="text"
                  required
                  value={senderName}
                  onChange={(e) => setSenderName(e.target.value)}
                  placeholder="الاسم الثلاثي كما في السند"
                  className="h-11 w-full rounded-xl border border-slate-200 px-3 text-sm outline-emerald-500"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">
                  رقم الهاتف / المحفظة
                </label>
                <input
                  type="tel"
                  required
                  dir="ltr"
                  value={senderPhone}
                  onChange={(e) => setSenderPhone(e.target.value)}
                  placeholder="777000000"
                  className="h-11 w-full rounded-xl border border-slate-200 px-3 text-left text-sm outline-emerald-500"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">
                سند / إيصال الإيداع (صورة أو PDF — بحد أقصى 1 ميجابايت)
              </label>
              <label
                className={`flex cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-slate-200 p-4 text-center text-sm font-bold text-slate-500 hover:border-emerald-400 hover:bg-emerald-50/30 transition ${
                  preparingFile ? "pointer-events-none opacity-70" : ""
                }`}
              >
                <div className="flex max-w-full items-center gap-2">
                  {preparingFile ? (
                    <Loader2 size={18} className="animate-spin text-emerald-600" />
                  ) : (
                    <Upload size={18} className="shrink-0" />
                  )}
                  <span className="truncate">
                    {preparingFile
                      ? "جارٍ تجهيز وضغط الملف..."
                      : file
                      ? `${file.name} (${formatFileSize(file.size)})`
                      : "اختر صورة أو ملف PDF لسند الإيداع"}
                  </span>
                </div>
                <span className="text-[11px] font-normal text-slate-400">
                  الحد الأقصى 1 ميجابايت (يتم ضغط الصور الكبيرة تلقائياً)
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

            <div className="flex items-center gap-3 pt-2">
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
                className="flex-[1.6]"
                size="lg"
              >
                {submitting ? "جارٍ الإرسال..." : meta.submitLabel}
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

export function UnifiedDepositModal({
  request,
  ...rest
}: UnifiedDepositModalProps) {
  if (!request) return null;
  const modalKey =
    request.kind === "store_featured"
      ? `featured-${request.period}-${request.amountSar}`
      : request.kind === "extra_slots"
      ? `slots-${request.bundles}-${request.amountSar}`
      : `upgrade-${request.isRenewal ? "renew" : "new"}`;
  return <UnifiedDepositModalBody key={modalKey} request={request} {...rest} />;
}
