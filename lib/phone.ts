export interface CountryPhoneOption {
  code: string;
  name_ar: string;
  dial_code: string;
  timezone?: string;
  default_currency?: string;
  phone_min_length?: number | null;
  phone_max_length?: number | null;
  phone_pattern?: string | null;
  phone_example?: string | null;
}

export const COUNTRIES_SELECT_FIELDS =
  "code, name_ar, dial_code, timezone, default_currency, phone_min_length, phone_max_length, phone_pattern, phone_example";

export const FALLBACK_COUNTRIES: CountryPhoneOption[] = [
  {
    code: "YE",
    name_ar: "اليمن",
    dial_code: "967",
    timezone: "Asia/Aden",
    default_currency: "YER",
    phone_min_length: 9,
    phone_max_length: 9,
    phone_pattern: "^7[01378][0-9]{7}$",
    phone_example: "777123456",
  },
  {
    code: "SA",
    name_ar: "السعودية",
    dial_code: "966",
    timezone: "Asia/Riyadh",
    default_currency: "SAR",
    phone_min_length: 9,
    phone_max_length: 9,
    phone_pattern: "^5[0-9]{8}$",
    phone_example: "501234567",
  },
  {
    code: "AE",
    name_ar: "الإمارات",
    dial_code: "971",
    timezone: "Asia/Dubai",
    default_currency: "USD",
    phone_min_length: 9,
    phone_max_length: 9,
    phone_pattern: "^5[0-9]{8}$",
    phone_example: "501234567",
  },
  {
    code: "KW",
    name_ar: "الكويت",
    dial_code: "965",
    timezone: "Asia/Kuwait",
    default_currency: "USD",
    phone_min_length: 8,
    phone_max_length: 8,
    phone_pattern: "^[4569][0-9]{7}$",
    phone_example: "50123456",
  },
  {
    code: "QA",
    name_ar: "قطر",
    dial_code: "974",
    timezone: "Asia/Qatar",
    default_currency: "USD",
    phone_min_length: 8,
    phone_max_length: 8,
    phone_pattern: "^[3567][0-9]{7}$",
    phone_example: "50123456",
  },
  {
    code: "OM",
    name_ar: "عُمان",
    dial_code: "968",
    timezone: "Asia/Muscat",
    default_currency: "USD",
    phone_min_length: 8,
    phone_max_length: 8,
    phone_pattern: "^[79][0-9]{7}$",
    phone_example: "91234567",
  },
  {
    code: "BH",
    name_ar: "البحرين",
    dial_code: "973",
    timezone: "Asia/Bahrain",
    default_currency: "USD",
    phone_min_length: 8,
    phone_max_length: 8,
    phone_pattern: "^[36][0-9]{7}$",
    phone_example: "36123456",
  },
  {
    code: "EG",
    name_ar: "مصر",
    dial_code: "20",
    timezone: "Africa/Cairo",
    default_currency: "USD",
    phone_min_length: 10,
    phone_max_length: 10,
    phone_pattern: "^1[0125][0-9]{8}$",
    phone_example: "1001234567",
  },
  {
    code: "JO",
    name_ar: "الأردن",
    dial_code: "962",
    timezone: "Asia/Amman",
    default_currency: "USD",
    phone_min_length: 9,
    phone_max_length: 9,
    phone_pattern: "^7[789][0-9]{7}$",
    phone_example: "791234567",
  },
  {
    code: "IQ",
    name_ar: "العراق",
    dial_code: "964",
    timezone: "Asia/Baghdad",
    default_currency: "USD",
    phone_min_length: 10,
    phone_max_length: 10,
    phone_pattern: "^7[0-9]{9}$",
    phone_example: "7701234567",
  },
];

export function findCountryByDialCode(
  dialCode: string,
  countries: CountryPhoneOption[] = FALLBACK_COUNTRIES
): CountryPhoneOption {
  const fromList = countries.find((c) => c.dial_code === dialCode);
  const fallback = FALLBACK_COUNTRIES.find((c) => c.dial_code === dialCode);

  if (fromList) {
    return {
      ...fallback,
      ...fromList,
      phone_min_length:
        fromList.phone_min_length ?? fallback?.phone_min_length ?? 8,
      phone_max_length:
        fromList.phone_max_length ?? fallback?.phone_max_length ?? 10,
      phone_pattern: fromList.phone_pattern || fallback?.phone_pattern || null,
      phone_example:
        fromList.phone_example || fallback?.phone_example || "777123456",
    };
  }

  return (
    fallback || {
      code: "YE",
      name_ar: "اليمن",
      dial_code: dialCode || "967",
      phone_min_length: 8,
      phone_max_length: 10,
      phone_pattern: null,
      phone_example: "777123456",
    }
  );
}

