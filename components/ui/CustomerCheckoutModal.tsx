"use client";

import React, { useState } from "react";
import { CheckCircle2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import ConfirmationModal from "@/components/ui/confirmation";
import { PhoneInput } from "@/components/ui/PhoneInput";
import { getStoreTheme } from "@/lib/store-theme";
import {
  cleanLocalPhone,
  FALLBACK_COUNTRIES,
  normalizePhoneNumber,
  validateLocalPhone,
  type CountryPhoneOption,
} from "@/lib/phone";

export interface CheckoutCustomerData {
  name: string;
  phone: string; // normalized international digits e.g. 967777000000
  dialCode: string;
  localPhone: string;
  address: string;
}

interface SavedCustomerCache {
  name?: string;
  dialCode?: string;
  localPhone?: string;
  address?: string;
}

export function readSavedCustomer(storeSlug?: string): SavedCustomerCache | null {
  if (typeof window === "undefined") return null;
  try {
    const keys = [
      storeSlug ? `sallatak_customer_${storeSlug}` : "",
      "sallatak_customer_last",
      storeSlug ? `marketly_customer_${storeSlug}` : "",
      "marketly_customer_last",
      storeSlug ? `dukany_customer_${storeSlug}` : "",
      "dukany_customer_last",
    ].filter(Boolean);

    for (const key of keys) {
      const raw = window.localStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw) as SavedCustomerCache;
        if (parsed && (parsed.name || parsed.localPhone)) {
          return parsed;
        }
      }
    }
  } catch {
    // تجاهل أخطاء التخزين المحلي
  }
  return null;
}

export function saveCustomerToCache(
  data: { name: string; dialCode: string; localPhone: string; address: string },
  storeSlug?: string
) {
  if (typeof window === "undefined") return;
  try {
    const payload = JSON.stringify(data);
    if (storeSlug) {
      window.localStorage.setItem(`sallatak_customer_${storeSlug}`, payload);
    }
    window.localStorage.setItem("sallatak_customer_last", payload);
  } catch {
    // تجاهل
  }
}

interface CustomerCheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (customerData: CheckoutCustomerData) => Promise<void> | void;
  loading: boolean;
  error?: string;
  dialCode?: string;
  countries?: CountryPhoneOption[];
  storeSlug?: string;
  totalFormatted?: string;
  themeColor?: string | null;
}

function CheckoutModalBody({
  onClose,
  onSubmit,
  loading,
  error,
  dialCode = "967",
  countries = FALLBACK_COUNTRIES,
  storeSlug,
  totalFormatted,
  themeColor,
}: Omit<CustomerCheckoutModalProps, "isOpen">) {
  const theme = getStoreTheme(themeColor);
  const [saved] = useState<SavedCustomerCache | null>(() =>
    readSavedCustomer(storeSlug)
  );
  const [name, setName] = useState(() => saved?.name || "");
  const [selectedDialCode, setSelectedDialCode] = useState(
    () => saved?.dialCode || dialCode
  );
  const [localPhone, setLocalPhone] = useState(() => saved?.localPhone || "");
  const [address, setAddress] = useState(() => saved?.address || "");
  const [localError, setLocalError] = useState("");
  const [pendingCustomer, setPendingCustomer] =
    useState<CheckoutCustomerData | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError("");

    const trimmedName = name.trim();

    if (trimmedName.length < 2) {
      setLocalError("يرجى إدخال الاسم الكامل بشكل صحيح.");
      return;
    }

    const phoneCheck = validateLocalPhone(
      localPhone,
      selectedDialCode,
      countries
    );
    if (!phoneCheck.valid) {
      setLocalError(
        phoneCheck.error || "يرجى إدخال رقم هاتف صحيح بدون مفتاح الدولة."
      );
      return;
    }

    const cleanedLocal = cleanLocalPhone(localPhone, selectedDialCode);
    const fullPhone = normalizePhoneNumber(cleanedLocal, selectedDialCode);

    setPendingCustomer({
      name: trimmedName,
      phone: fullPhone,
      dialCode: selectedDialCode,
      localPhone: cleanedLocal,
      address: address.trim(),
    });
  };

  const handleConfirmOrder = async () => {
    if (!pendingCustomer) return;
    const payload = pendingCustomer;
    setPendingCustomer(null);
    await onSubmit(payload);
  };

  const displayError = localError || error;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4"
      onClick={() => !loading && onClose()}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-white rounded-3xl shadow-2xl p-6 relative text-right max-h-[92vh] overflow-y-auto"
        dir="rtl"
      >
        <button
          type="button"
          onClick={onClose}
          disabled={loading}
          className="absolute top-5 left-5 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
          aria-label="إغلاق"
        >
          <X size={20} />
        </button>

        <h3 className="text-2xl font-black text-slate-900">إتمام الطلب</h3>
        <p className="mt-1 text-sm text-slate-500">
          أدخل بياناتك لتسجيل طلبك وإصدار فاتورة الطلب الرقمية فوراً.
        </p>

        {saved && (
          <p className="mt-3 rounded-xl bg-slate-50 px-3 py-2 text-xs font-bold text-slate-600">
            تم تعبئة بياناتك تلقائياً من طلبك السابق، ويمكنك تعديلها قبل الإرسال.
          </p>
        )}

        {totalFormatted && (
          <div className={`mt-4 flex items-center justify-between rounded-2xl border px-4 py-3 text-sm font-bold ${theme.cartQtyBg} ${theme.cartQtyText}`}>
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
            <PhoneInput
              dialCode={selectedDialCode}
              localNumber={localPhone}
              onDialCodeChange={setSelectedDialCode}
              onLocalNumberChange={setLocalPhone}
              countries={countries}
              required
              inputClassName="bg-slate-50 focus:bg-white"
            />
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
            <button
              type="submit"
              disabled={loading}
              className={`flex h-12 flex-[1.6] items-center justify-center gap-2 rounded-xl px-4 text-sm font-black shadow-sm transition cursor-pointer disabled:opacity-60 ${theme.primaryBtn}`}
            >
              <CheckCircle2 size={18} />
              {loading ? "جارٍ تسجيل الطلب..." : "تأكيد وإرسال الطلب"}
            </button>
          </div>
        </form>
      </div>
      <ConfirmationModal
        isOpen={pendingCustomer !== null}
        onClose={() => setPendingCustomer(null)}
        onConfirm={() => void handleConfirmOrder()}
        isLoading={loading}
        variant="success"
        title="تأكيد إرسال الطلب"
        description={
          pendingCustomer
            ? `هل أنت متأكد من إرسال طلبك الآن؟\nالاسم: ${pendingCustomer.name}\nرقم الهاتف: +${pendingCustomer.phone}${totalFormatted ? `\nالإجمالي: ${totalFormatted}` : ""}`
            : ""
        }
        confirmText="نعم، أرسل الطلب"
        cancelText="مراجعة البيانات"
      />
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
