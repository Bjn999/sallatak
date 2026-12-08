"use client";

import { useEffect } from "react";
import { ErrorStateView } from "@/components/ui/ErrorStateView";

export default function AdminPanelError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Admin panel error:", error);
  }, [error]);

  return (
    <ErrorStateView
      variant="server_error"
      code="ERROR 500"
      title="تعذر تحميل صفحة الإدارة"
      description="حدث خطأ غير متوقع أثناء تحميل بيانات لوحة إدارة النظام. يمكنك إعادة المحاولة الآن."
      primaryHref="/admin"
      primaryLabel="العودة للوحة الإدارة"
      onRetry={reset}
      showBackButton={false}
      digest={error.digest}
    />
  );
}
