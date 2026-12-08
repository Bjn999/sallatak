"use client";

import { useEffect } from "react";
import { ErrorStateView } from "@/components/ui/ErrorStateView";

export default function MerchantDashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Merchant dashboard error:", error);
  }, [error]);

  return (
    <ErrorStateView
      variant="server_error"
      code="ERROR 500"
      title="تعذر تحميل صفحة لوحة التحكم"
      description="حدث خطأ أثناء جلب بيانات متجرك. تحقق من اتصالك بالإنترنت ثم أعد المحاولة."
      primaryHref="/dashboard"
      primaryLabel="العودة للوحة التحكم"
      onRetry={reset}
      showBackButton={false}
      digest={error.digest}
    />
  );
}
