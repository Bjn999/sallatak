"use client";

import React, { useEffect, useState } from "react";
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
import { triggerPushNotification } from "@/lib/push-client";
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
  transfer_reference?: string | null;
  status: string;
  note: string | null;
  created_at: string;
}

export type DepositPaymentRequest =
  | {
      kind: "plan_upgrade";
      isRenewal?: boolean;
      amountSar?: number;
      freeMaxProducts?: number;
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

interface LivePlanSnapshot {
  freeMax: number;
  proMax: number;
  proPriceSar: number;
  extraSlotSize: number;
  extraSlotPriceSar: number;
}

function getRequestPresentation(
  request: DepositPaymentRequest,
  livePlans: LivePlanSnapshot
) {
  if (request.kind === "store_featured") {
    const periodLabel = request.period === "yearly" ? "سنوي" : "شهري";
    return {
      title: "توثيق وتمييز المتجر",
      subtitle: "حوّل المبلغ ثم ارفع سند الإيداع لتفعيل التوثيق فور المراجعة.",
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
      successMessage:
        "سيقوم فريق الإدارة بمراجعة سند التحويل وتفعيل توثيق وتمييز متجرك في أقرب وقت.",
      submitLabel: `إرسال سند التوثيق (${request.amountSar} ر.س)`,
    };
  }

  if (request.kind === "extra_slots") {
    return {
      title: "زيادة حصة المنتجات",
      subtitle: "حوّل المبلغ ثم ارفع سند الإيداع لإضافة الحصة الإضافية لمتجرك.",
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
      successMessage: `سيقوم فريق الإدارة بمراجعة السند وإضافة +${request.slotsAdded} منتج إلى حصة متجرك في أقرب وقت.`,
      submitLabel: `إرسال سند إضافة +${request.slotsAdded} منتج (${request.amountSar} ر.س)`,
    };
  }

  const amountSar = request.amountSar ?? livePlans.proPriceSar;
  const freeMax = request.freeMaxProducts ?? livePlans.freeMax;
  const proMax = request.proMaxProducts ?? livePlans.proMax;
  const slotSize = request.extraSlotSize ?? livePlans.extraSlotSize;
  const slotPrice = request.extraSlotPriceSar ?? livePlans.extraSlotPriceSar;

  return {
    title: request.isRenewal
      ? "تجديد الباقة الاحترافية"
      : "ترقية إلى الباقة الاحترافية",
    subtitle: "حوّل مبلغ الاشتراك ثم ارفع سند الإيداع لتفعيل الباقة فور المراجعة.",
    cardTitle: "الباقة الاحترافية (سنوية)",
    cardBadge: request.isRenewal ? "تجديد سنوي" : "ترقية سنوية",
    amountSar,
    periodSuffix: "/ سنوياً",
    accentBox: "border-emerald-200 bg-emerald-50/60",
    accentIconBg: "bg-emerald-50 text-emerald-600",
    accentCheckBg: "bg-emerald-600",
    accentPrice: "text-emerald-700",
    bullets: [
      `حتى ${proMax} منتجاً أساسياً بدلاً من ${freeMax} منتجاً`,
      `حزم إضافية (+${slotSize} منتجات بـ ${slotPrice} ر.س لمرة واحدة)`,
      "أهلية توثيق وتمييز المتجر بشارة «متجر موثّق ✓»",
    ],
    successMessage:
      "سيقوم فريق الإدارة بمراجعة بيانات التحويل وتفعيل الباقة الاحترافية السنوية في أقرب وقت.",
    submitLabel: `إرسال سند الإيداع (${amountSar} ر.س)`,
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
  const [transferReference, setTransferReference] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preparingFile, setPreparingFile] = useState(false);
  const [fileNote, setFileNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [livePlans, setLivePlans] = useState<LivePlanSnapshot>({
    freeMax: request.kind === "plan_upgrade" ? request.freeMaxProducts ?? 10 : 10,
    proMax: request.kind === "plan_upgrade" ? request.proMaxProducts ?? 50 : 50,
    proPriceSar:
      request.kind === "plan_upgrade" ? request.amountSar ?? 100 : 100,
    extraSlotSize:
      request.kind === "plan_upgrade" ? request.extraSlotSize ?? 10 : 10,
    extraSlotPriceSar:
      request.kind === "plan_upgrade" ? request.extraSlotPriceSar ?? 5 : 5,
  });

  // جلب القيم الحية للباقات إذا فُتح المودال من خارج صفحة الإعدادات (مثل AppShell)
  useEffect(() => {
    if (request.kind !== "plan_upgrade") return;
    let active = true;
    const db = createClient();
    db.from("plans")
      .select("code, max_products, price_sar, extra_slot_size, extra_slot_price_sar")
      .in("code", ["free", "pro_annual"])
      .then(({ data }) => {
        if (!active || !Array.isArray(data)) return;
        type Row = {
          code: string;
          max_products?: number | null;
          price_sar?: number | null;
          extra_slot_size?: number | null;
          extra_slot_price_sar?: number | null;
        };
        const rows = data as Row[];
        const freeRow = rows.find((r) => r.code === "free");
        const proRow = rows.find((r) => r.code === "pro_annual");
        setLivePlans((prev) => ({
          freeMax:
            freeRow && Number(freeRow.max_products) > 0
              ? Number(freeRow.max_products)
              : prev.freeMax,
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

  const meta = getRequestPresentation(request, livePlans);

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
      toast.warning("يرجى إدخال اسم المُودِع أو صاحب الحوالة.");
      return;
    }

    if (cleanPhone.length < 6) {
      toast.warning("يرجى إدخال رقم هاتف المُودِع للتواصل.");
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
            "تعذر العثور على الباقة الاحترافية. يرجى المحاولة لاحقاً."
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
        transfer_reference: transferReference.trim() || null,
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
          "id, request_type, requested_extra_slots, featured_period, requested_featured_days, amount, currency, sender_name, sender_phone, transfer_reference, status, note, created_at"
        )
        .single();

      if (insertErr) {
        await supabase.storage.from(BANK_RECEIPTS_BUCKET).remove([uploadedPath]);
        throw insertErr;
      }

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
      toast.error(getErrorMessage(err, "حدث خطأ أثناء إرسال سند الإيداع."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-3 backdrop-blur-sm sm:p-5"
      onClick={() => !submitting && onClose()}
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
            disabled={submitting}
            className="shrink-0 rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
            aria-label="إغلاق"
          >
            <X size={20} />
          </button>
        </div>

        {/* جسم المودال — تخطيط أفقي من عمودين على الشاشات المتوسطة والكبيرة */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden p-4 sm:p-6">
          {submitted ? (
            <div className="mx-auto max-w-md rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-center">
              <CheckCircle2 size={40} className="mx-auto text-emerald-600" />
              <h3 className="mt-3 text-lg font-black text-emerald-900">
                تم استلام سند الإيداع بنجاح
              </h3>
              <p className="mt-1.5 text-xs leading-6 text-emerald-800">
                {meta.successMessage}
              </p>
              <Button onClick={onClose} className="mt-5 w-full">
                حسناً
              </Button>
            </div>
          ) : (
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
                        <p className={`text-[11px] font-bold ${meta.accentPrice}`}>
                          {meta.cardBadge}
                        </p>
                      </div>
                    </div>

                    <div className="shrink-0 text-left">
                      <p className={`text-lg font-black ${meta.accentPrice}`}>
                        {meta.amountSar} ر.س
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

                <PaymentAccountsBox amountSar={meta.amountSar} />
              </div>

              {/* العمود الأيسر: بيانات التحويل ورفع السند */}
              <form
                onSubmit={handleSubmit}
                className="flex min-w-0 flex-col justify-between space-y-4 rounded-2xl border border-slate-100 bg-slate-50/50 p-4 md:col-span-6"
              >
                <div className="min-w-0 space-y-3.5">
                  <p className="text-xs font-black text-slate-800">
                    تأكيد بيانات التحويل وسند الإيداع
                  </p>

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
                      className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-emerald-500"
                    />
                  </div>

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
                        onChange={(e) => setTransferReference(e.target.value)}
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
                        preparingFile ? "pointer-events-none opacity-70" : ""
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
                    {submitting ? "جارٍ الإرسال..." : meta.submitLabel}
                  </Button>
                </div>
              </form>
            </div>
          )}
        </div>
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
      : `upgrade-${request.isRenewal ? "renew" : "new"}-${request.amountSar ?? "live"}`;
  return <UnifiedDepositModalBody key={modalKey} request={request} {...rest} />;
}
