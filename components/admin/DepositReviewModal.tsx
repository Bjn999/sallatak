"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  MessageCircle,
  Store,
  X,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import ConfirmationModal from "@/components/ui/confirmation";
import { useToast } from "@/components/ui/toast";
import { createClient } from "@/lib/supabase/client";
import { triggerPushNotification } from "@/lib/push-client";
import { normalizeWhatsAppDigits } from "@/lib/store-utils";
import { getErrorMessage } from "@/lib/utils";

export type AdminDepositItem = {
  id: string;
  store_id: string;
  store_name: string;
  store_slug: string;
  store_whatsapp: string;
  request_type: "plan_upgrade" | "extra_slots" | "store_featured";
  plan_name: string;
  requested_extra_slots: number;
  featured_period: "monthly" | "yearly" | null;
  requested_featured_days: number;
  amount: number;
  original_amount?: number | null;
  discount_amount?: number;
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
};

interface DepositReviewModalProps {
  deposit: AdminDepositItem | null;
  onClose: () => void;
  onActionSuccess: (successMessage: string) => void;
}

function formatDateTimeAr(value: string) {
  return new Date(value).toLocaleString("ar-YE", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getStatusBadge(status: AdminDepositItem["status"]) {
  if (status === "approved") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-black text-emerald-700">
        <CheckCircle2 size={13} /> معتمد
      </span>
    );
  }
  if (status === "rejected") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-1 text-xs font-black text-rose-700">
        <XCircle size={13} /> مرفوض
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-black text-amber-700">
      قيد المراجعة
    </span>
  );
}

