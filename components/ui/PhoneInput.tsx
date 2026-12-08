"use client";

import React from "react";
import {
  cleanLocalPhone,
  FALLBACK_COUNTRIES,
  findCountryByDialCode,
  toAsciiDigits,
  type CountryPhoneOption,
} from "@/lib/phone";

interface PhoneInputProps {
  dialCode: string;
  localNumber: string;
  onDialCodeChange: (dialCode: string) => void;
  onLocalNumberChange: (localNumber: string) => void;
  countries?: CountryPhoneOption[];
  required?: boolean;
  disabled?: boolean;
  compact?: boolean;
  inputClassName?: string;
  selectClassName?: string;
}

export function PhoneInput({
  dialCode,
  localNumber,
  onDialCodeChange,
  onLocalNumberChange,
  countries = FALLBACK_COUNTRIES,
  required = false,
  disabled = false,
  compact = false,
  inputClassName = "",
  selectClassName = "",
}: PhoneInputProps) {
  const options = countries.length > 0 ? countries : FALLBACK_COUNTRIES;
  const activeCountry = findCountryByDialCode(dialCode, options);
  const maxLength = activeCountry.phone_max_length ?? 10;
  const placeholder = activeCountry.phone_example || "777123456";

  const handleInputChange = (raw: string) => {
    // السماح بالأرقام فقط (مع تحويل الأرقام العربية إلى إنجليزية)
    let digits = toAsciiDigits(raw).replace(/\D/g, "");

    // إذا لصق المستخدم الرقم مع 00 أو مفتاح الدولة، ننظفه تلقائياً
    if (digits.startsWith("00") || digits.length > maxLength) {
      digits = cleanLocalPhone(digits, dialCode);
    }

    // إزالة الصفر البادئ وتقييد الطول بالحد الأقصى للدولة
    digits = digits.replace(/^0+/, "").slice(0, maxLength);
    onLocalNumberChange(digits);
  };

  const handleDialChange = (newDialCode: string) => {
    onDialCodeChange(newDialCode);
    const nextCountry = findCountryByDialCode(newDialCode, options);
    const nextMax = nextCountry.phone_max_length ?? 10;
    if (localNumber.length > nextMax) {
      onLocalNumberChange(localNumber.slice(0, nextMax));
    }
  };

  return (
    <div>
      <div
        className="grid grid-cols-[minmax(110px,0.82fr)_1.18fr] gap-2 sm:grid-cols-[minmax(130px,0.85fr)_1.15fr]"
        dir="rtl"
      >
        <select
          value={dialCode}
          disabled={disabled}
          onChange={(e) => handleDialChange(e.target.value)}
          aria-label="مفتاح الدولة"
          className={`${
            compact ? "h-10 sm:h-11" : "h-11"
          } w-full rounded-xl border border-slate-200 bg-white px-2 text-xs font-bold text-slate-800 outline-emerald-500 disabled:bg-slate-50 sm:px-2.5 ${selectClassName}`}
        >
          {options.map((c) => (
            <option key={c.code} value={c.dial_code}>
              {c.name_ar} (+{c.dial_code})
            </option>
          ))}
        </select>

        <input
          type="tel"
          inputMode="numeric"
          required={required}
          disabled={disabled}
          dir="ltr"
          maxLength={maxLength}
          value={localNumber}
          onChange={(e) => handleInputChange(e.target.value)}
          placeholder={placeholder}
          className={`${
            compact ? "h-10 sm:h-11" : "h-11"
          } w-full rounded-xl border border-slate-200 bg-white px-3 text-left text-sm outline-emerald-500 disabled:bg-slate-50 ${inputClassName}`}
        />
      </div>
      {!compact && (
        <p className="mt-1 text-[11px] text-slate-400">
          {activeCountry.name_ar}: {maxLength} أرقام بدون مفتاح الدولة (مثال:{" "}
          <span dir="ltr" className="font-bold text-slate-500">
            {placeholder}
          </span>
          )
        </p>
      )}
    </div>
  );
}
