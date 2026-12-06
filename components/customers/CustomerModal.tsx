"use client";

import React, { useState } from "react";

export interface CustomerFormData {
  id: string;
  name: string;
  phone: string;
  address: string;
}

interface CustomerFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (data: CustomerFormData) => Promise<void> | void;
  initialData?: CustomerFormData | null;
  isLoading?: boolean;
  dialCode?: string;
  error?: string;
}

function CustomerFormBody({
  onClose,
  onSubmit,
  initialData = null,
  isLoading = false,
  dialCode = "967",
  error,
}: Omit<CustomerFormModalProps, "isOpen">) {
  const [formData, setFormData] = useState<CustomerFormData>(() =>
    initialData
      ? {
          id: initialData.id || "",
          name: initialData.name || "",
          phone: initialData.phone || "",
          address: initialData.address || "",
        }
      : { id: "", name: "", phone: "", address: "" }
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSubmit({
      ...formData,
      name: formData.name.trim(),
      phone: formData.phone.trim().replace(/\s+/g, ""),
      address: formData.address.trim(),
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-2xl shadow-xl max-w-md w-full p-6 text-right max-h-[90vh] overflow-y-auto"
        dir="rtl"
      >
        <div className="flex justify-between items-center mb-4 border-b pb-3">
          <h3 className="text-xl font-black text-slate-900">
            {initialData ? "تعديل بيانات العميل" : "إضافة عميل جديد"}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 font-bold text-xl cursor-pointer"
          >
            ✕
          </button>
        </div>

        {error && (
          <div className="mb-4 rounded-xl bg-rose-50 p-3 text-sm font-bold text-rose-600">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-bold text-slate-700 mb-1">
              اسم العميل
            </label>
            <input
              type="text"
              required
              value={formData.name}
              onChange={(e) =>
                setFormData({ ...formData, name: e.target.value })
              }
              className="w-full border border-slate-200 rounded-xl p-2.5 text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
              placeholder="مثال: أحمد سالم"
            />
          </div>

          <div>
            <label className="block text-sm font-bold text-slate-700 mb-1">
              رقم الهاتف (واتساب)
            </label>
            <input
              type="tel"
              required
              dir="ltr"
              value={formData.phone}
              onChange={(e) =>
                setFormData({ ...formData, phone: e.target.value })
              }
              className="w-full border border-slate-200 rounded-xl p-2.5 text-sm text-left focus:ring-2 focus:ring-emerald-500 focus:outline-none"
              placeholder={`+${dialCode}777000000`}
            />
          </div>

          <div>
            <label className="block text-sm font-bold text-slate-700 mb-1">
              العنوان (اختياري)
            </label>
            <textarea
              rows={2}
              value={formData.address}
              onChange={(e) =>
                setFormData({ ...formData, address: e.target.value })
              }
              className="w-full border border-slate-200 rounded-xl p-2.5 text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
              placeholder="المدينة، الحي، الشارع..."
            />
          </div>

          <div className="flex justify-end gap-3 pt-4 border-t mt-6">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={isLoading}
              className="px-5 py-2 text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl disabled:opacity-50 cursor-pointer"
            >
              {isLoading
                ? "جارٍ الحفظ..."
                : initialData
                ? "حفظ التعديلات"
                : "إضافة العميل"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function CustomerFormModal({
  isOpen,
  initialData = null,
  ...rest
}: CustomerFormModalProps) {
  if (!isOpen) return null;
  return (
    <CustomerFormBody
      key={initialData?.id || "new-customer"}
      initialData={initialData}
      {...rest}
    />
  );
}
