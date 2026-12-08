import { ErrorStateView } from "@/components/ui/ErrorStateView";

export default function ForbiddenPage() {
  return (
    <ErrorStateView
      variant="forbidden"
      code="ERROR 403"
      title="غير مصرّح بالوصول"
      description="عذراً، لا تملك الصلاحية اللازمة لعرض هذه الصفحة. تأكد من تسجيل الدخول بالحساب الصحيح."
      primaryHref="/"
      primaryLabel="الصفحة الرئيسية"
    />
  );
}