function DepositReviewModalBody({
  deposit,
  onClose,
  onActionSuccess,
}: {
  deposit: AdminDepositItem;
  onClose: () => void;
  onActionSuccess: (successMessage: string) => void;
}) {
  const toast = useToast();
  const [note, setNote] = useState(deposit.note || "");
  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  const [loadingUrl, setLoadingUrl] = useState(Boolean(deposit.receipt_path));
  const [urlError, setUrlError] = useState("");
  const [submitting, setSubmitting] = useState<"approve" | "reject" | null>(null);
  const [confirmMode, setConfirmMode] = useState<"approve" | "reject" | null>(
    null
  );

  const hasReceipt = Boolean(deposit.receipt_path);
  const isWhatsAppRequest =
    deposit.payment_method === "whatsapp_request" || !hasReceipt;
  const isPdf = (deposit.receipt_path || "").toLowerCase().endsWith(".pdf");

  useEffect(() => {
    if (!deposit.receipt_path) return;
    let active = true;
    const db = createClient();

    db.storage
      .from("bank-receipts")
      .createSignedUrl(deposit.receipt_path, 300)
      .then(({ data, error: signErr }) => {
        if (!active) return;
        if (signErr || !data?.signedUrl) {
          setUrlError("تعذر تحميل معاينة السند. تأكد من وجود الملف في التخزين.");
        } else {
          setSignedUrl(data.signedUrl);
        }
      })
      .finally(() => {
        if (active) setLoadingUrl(false);
      });

    return () => {
      active = false;
    };
  }, [deposit.receipt_path]);

  async function handleApprove() {
    setSubmitting("approve");
    try {
      const db = createClient();
      const { error: rpcError } = await db.rpc("approve_deposit_request", {
        p_deposit_id: deposit.id,
        p_note: note.trim() || null,
      });

      if (rpcError) throw rpcError;

      triggerPushNotification({
        event: "deposit_reviewed",
        depositId: deposit.id,
      });

      onActionSuccess(
        deposit.request_type === "plan_upgrade"
          ? `تم اعتماد الطلب وتفعيل ${deposit.plan_name || "الباقة السنوية"} لمتجر "${deposit.store_name}" بنجاح.`
          : deposit.request_type === "store_featured"
          ? `تم اعتماد الطلب وتوثيق متجر "${deposit.store_name}" (${
              deposit.featured_period === "yearly" ? "سنوي" : "شهري"
            } · ${deposit.requested_featured_days || 30} يوماً) بنجاح.`
          : `تم اعتماد الطلب وإضافة +${deposit.requested_extra_slots} منتج لمتجر "${deposit.store_name}" بنجاح.`
      );
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, "تعذر اعتماد الطلب."));
    } finally {
      setSubmitting(null);
    }
  }

  async function handleReject() {
    const cleanNote = note.trim();
    if (cleanNote.length < 3) {
      toast.warning(
        cleanNote.length === 0
          ? "يرجى كتابة سبب الرفض في خانة الملاحظات ليظهر لصاحب المتجر."
          : "سبب الرفض قصير جداً؛ يرجى كتابة 3 أحرف على الأقل ليظهر بوضوح لصاحب المتجر."
      );
      return;
    }

    setSubmitting("reject");
    try {
      const db = createClient();
      const { error: rpcError } = await db.rpc("reject_deposit_request", {
        p_deposit_id: deposit.id,
        p_note: cleanNote,
      });

      if (rpcError) throw rpcError;

      triggerPushNotification({
        event: "deposit_reviewed",
        depositId: deposit.id,
      });

      onActionSuccess(`تم رفض طلب الإيداع لمتجر "${deposit.store_name}".`);
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, "تعذر رفض الطلب."));
    } finally {
      setSubmitting(null);
    }
  }

  const cleanPhone = normalizeWhatsAppDigits(
    deposit.sender_phone || deposit.store_whatsapp
  );

  const requestTypeLabel =
    deposit.request_type === "plan_upgrade"
      ? `الاشتراك في ${deposit.plan_name || "الباقة السنوية"}`
      : deposit.request_type === "store_featured"
      ? `توثيق وتمييز المتجر (${
          deposit.featured_period === "yearly" ? "سنوي" : "شهري"
        } · ${deposit.requested_featured_days || 30} يوماً)`
      : `إضافة +${deposit.requested_extra_slots} منتج إضافي`;

  const adminWhatsAppUrl = cleanPhone
    ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(
        [
          `مرحباً أ. ${deposit.sender_name || deposit.store_name}، معك إدارة منصة سلتك 👋`,
          `بخصوص طلبك لمتجر "${deposit.store_name}" (${requestTypeLabel}) بمبلغ ${deposit.amount} ر.س.`,
          "يرجى التواصل هنا لتزويدك ببيانات الإيداع وإرسال صورة الحوالة لنقوم بالتفعيل فوراً.",
        ].join("\n")
      )}`
    : "";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-3 backdrop-blur-xs md:p-6"
      dir="rtl"
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl">
        {/* رأس النافذة */}
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 md:px-6">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-lg font-black text-slate-900">
              {isWhatsAppRequest
                ? "مراجعة طلب ترقية / دفع (واتساب)"
                : "مراجعة سند الإيداع"}
            </h2>
            {getStatusBadge(deposit.status)}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting !== null}
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
            aria-label="إغلاق"
          >
            <X size={20} />
          </button>
        </div>

        {/* محتوى بعمودين */}
        <div className="grid flex-1 gap-6 overflow-y-auto p-5 md:grid-cols-2 md:p-6">
          {/* العمود الأيمن: معاينة السند أو بطاقة التواصل عبر واتساب */}
          <div className="flex flex-col">
            {isWhatsAppRequest && !hasReceipt ? (
              <div className="flex min-h-[280px] flex-1 flex-col items-center justify-center rounded-2xl border border-emerald-200 bg-emerald-50/50 p-6 text-center md:min-h-[380px]">
                <span className="grid h-14 w-14 place-items-center rounded-2xl bg-emerald-600 text-white shadow-sm">
                  <MessageCircle size={28} />
                </span>
                <h3 className="mt-4 text-base font-black text-emerald-950">
                  طلب دفع وتفعيل عبر واتساب
                </h3>
                <p className="mt-2 max-w-xs text-xs leading-6 text-emerald-900/80">
                  أرسل التاجر هذا الطلب بدون رفع سند مسبق، بانتظار التنسيق عبر
                  واتساب لإتمام التحويل ثم اعتماد وتفعيل الطلب من هنا.
                </p>

                {adminWhatsAppUrl ? (
                  <a
                    href={adminWhatsAppUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-5 inline-flex items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-5 py-3 text-xs font-black text-white shadow-sm hover:bg-emerald-700 transition"
                  >
                    <MessageCircle size={16} />
                    مراسلة التاجر عبر واتساب الآن
                  </a>
                ) : (
                  <p className="mt-4 rounded-xl bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800">
                    لا يوجد رقم واتساب مسجّل لهذا الطلب.
                  </p>
                )}

                <p className="mt-4 text-[11px] text-slate-500">
                  بعد استلام الحوالة وتأكيدها في واتساب، يمكنك تسجيل رقم المرجع في
                  خانة الملاحظات والضغط على <b>«اعتماد وتفعيل فوري»</b>.
                </p>
              </div>
            ) : (
              <>
                <div className="mb-2.5 flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-black text-slate-700">
                    {isPdf ? <FileText size={15} /> : <ImageIcon size={15} />}
                    صورة / ملف السند المرفق
                  </span>
                  {signedUrl && (
                    <a
                      href={signedUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 hover:underline"
                    >
                      فتح بحجم كامل <ExternalLink size={13} />
                    </a>
                  )}
                </div>

                <div className="flex min-h-[280px] flex-1 items-center justify-center overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 p-2 md:min-h-[380px]">
                  {loadingUrl ? (
                    <div className="flex flex-col items-center gap-2 text-slate-400">
                      <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-emerald-600" />
                      <span className="text-xs font-bold">جارٍ تحميل السند...</span>
                    </div>
                  ) : urlError || !signedUrl ? (
                    <div className="p-6 text-center text-xs font-bold text-rose-600">
                      {urlError || "لا يوجد ملف مرفق."}
                    </div>
                  ) : isPdf ? (
                    <iframe
                      src={signedUrl}
                      title="معاينة سند الإيداع"
                      className="h-[380px] w-full rounded-xl bg-white"
                    />
                  ) : (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={signedUrl}
                      alt="سند الإيداع البنكي"
                      className="max-h-[420px] w-full rounded-xl object-contain"
                    />
                  )}
                </div>
              </>
            )}
          </div>

          {/* العمود الأيسر: تفاصيل الطلب والإجراءات */}
          <div className="flex flex-col justify-between gap-4">
            <div className="space-y-4">
              <div className="rounded-2xl border border-slate-100 bg-slate-50 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-bold text-slate-400">المتجر</p>
                    <p className="mt-0.5 text-base font-black text-slate-900">
                      {deposit.store_name}
                    </p>
                  </div>
                  {deposit.store_slug && (
                    <Link
                      href={`/store/${deposit.store_slug}`}
                      target="_blank"
                      className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-xs font-bold text-emerald-700 ring-1 ring-slate-200 hover:bg-emerald-50"
                    >
                      <Store size={13} /> فتح المتجر
                    </Link>
                  )}
                </div>

                <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-200/70 pt-3 text-xs">
                  <div>
                    <p className="text-slate-400">نوع الطلب</p>
                    <p className="mt-0.5 font-black text-slate-800">
                      {deposit.request_type === "plan_upgrade"
                        ? deposit.plan_name || "ترقية / تجديد باقة سنوية"
                        : deposit.request_type === "store_featured"
                        ? `توثيق وتمييز المتجر (${
                            deposit.featured_period === "yearly"
                              ? "سنوي"
                              : "شهري"
                          } · ${deposit.requested_featured_days || 30} يوماً)`
                        : `حزمة +${deposit.requested_extra_slots} منتج إضافي`}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-400">المبلغ المطلوب</p>
                    <p className="mt-0.5 font-black text-emerald-700">
                      {deposit.amount} ر.س
                    </p>
                    {deposit.gift_code && (deposit.discount_amount ?? 0) > 0 ? (
                      <p className="text-[10px] font-bold text-amber-700">
                        بدلاً من {deposit.original_amount ?? deposit.amount + (deposit.discount_amount ?? 0)} ر.س · كود{" "}
                        <span dir="ltr" className="font-mono">
                          {deposit.gift_code}
                        </span>{" "}
                        (-{deposit.discount_amount} ر.س)
                      </p>
                    ) : (
                      <p className="text-[10px] text-slate-400">
                        الدفع بالريال السعودي
                      </p>
                    )}
                  </div>
                  <div>
                    <p className="text-slate-400">اسم المودع / المرسل</p>
                    <p className="mt-0.5 font-bold text-slate-800">
                      {deposit.sender_name || "غير محدد"}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-400">رقم هاتف المُودِع</p>
                    <div className="mt-0.5 flex items-center gap-1.5">
                      <span className="font-bold text-slate-800" dir="ltr">
                        {deposit.sender_phone || deposit.store_whatsapp || "—"}
                      </span>
                      {cleanPhone && (
                        <a
                          href={`https://wa.me/${cleanPhone}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-emerald-600 hover:text-emerald-700"
                          title="مراسلة عبر واتساب"
                        >
                          <MessageCircle size={15} />
                        </a>
                      )}
                    </div>
                  </div>
                  {deposit.transfer_reference && (
                    <div className="col-span-2 rounded-xl border border-slate-200/80 bg-white px-3 py-2">
                      <p className="text-[11px] text-slate-400">
                        رقم الحوالة / العملية
                      </p>
                      <p
                        className="mt-0.5 font-mono text-sm font-black text-slate-900"
                        dir="ltr"
                      >
                        {deposit.transfer_reference}
                      </p>
                    </div>
                  )}
                  <div>
                    <p className="text-slate-400">تاريخ الإرسال</p>
                    <p className="mt-0.5 font-bold text-slate-700">
                      {formatDateTimeAr(deposit.created_at)}
                    </p>
                  </div>
                  {deposit.reviewed_at && (
                    <div>
                      <p className="text-slate-400">تاريخ المراجعة</p>
                      <p className="mt-0.5 font-bold text-slate-700">
                        {formatDateTimeAr(deposit.reviewed_at)}
                      </p>
                    </div>
                  )}
                </div>
              </div>

              <label className="block text-xs font-bold text-slate-700">
                ملاحظات الإدارة (إلزامية عند الرفض وتظهر لصاحب المتجر)
                <textarea
                  rows={3}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  disabled={deposit.status !== "pending" || submitting !== null}
                  placeholder={
                    deposit.status === "pending"
                      ? "مثال: تم التحقق من الحوالة وتفعيل الاشتراك — أو سبب الرفض مثل عدم وضوح السند..."
                      : "لا توجد ملاحظات مسجلة."
                  }
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm outline-none focus:bg-white focus:ring-2 focus:ring-emerald-500 disabled:opacity-70"
                />
              </label>
            </div>

            <div className="border-t border-slate-100 pt-4">
              {deposit.status === "pending" ? (
                <div className="flex flex-wrap items-center gap-2.5">
                  <Button
                    type="button"
                    onClick={() => setConfirmMode("approve")}
                    disabled={submitting !== null}
                    className="flex-1"
                  >
                    <CheckCircle2 size={16} />
                    {submitting === "approve"
                      ? "جارٍ الاعتماد..."
                      : "اعتماد وتفعيل فوري"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      const cleanNote = note.trim();
                      if (cleanNote.length < 3) {
                        toast.warning(
                          cleanNote.length === 0
                            ? "يرجى كتابة سبب الرفض في خانة الملاحظات ليظهر لصاحب المتجر."
                            : "سبب الرفض قصير جداً؛ يرجى كتابة 3 أحرف على الأقل ليظهر بوضوح لصاحب المتجر."
                        );
                        return;
                      }
                      setConfirmMode("reject");
                    }}
                    disabled={submitting !== null}
                    className="border-rose-200 text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                  >
                    <XCircle size={16} />
                    {submitting === "reject" ? "جارٍ الرفض..." : "رفض الطلب"}
                  </Button>
                </div>
              ) : (
                <div className="flex justify-end">
                  <Button type="button" variant="outline" onClick={onClose}>
                    إغلاق
                  </Button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
      <ConfirmationModal
        isOpen={confirmMode !== null}
        onClose={() => setConfirmMode(null)}
        onConfirm={() => {
          const mode = confirmMode;
          setConfirmMode(null);
          if (mode === "approve") void handleApprove();
          if (mode === "reject") void handleReject();
        }}
        isLoading={submitting !== null}
        variant={confirmMode === "reject" ? "danger" : "success"}
        title={
          confirmMode === "reject"
            ? "تأكيد رفض الطلب"
            : "تأكيد اعتماد وتفعيل الطلب"
        }
        description={
          confirmMode === "reject"
            ? `هل أنت متأكد من رفض طلب متجر «${deposit.store_name}»؟ سيظهر سبب الرفض لصاحب المتجر.`
            : `سيتم اعتماد طلب متجر «${deposit.store_name}» بقيمة ${deposit.amount} ر.س وتفعيل الخدمة فوراً. هل تريد المتابعة؟`
        }
        confirmText={confirmMode === "reject" ? "تأكيد الرفض" : "اعتماد وتفعيل"}
      />
    </div>
  );
}

export function DepositReviewModal({
  deposit,
  onClose,
  onActionSuccess,
}: DepositReviewModalProps) {
  if (!deposit) return null;

  return (
    <DepositReviewModalBody
      key={deposit.id}
      deposit={deposit}
      onClose={onClose}
      onActionSuccess={onActionSuccess}
    />
  );
}
