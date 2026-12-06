"use client";

import React, { useState } from "react";
import { X, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";

export interface CheckoutCustomerData {
  name: string;
  phone: string;
  address: string;
}

interface CustomerCheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (customerData: CheckoutCustomerData) => Promise<void> | void;
  loading: boolean;
  error?: string;
  dialCode?: string;
  totalFormatted?: string;
}

function CheckoutModalBody({
  onClose,
  onSubmit,
  loading,
  error,
  dialCode,
  totalFormatted,
}: Omit<CustomerCheckoutModalProps, "isOpen">) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [localError, setLocalError] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError("");

    const trimmedName = name.trim();
    const trimmedPhone = phone.trim().replace(/\s+/g, "");

    if (trimmedName.length < 2) {
      setLocalError("يرجى إدخال الاسم الكامل بشكل صحيح.");
      return;
    }

    if (!/^\+?\d{7,15}$/.test(trimmedPhone)) {
      setLocalError("يرجى إدخال رقم هاتف صحيح (أرقام فقط مع رمز الدولة اختيارياً).");
      return;
    }

    await onSubmit({
      name: trimmedName,
      phone: trimmedPhone,
      address: address.trim(),
    });
  };

  const displayError = localError || error;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4"
      onClick={() => !loading && onClose()}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-white rounded-3xl shadow-2xl p-6 relative text-right"
        dir="rtl"
      >
        <button
          type="button"
          onClick={onClose}
          disabled={loading}
          className="absolute top-5 left-5 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          aria-label="إغلاق"
        >
          <X size={20} />
        </button>

        <h3 className="text-2xl font-black text-slate-900">إتمام الطلب</h3>
        <p className="mt-1 text-sm text-slate-500">
          أدخل بياناتك لتسجيل الطلب وتوجيهك مباشرة إلى واتساب المتجر.
        </p>

        {totalFormatted && (
          <div className="mt-4 flex items-center justify-between rounded-2xl bg-emerald-50 px-4 py-3 text-sm font-bold text-emerald-800">
            <span>إجمالي الطلب</span>
            <span className="text-base font-black">{totalFormatted}</span>
          </div>
        )}

        {displayError && (
          <div className="mt-4 rounded-xl border border-rose-100 bg-rose-50 p-3 text-sm font-bold text-rose-600">
            {displayError}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label className="block text-sm font-bold text-slate-700 mb-1.5">
              الاسم الكامل
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="مثال: عبدالله محمد"
              className="w-full border border-slate-200 bg-slate-50 rounded-xl p-3 text-sm outline-none focus:bg-white focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <div>
            <label className="block text-sm font-bold text-slate-700 mb-1.5">
              رقم الهاتف / الواتساب
            </label>
            <input
              type="tel"
              required
              dir="ltr"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder={`+${dialCode}777000000`}
              className="w-full border border-slate-200 bg-slate-50 rounded-xl p-3 text-sm text-left outline-none focus:bg-white focus:ring-2 focus:ring-emerald-500"
            />
            <p className="mt-1 text-xs text-slate-400">
              تأكد من صحة الرقم ليتمكن التاجر من التواصل معك بسهولة.
            </p>
          </div>

          <div>
            <label className="block text-sm font-bold text-slate-700 mb-1.5">
              العنوان التفصيلي (اختياري)
            </label>
            <textarea
              rows={2}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="المدينة، الحي، الشارع..."
              className="w-full border border-slate-200 bg-slate-50 rounded-xl p-3 text-sm outline-none focus:bg-white focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <div className="flex items-center gap-3 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={loading}
              className="flex-1"
            >
              إلغاء
            </Button>
            <Button type="submit" disabled={loading} className="flex-[1.6]" size="lg">
              <MessageCircle size={18} />
              {loading ? "جارٍ تأكيد الطلب..." : "تأكيد وإرسال عبر واتساب"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

export const CustomerCheckoutModal: React.FC<CustomerCheckoutModalProps> = ({
  isOpen,
  dialCode = "967",
  ...rest
}) => {
  if (!isOpen) return null;
  return <CheckoutModalBody dialCode={dialCode} {...rest} />;
};
