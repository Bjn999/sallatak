"use client";

import React, { useState } from "react";
import { Check, CheckCircle2, Landmark, Sparkles, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";
import { getErrorMessage } from "@/lib/utils";

export interface SubmittedDeposit {
  id: string;
  request_type: string;
  requested_extra_slots: number;
  amount: number;
  currency: string;
  sender_name: string | null;
  sender_phone: string | null;
  status: string;
  note: string | null;
  created_at: string;
}

interface UpgradePlanModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId: string;
  storeId: string;
  isRenewal?: boolean;
  defaultSenderName?: string;
  defaultSenderPhone?: string;
  onSuccess?: (deposit: SubmittedDeposit) => void;
}

function UpgradePlanModalBody({
  onClose,
  userId,
  storeId,
  isRenewal = false,
  defaultSenderName = "",
  defaultSenderPhone = "",
  onSuccess,
}: Omit<UpgradePlanModalProps, "isOpen">) {
  const [senderName, setSenderName] = useState(defaultSenderName);
  const [senderPhone, setSenderPhone] = useState(defaultSenderPhone);
  const [file, setFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    const cleanName = senderName.trim();
    const cleanPhone = senderPhone.trim();

    if (cleanName.length < 2) {
      setError("يرجى إدخال اسم المُودِع أو صاحب الحوالة.");
      return;
    }

    if (cleanPhone.length < 6) {
      setError("يرجى إدخال رقم الهاتف أو المحفظة المُحوَّل منها.");
      return;
    }

    if (!file) {
      setError("يرجى رفع صورة أو ملف PDF لسند الإيداع أولاً.");
      return;
    }

    setSubmitting(true);
    const supabase = createClient();
    let uploadedPath: string | null = null;

    try {
      const { data: proPlan, error: planErr } = await supabase
        .from("plans")
        .select("id, price_sar")
        .eq("code", "pro_annual")
        .single();

      if (planErr || !proPlan) {
        throw new Error("تعذر العثور على الباقة المدفوعة. يرجى المحاولة لاحقاً.");
      }

      const rawExt = file.name.split(".").pop()?.toLowerCase() || "jpg";
      const safeExt = /^[a-z0-9]{2,5}$/.test(rawExt) ? rawExt : "jpg";
      uploadedPath = `${userId}/${Date.now()}-upgrade.${safeExt}`;

      const { error: uploadErr } = await supabase.storage
        .from("bank-receipts")
        .upload(uploadedPath, file);
      if (uploadErr) throw uploadErr;

      const { data: created, error: insertErr } = await supabase
        .from("deposit_requests")
        .insert({
          store_id: storeId,
          plan_id: proPlan.id,
          request_type: "plan_upgrade",
          requested_extra_slots: 0,
          amount: Number(proPlan.price_sar ?? 100),
          currency: "SAR",
          sender_name: cleanName,
          sender_phone: cleanPhone,
          receipt_path: uploadedPath,
        })
        .select(
          "id, request_type, requested_extra_slots, amount, currency, sender_name, sender_phone, status, note, created_at"
        )
        .single();

      if (insertErr) {
        await supabase.storage.from("bank-receipts").remove([uploadedPath]);
        throw insertErr;
      }

      setSubmitted(true);
      if (created && onSuccess) {
        onSuccess(created as SubmittedDeposit);
      }
    } catch (err: unknown) {
      setError(getErrorMessage(err, "حدث خطأ أثناء إرسال طلب الترقية."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4"
      onClick={() => !submitting && onClose()}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl text-right max-h-[92vh] overflow-y-auto relative"
        dir="rtl"
      >
        <button
          type="button"
          onClick={onClose}
          disabled={submitting}
          className="absolute top-5 left-5 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
          aria-label="إغلاق"
        >
          <X size={20} />
        </button>

        <div className="flex items-center gap-2">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-50 text-emerald-600">
            <Sparkles size={20} />
          </span>
          <div>
            <h2 className="text-xl font-black text-slate-900">
              {isRenewal ? "تجديد الاشتراك السنوي" : "ترقية إلى الباقة المدفوعة"}
            </h2>
            <p className="text-xs text-slate-500">
              ارفع سند الإيداع مع بيانات التحويل لتفعيل الباقة فور مراجعتها.
            </p>
          </div>
        </div>

        {/* بطاقة الباقة المدفوعة المؤشّر عليها */}
        <div className="mt-5 rounded-2xl border-2 border-emerald-500 bg-emerald-50/40 p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="grid h-6 w-6 place-items-center rounded-full bg-emerald-600 text-white">
                <Check size={14} />
              </span>
              <div>
                <h3 className="font-black text-slate-900">الباقة المدفوعة (سنوية)</h3>
                <p className="text-[11px] font-bold text-emerald-700">محددة للترقية</p>
              </div>
            </div>
            <div className="text-left">
              <p className="text-xl font-black text-emerald-700">
                100 ر.س <span className="text-xs font-bold text-slate-500">/ سنوياً</span>
              </p>
              <p className="text-[11px] font-bold text-slate-500">
                أو ما يعادله بالعملة المحلية
              </p>
            </div>
          </div>

          <ul className="mt-3 space-y-1.5 border-t border-emerald-200/70 pt-3 text-xs font-bold text-slate-700">
            <li className="flex items-center gap-2">
              <Check size={14} className="shrink-0 text-emerald-600" />
              <span>حتى 50 منتجاً أساسياً بدلاً من 10 منتجات</span>
            </li>
            <li className="flex items-center gap-2">
              <Check size={14} className="shrink-0 text-emerald-600" />
              <span>إمكانية زيادة 10 منتجات إضافية بـ 5 ر.س تُشترى لمرة واحدة (أو ما يعادله بالعملة المحلية)</span>
            </li>
            <li className="flex items-center gap-2">
              <Check size={14} className="shrink-0 text-emerald-600" />
              <span>إدارة كاملة للمخزون والطلبات والعملاء طوال السنة</span>
            </li>
          </ul>
        </div>

        {submitted ? (
          <div className="mt-6 rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-center">
            <CheckCircle2 size={36} className="mx-auto text-emerald-600" />
            <h3 className="mt-3 text-base font-black text-emerald-900">
              تم استلام سند الإيداع بنجاح
            </h3>
            <p className="mt-1 text-xs leading-6 text-emerald-800">
              سيقوم فريق الإدارة بمراجعة بيانات التحويل وتفعيل اشتراكك السنوي في أقرب وقت.
            </p>
            <Button onClick={onClose} className="mt-4 w-full">
              حسناً
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            {/* بيانات الحساب البنكي للتحويل */}
            <div className="flex items-start gap-3 rounded-2xl bg-slate-50 p-3.5 text-xs">
              <span className="rounded-xl bg-white p-2 text-emerald-600 shadow-xs">
                <Landmark size={18} />
              </span>
              <div>
                <p className="font-black text-slate-800">بيانات الإيداع / التحويل</p>
                <p className="mt-0.5 text-slate-600">
                  البنك: <b>بنك اليمن الدولي</b> · رقم الحساب: <b dir="ltr">123456789</b>
                </p>
                <p className="mt-0.5 text-slate-500">
                  المبلغ: <b>100 ر.س</b> (أو ما يعادله بالعملة المحلية)
                </p>
              </div>
            </div>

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
                سند / إيصال الإيداع (صورة أو PDF)
              </label>
              <label className="flex cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-200 p-4 text-sm font-bold text-slate-500 hover:border-emerald-400 hover:bg-emerald-50/30 transition">
                <Upload size={18} />
                <span className="truncate">
                  {file ? file.name : "اختر صورة أو ملف PDF لسند الإيداع"}
                </span>
                <input
                  type="file"
                  accept="image/*,.pdf"
                  className="hidden"
                  onChange={(e) => setFile(e.target.files?.[0] || null)}
                />
              </label>
            </div>

            {error && (
              <p className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-bold text-rose-600">
                {error}
              </p>
            )}

            <div className="flex items-center gap-3 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={onClose}
                disabled={submitting}
                className="flex-1"
              >
                إلغاء
              </Button>
              <Button
                type="submit"
                disabled={submitting}
                className="flex-[1.6]"
                size="lg"
              >
                {submitting ? "جارٍ الإرسال..." : "إرسال سند الإيداع للمراجعة"}
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

export function UpgradePlanModal({ isOpen, ...rest }: UpgradePlanModalProps) {
  if (!isOpen) return null;
  return <UpgradePlanModalBody {...rest} />;
}
