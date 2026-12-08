import { ErrorStateView } from "@/components/ui/ErrorStateView";

export default function NotFoundPage() {
  return (
    <ErrorStateView
      variant="not_found"
      code="ERROR 404"
      title="الصفحة غير موجودة"
      description="عذراً، لم نتمكن من العثور على الصفحة التي تبحث عنها. ربما تم تغيير الرابط أو حذفه، أو أن هناك خطأ في كتابة العنوان."
      primaryHref="/"
      primaryLabel="الصفحة الرئيسية"
    />
  );
}
