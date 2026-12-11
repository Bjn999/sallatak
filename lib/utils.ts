import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const AUTH_SESSION_EXPIRED_EVENT = "sallatak:auth-session-expired";

function notifyPossibleSessionExpired() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(AUTH_SESSION_EXPIRED_EVENT));
}

function getNumericStatus(err: unknown): number | null {
  if (typeof err !== "object" || err === null) return null;
  const candidate =
    ("status" in err ? (err as { status?: unknown }).status : undefined) ??
    ("statusCode" in err
      ? (err as { statusCode?: unknown }).statusCode
      : undefined);
  if (typeof candidate === "number" && Number.isFinite(candidate)) {
    return candidate;
  }
  if (typeof candidate === "string" && /^\d{3}$/.test(candidate.trim())) {
    return Number(candidate.trim());
  }
  return null;
}

function getErrorCode(err: unknown): string {
  if (typeof err !== "object" || err === null || !("code" in err)) return "";
  const code = (err as { code?: unknown }).code;
  return typeof code === "string" ? code.toUpperCase() : "";
}

function normalizeFriendlyErrorMessage(raw: string, err?: unknown): string {
  const lower = raw.toLowerCase();
  const status = getNumericStatus(err);
  const code = getErrorCode(err);

  // أخطاء انتهاء الجلسة / التوكن
  if (
    lower.includes("jwt expired") ||
    lower.includes("invalid jwt") ||
    lower.includes("refresh_token_not_found") ||
    lower.includes("invalid refresh token") ||
    lower.includes("session_not_found") ||
    lower.includes("auth session missing") ||
    lower.includes("not authenticated") ||
    code === "PGRST301" ||
    status === 401
  ) {
    notifyPossibleSessionExpired();
    return "انتهت صلاحية جلستك. يرجى تسجيل الدخول مجدداً للمتابعة.";
  }

  // أخطاء سياسات الأمان RLS أو عدم الصلاحية (غالباً بسبب انتهاء الجلسة)
  if (
    lower.includes("row-level security") ||
    lower.includes("permission denied") ||
    lower.includes("unauthorized") ||
    code === "42501" ||
    status === 403
  ) {
    notifyPossibleSessionExpired();
    return "انتهت جلستك أو لا تملك صلاحية تنفيذ هذا الإجراء. يرجى إعادة تسجيل الدخول والمحاولة مجدداً.";
  }

  if (lower.includes("numeric field overflow")) {
    return "القيمة الرقمية المدخلة أكبر من الحد المسموح به. يرجى إدخال رقم منطقي.";
  }
  if (
    lower.includes("out of range for type integer") ||
    lower.includes("out of range for type bigint")
  ) {
    return "الكمية أو الرقم المدخل أكبر من الحد المسموح به.";
  }

  if (
    lower.includes("failed to fetch") ||
    lower.includes("networkerror") ||
    lower.includes("load failed")
  ) {
    return "تعذر الاتصال بالخادم. تحقق من اتصال الإنترنت وحاول مرة أخرى.";
  }

  // أخطاء قاعدة البيانات التقنية غير المخصصة للمستخدم
  if (
    code === "42883" ||
    code === "42P01" ||
    code === "42703" ||
    lower.includes("does not exist")
  ) {
    console.error("[DB Error]", code, raw);
    return "حدث خطأ تقني في قاعدة البيانات أثناء تنفيذ العملية. يرجى التأكد من تطبيق آخر تحديثات قاعدة البيانات أو المحاولة لاحقاً.";
  }

  return raw;
}

export function getErrorMessage(
  err: unknown,
  fallback = "حدث خطأ غير متوقع."
): string {
  if (err instanceof Error && err.message) {
    return normalizeFriendlyErrorMessage(err.message, err);
  }
  if (
    typeof err === "object" &&
    err !== null &&
    "message" in err &&
    typeof (err as { message: unknown }).message === "string" &&
    (err as { message: string }).message.trim().length > 0
  ) {
    return normalizeFriendlyErrorMessage(
      (err as { message: string }).message,
      err
    );
  }
  const status = getNumericStatus(err);
  if (status === 401 || status === 403) {
    return normalizeFriendlyErrorMessage("", err);
  }
  return fallback;
}
