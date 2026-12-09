import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

function normalizeFriendlyErrorMessage(raw: string): string {
  const lower = raw.toLowerCase();
  if (lower.includes("numeric field overflow")) {
    return "القيمة الرقمية المدخلة أكبر من الحد المسموح به. يرجى إدخال رقم منطقي.";
  }
  if (lower.includes("out of range for type integer") || lower.includes("out of range for type bigint")) {
    return "الكمية أو الرقم المدخل أكبر من الحد المسموح به.";
  }
  return raw;
}

export function getErrorMessage(err: unknown, fallback = "حدث خطأ غير متوقع."): string {
  if (err instanceof Error && err.message) {
    return normalizeFriendlyErrorMessage(err.message);
  }
  if (
    typeof err === "object" &&
    err !== null &&
    "message" in err &&
    typeof (err as { message: unknown }).message === "string"
  ) {
    return normalizeFriendlyErrorMessage((err as { message: string }).message);
  }
  return fallback;
}
