import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

export default async function TenantDashboardLayout(
  props: {
    children: React.ReactNode;
    params: Promise<{ subdomain: string }>;
  }
) {
  const params = await props.params;
  const { children } = props;
  const cookieStore = await cookies();
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { cookies: { get: (n: string) => cookieStore.get(n)?.value } }
  );

  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  // تحقق أمني: هل المستخدم الحالي يملك هذا المتجر؟
  // وهل تم تفعيل الوصول عبر الدوماين الفرعي لهذا المتجر؟
  const { data: store } = await supabase
    .from("stores")
    .select("slug, custom_domain_enabled")
    .eq("owner_id", user.id)
    .single();

  // إذا لم يكن المالك
  if (!store || store.slug !== params.subdomain) {
    redirect("/login");
  }

  // إذا لم يكن الدوماين الفرعي مفعلاً لهذا المتجر — وجّهه للوحة التحكم الرئيسية
  if (!store.custom_domain_enabled) {
    redirect("/dashboard");
  }

  return <>{children}</>;
}
