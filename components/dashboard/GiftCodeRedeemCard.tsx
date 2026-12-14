"use client";

import React, { useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  BadgeCheck,
  CheckCircle2,
  Gift,
  Loader2,
  PackagePlus,
  Percent,
  Sparkles,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import ConfirmationModal from "@/components/ui/confirmation";
import { useToast } from "@/components/ui/toast";
import { createClient } from "@/lib/supabase/client";
import {
  DEPOSIT_REQUEST_TYPE_LABELS,
  formatGiftDateAr,
  formatGiftRewardSummary,
  normalizeGiftCodeInput,
  type DepositRequestKind,
  type GiftCodePreviewResult,
  type GiftCodeRedeemResult,
} from "@/lib/gift-codes";
import { getErrorMessage } from "@/lib/utils";

interface GiftCodeRedeemCardProps {
  storeId: string;
  canUseExtraSlots: boolean;
  canRequestFeatured: boolean;
  onRedeemed: (result: GiftCodeRedeemResult) => Promise<void> | void;
  onOpenDepositWithCode: (kind: DepositRequestKind, code: string) => void;
}

export function GiftCodeRedeemCard({
  storeId,
  canUseExtraSlots,
  canRequestFeatured,
  onRedeemed,
  onOpenDepositWithCode,
}: GiftCodeRedeemCardProps) {
  const toast = useToast();
  const [codeInput, setCodeInput] = useState("");
  const [checking, setChecking] = useState(false);
  const [redeeming, setRedeeming] = useState(false);
  const [confirmRedeemOpen, setConfirmRedeemOpen] = useState(false);
  const [preview, setPreview] = useState<GiftCodePreviewResult | null>(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [successResult, setSuccessResult] =
    useState<GiftCodeRedeemResult | null>(null);

  const handleCheck = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const clean = normalizeGiftCodeInput(codeInput);
    if (clean.length < 3) {
      setErrorMsg("يرجى إدخال كود صحيح للتحقق منه.");
      setPreview(null);
      return;
    }

    setChecking(true);
    setErrorMsg("");
    setSuccessResult(null);
    try {
      const db = createClient();
      const { data, error } = await db.rpc("preview_platform_gift_code", {
        p_store_id: storeId,
        p_code: clean,
        p_request_type: null,
        p_base_amount: null,
      });

      if (error) throw error;
      setPreview(data as GiftCodePreviewResult);
      setCodeInput((data as GiftCodePreviewResult)?.code || clean);
    } catch (err: unknown) {
      setPreview(null);
      setErrorMsg(getErrorMessage(err, "تعذر التحقق من الكود."));
    } finally {
      setChecking(false);
    }
  };

  const handleRedeem = async () => {
    if (!preview || preview.reward_type === "deposit_discount") return;
    setRedeeming(true);
    setErrorMsg("");
    try {
      const db = createClient();
      const { data, error } = await db.rpc("redeem_platform_gift_code", {
        p_store_id: storeId,
        p_code: preview.code,
      });

      if (error) throw error;
      const result = data as GiftCodeRedeemResult;
      setSuccessResult(result);
      setPreview(null);
      setCodeInput("");
      toast.success(result.message || "تم تفعيل بطاقة الهدية بنجاح!");
      await onRedeemed(result);
    } catch (err: unknown) {
      const msg = getErrorMessage(err, "تعذر تفعيل الكود.");
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setRedeeming(false);
    }
  };

  const clearState = () => {
    setCodeInput("");
    setPreview(null);
    setErrorMsg("");
    setSuccessResult(null);
  };

  return (
    <Card className="p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-emerald-50 text-emerald-600">
            <Gift size={21} />
          </span>
          <div>
            <h3 className="text-base font-black text-slate-900">
              هل لديك كود هدية أو كود خصم؟
            </h3>
            <p className="mt-0.5 text-xs leading-5 text-slate-500">
              أدخل أي كود حصلت عليه من سلتك لتفعيل الباقة أو التوثيق أو حصص
              المنتجات فوراً (مع تمديد تراكمي)، أو لتطبيق خصم على سند الإيداع.
            </p>
          </div>
        </div>
      </div>

      <form
        onSubmit={handleCheck}
        className="mt-4 flex flex-col gap-2.5 sm:flex-row"
      >
        <div className="relative flex-1">
          <input
            type="text"
            dir="ltr"
            value={codeInput}
            onChange={(e) => {
              setCodeInput(normalizeGiftCodeInput(e.target.value));
              if (errorMsg) setErrorMsg("");
            }}
            placeholder="مثال: GIFT-7K9M-2P4X أو SAVE-2026"
            maxLength={36}
            disabled={checking || redeeming}
            className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-left font-mono text-sm font-black tracking-wide text-slate-900 uppercase outline-emerald-500 focus:bg-white"
          />
          {(codeInput || preview) && !checking && !redeeming && (
            <button
              type="button"
              onClick={clearState}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 cursor-pointer"
              aria-label="مسح الكود"
            >
              <X size={15} />
            </button>
          )}
        </div>
        <Button
          type="submit"
          disabled={checking || redeeming || codeInput.trim().length < 3}
          className="h-11 sm:w-36"
        >
          {checking ? (
            <>
              <Loader2 size={16} className="animate-spin" />
              جارٍ التحقق...
            </>
          ) : (
            "تحقق من الكود"
          )}
        </Button>
      </form>

      {errorMsg && (
        <div className="mt-3 flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-bold text-rose-700">
          <AlertCircle size={15} className="mt-0.5 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successResult && (
        <div className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
          <div className="flex items-start gap-2.5">
            <CheckCircle2
              size={20}
              className="mt-0.5 shrink-0 text-emerald-600"
            />
            <div className="min-w-0 flex-1 text-xs">
              <p className="text-sm font-black text-emerald-900">
                {successResult.message}
              </p>
              {successResult.new_ends_at && (
                <p className="mt-1 font-bold text-emerald-800">
                  تاريخ انتهاء الباقة الجديد:{" "}
                  {formatGiftDateAr(successResult.new_ends_at)}
                </p>
              )}
              {successResult.new_featured_until && (
                <p className="mt-1 font-bold text-emerald-800">
                  تاريخ انتهاء التوثيق الجديد:{" "}
                  {formatGiftDateAr(successResult.new_featured_until)}
                </p>
              )}
              {successResult.new_limit && (
                <p className="mt-1 font-bold text-emerald-800">
                  الحد الفعلي الجديد للمنتجات: {successResult.new_limit} منتجاً
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* بطاقة المعاينة الذكية (بدون أي صدام بين التفعيل الفوري وكود الخصم) */}
      {preview && (
        <div className="mt-4">
          {preview.reward_type === "deposit_discount" ? (
            <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
              <div className="flex items-start gap-2.5">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-amber-500 text-white">
                  <Percent size={16} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-black text-amber-950">
                      كود خصم فعّال: {formatGiftRewardSummary(preview)}
                    </p>
                    <span
                      dir="ltr"
                      className="rounded-md bg-white px-2 py-0.5 font-mono text-[11px] font-black text-amber-800 ring-1 ring-amber-200"
                    >
                      {preview.code}
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-5 text-amber-900/80">
                    هذا الكود يخصم تلقائياً عند رفع سند الإيداع. اختر الخدمة
                    التي تريد تطبيق الخصم عليها الآن ليُفتح نموذج الإيداع والكود
                    مطبّق مسبقاً:
                  </p>

                  <div className="mt-3 flex flex-wrap gap-2">
                    {(preview.applicable_request_types || []).map((kind) => {
                      const disabledByEligibility =
                        (kind === "extra_slots" && !canUseExtraSlots) ||
                        (kind === "store_featured" && !canRequestFeatured);

                      return (
                        <button
                          key={kind}
                          type="button"
                          disabled={disabledByEligibility}
                          onClick={() =>
                            onOpenDepositWithCode(kind, preview.code)
                          }
                          title={
                            disabledByEligibility
                              ? "هذه الخدمة غير متاحة لمتجرك حالياً"
                              : undefined
                          }
                          className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-black text-white hover:bg-slate-800 transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          <span>
                            استخدم الخصم لـ {DEPOSIT_REQUEST_TYPE_LABELS[kind]}
                          </span>
                          <ArrowLeft size={14} />
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4">
              <div className="flex items-start gap-2.5">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-emerald-600 text-white">
                  {preview.reward_type === "plan_activation" ? (
                    <Sparkles size={16} />
                  ) : preview.reward_type === "extra_slots" ? (
                    <PackagePlus size={16} />
                  ) : (
                    <BadgeCheck size={16} />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-black text-emerald-950">
                      بطاقة تفعيل فورية: {formatGiftRewardSummary(preview)}
                    </p>
                    <span
                      dir="ltr"
                      className="rounded-md bg-white px-2 py-0.5 font-mono text-[11px] font-black text-emerald-800 ring-1 ring-emerald-200"
                    >
                      {preview.code}
                    </span>
                  </div>

                  {preview.reward_type === "plan_activation" &&
                    preview.projected_ends_at && (
                      <p className="mt-1.5 text-xs font-bold text-emerald-900">
                        {preview.is_extension
                          ? `تمديد تراكمي فوق اشتراكك الحالي — تاريخ الانتهاء الجديد: ${formatGiftDateAr(
                              preview.projected_ends_at
                            )}`
                          : `تفعيل فوري — يستمر حتى تاريخ: ${formatGiftDateAr(
                              preview.projected_ends_at
                            )}`}
                      </p>
                    )}

                  {preview.reward_type === "extra_slots" && (
                    <p className="mt-1.5 text-xs font-bold text-emerald-900">
                      {preview.eligible
                        ? `سيرتفع حد متجرك من ${preview.current_limit} إلى ${preview.projected_limit} منتجاً فوراً.`
                        : preview.ineligible_reason}
                    </p>
                  )}

                  {preview.reward_type === "store_featured" && (
                    <p className="mt-1.5 text-xs font-bold text-emerald-900">
                      {preview.eligible
                        ? preview.is_extension
                          ? `تمديد تراكمي لتوثيق متجرك — ينتهي التوثيق الجديد في: ${formatGiftDateAr(
                              preview.projected_featured_until
                            )}`
                          : `تفعيل فوري لشارة «متجر موثّق ✓» حتى تاريخ: ${formatGiftDateAr(
                              preview.projected_featured_until
                            )}`
                        : preview.ineligible_reason}
                    </p>
                  )}

                  {!preview.eligible && preview.ineligible_reason && (
                    <div className="mt-2.5 flex items-start gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-bold text-amber-800">
                      <AlertCircle size={14} className="mt-0.5 shrink-0" />
                      <span>{preview.ineligible_reason}</span>
                    </div>
                  )}

                  <div className="mt-3.5 flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      disabled={!preview.eligible || redeeming}
                      onClick={() => setConfirmRedeemOpen(true)}
                    >
                      {redeeming ? (
                        <>
                          <Loader2 size={14} className="animate-spin" />
                          جارٍ التفعيل...
                        </>
                      ) : (
                        <>
                          <CheckCircle2 size={14} />
                          تفعيل الهدية الآن مجاناً
                        </>
                      )}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={redeeming}
                      onClick={clearState}
                    >
                      إلغاء
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
      <ConfirmationModal
        isOpen={confirmRedeemOpen}
        onClose={() => setConfirmRedeemOpen(false)}
        onConfirm={() => {
          setConfirmRedeemOpen(false);
          void handleRedeem();
        }}
        isLoading={redeeming}
        variant="success"
        title="تأكيد تفعيل كود الهدية"
        description={
          preview
            ? `هل تريد تفعيل الكود «${preview.code}» على متجرك الآن؟`
            : ""
        }
        confirmText="تفعيل الآن"
        cancelText="تراجع"
      />
    </Card>
  );
}
