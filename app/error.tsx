"use client";

import { useEffect } from "react";
import { ErrorStateView } from "@/components/ui/ErrorStateView";

export default function RootErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Application error:", error);
  }, [error]);

  return (
    <ErrorStateView
      variant="server_error"
      code="ERROR 500"
      title="حدث خطأ غير متوقع"
      description="نعتذر عن هذا العطل المؤقت. يمكنك إعادة المحاولة الآن أو العودة إلى الصفحة الرئيسية."
      primaryHref="/"
      primaryLabel="الصفحة الرئيسية"
      onRetry={reset}
      showBackButton={false}
      digest={error.digest}
    />
  );
}