/**
 * تحويل الأرقام العربية/الفارسية إلى أرقام إنجليزية
 */
export function toAsciiDigits(value: string): string {
  return value
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

/**
 * تنظيف الجزء المحلي من الرقم (إزالة الرموز والأصفار البادئة ومفتاح الدولة المكرر إن وُجد)
 */
export function cleanLocalPhone(rawInput: string, dialCode: string): string {
  let digits = toAsciiDigits(rawInput).replace(/\D/g, "");
  const cleanDial = toAsciiDigits(dialCode).replace(/\D/g, "");

  if (digits.startsWith("00")) {
    digits = digits.slice(2);
  }

  if (
    cleanDial &&
    digits.startsWith(cleanDial) &&
    digits.length >= cleanDial.length + 7
  ) {
    digits = digits.slice(cleanDial.length);
  }

  digits = digits.replace(/^0+/, "");

  if (
    cleanDial &&
    digits.startsWith(cleanDial) &&
    digits.length >= cleanDial.length + 7
  ) {
    digits = digits.slice(cleanDial.length);
  }

  return digits;
}

/**
 * دمج مفتاح الدولة مع الرقم المحلي لإنتاج رقم دولي موحّد (مثل 967777123456)
 */
export function normalizePhoneNumber(
  rawInput: string,
  dialCode: string
): string {
  const cleanDial = toAsciiDigits(dialCode).replace(/\D/g, "");
  const local = cleanLocalPhone(rawInput, cleanDial);
  if (!local) return "";
  return `${cleanDial}${local}`;
}

/**
 * تقسيم رقم دولي محفوظ (مثل 967777123456) إلى (مفتاح الدولة + الرقم المحلي)
 */
export function splitPhoneNumber(
  fullPhone: string,
  countries: CountryPhoneOption[],
  fallbackDialCode = "967"
): { dialCode: string; localNumber: string } {
  const list = countries.length > 0 ? countries : FALLBACK_COUNTRIES;
  let digits = toAsciiDigits(fullPhone || "").replace(/\D/g, "");

  if (digits.startsWith("00")) {
    digits = digits.slice(2);
  }

  if (!digits) {
    return { dialCode: fallbackDialCode, localNumber: "" };
  }

  const sorted = [...list].sort(
    (a, b) => b.dial_code.length - a.dial_code.length
  );

  for (const c of sorted) {
    if (
      digits.startsWith(c.dial_code) &&
      digits.length >= c.dial_code.length + 7
    ) {
      return {
        dialCode: c.dial_code,
        localNumber: digits.slice(c.dial_code.length),
      };
    }
  }

  return {
    dialCode: fallbackDialCode,
    localNumber: digits.replace(/^0+/, ""),
  };
}

/**
 * تنسيق الرقم للعرض للمستخدم بشكل موحّد مع علامة + واحدة فقط
 */
export function formatDisplayPhone(phone: string): string {
  const digits = toAsciiDigits(phone || "").replace(/\D/g, "");
  if (!digits) return "";
  return `+${digits}`;
}

/**
 * التحقق من صلاحية الرقم المحلي حسب قواعد الدولة المختارة (الطول + بداية الرقم)
 */
export function validateLocalPhone(
  rawInput: string,
  dialCode: string,
  countries: CountryPhoneOption[] = FALLBACK_COUNTRIES
): { valid: boolean; error?: string } {
  const country = findCountryByDialCode(dialCode, countries);
  const local = cleanLocalPhone(rawInput, dialCode);
  const minLen = country.phone_min_length ?? 8;
  const maxLen = country.phone_max_length ?? 10;
  const example = country.phone_example || "777123456";

  if (!local) {
    return { valid: false, error: "يرجى إدخال رقم الهاتف." };
  }

  if (local.length < minLen || local.length > maxLen) {
    const lengthDesc =
      minLen === maxLen ? `${maxLen} أرقام` : `من ${minLen} إلى ${maxLen} أرقام`;
    return {
      valid: false,
      error: `رقم الهاتف لدولة ${country.name_ar} يجب أن يتكون من ${lengthDesc} (مثال: ${example}).`,
    };
  }

  if (country.phone_pattern) {
    try {
      const regex = new RegExp(country.phone_pattern);
      if (!regex.test(local)) {
        return {
          valid: false,
          error: `بداية الرقم غير صحيحة لدولة ${country.name_ar}. أدخل رقماً يبدأ بصيغة صحيحة مثل: ${example}`,
        };
      }
    } catch {
      // تجاهل أي نمط regex غير صالح
    }
  }

  return { valid: true };
}

export function getPhonePlaceholder(
  dialCode: string,
  countries: CountryPhoneOption[] = FALLBACK_COUNTRIES
): string {
  return findCountryByDialCode(dialCode, countries).phone_example || "777123456";
}
