"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { buildTenantDashboardUrl, getBaseHost } from "@/lib/host-utils";

export default function DashboardRedirect() {
  const router = useRouter();

  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getUser().then(async ({ data: { user } }) => {
      if (!user) {
        router.replace("/login");
        return;
      }
      const { data: store } = await supabase
        .from("stores")
        .select("slug")
        .eq("owner_id", user.id)
        .single();

      if (store) {
        const currentHostname = window.location.hostname; // بدون بورت
        const currentSubdomain = currentHostname.split(".")[0];
        const baseHost = getBaseHost();

        // إذا كنا على نفس الـ subdomain (يعني الـ middleware أعاد كتابة المسار بالفعل)
        // استخدم router.replace بدلاً من window.location لتجنّب الـ loop
        if (currentSubdomain === store.slug && baseHost !== window.location.host) {
          // نحن فعلاً على الـ subdomain الصحيح — لا نحتاج redirect
          // الـ middleware كان المفروض يوجّهنا لـ /tenant/slug/dashboard
          // إذا وصلنا هنا بالخطأ، اذهب للـ root
          router.replace("/");
        } else {
          window.location.href = buildTenantDashboardUrl(store.slug);
        }
      } else {
        router.replace("/onboarding");
      }
    });
  }, [router]);

  return (
    <main className="grid min-h-screen place-items-center bg-slate-50">
      <p className="text-slate-500 animate-pulse">جارٍ التحويل…</p>
    </main>
  );
}

