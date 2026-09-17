'use client';

import React, { useState } from 'react';

interface CustomerCheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (customerData: { name: string; phone: string; address?: string }) => void;
  loading: boolean;
}

export const CustomerCheckoutModal: React.FC<CustomerCheckoutModalProps> = ({
  isOpen,
  onClose,
  onSubmit,
  loading,
}) => {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !phone.trim()) return;
    onSubmit({ name: name.trim(), phone: phone.trim(), address: address.trim() });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-xl p-6 dir-rtl text-right">
        <h3 className="text-xl font-bold text-gray-800 mb-1">تفاصيل أخيره لإكمال الطلب</h3>
        <p className="text-sm text-gray-500 mb-5">
          أدخل اسمك ورقم هاتفك ليتم تسجيل طلبك وتوجيهك مباشرة للواتساب.
        </p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">الاسم الكامل</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="مثال: عبدالله محمد"
              className="w-full border border-gray-300 rounded-lg p-3 outline-none focus:ring-2 focus:ring-green-500"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">رقم الهاتف / الواتساب</label>
            <input
              type="tel"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="مثال: 777123456"
              className="w-full border border-gray-300 rounded-lg p-3 outline-none focus:ring-2 focus:ring-green-500 dir-ltr text-right"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">العنوان (اختياري)</label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="مثال: المكلا - فوه المتضررين"
              className="w-full border border-gray-300 rounded-lg p-3 outline-none focus:ring-2 focus:ring-green-500 dir-ltr text-right"
            />
          </div>

          <div className="flex justify-end gap-3 mt-6">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="px-4 py-2.5 text-gray-600 bg-gray-100 rounded-lg hover:bg-gray-200 transition"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-5 py-2.5 text-white bg-green-600 rounded-lg hover:bg-green-700 transition flex items-center gap-2"
            >
              {loading ? 'جاري الحفظ...' : 'إرسال الطلب عبر الواتساب 💬'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};