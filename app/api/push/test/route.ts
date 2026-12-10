import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  isWebPushServerConfigured,
  sendPushToSubscriptions,
  type PushSubscriptionRow,
} from "@/lib/push-server";

export async function POST() {
  if (!isWebPushServerConfigured()) {
    return NextResponse.json(
      { error: "مفاتيح إشعارات الخادم (VAPID) غير مهيأة بعد." },
      { status: 503 }
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "يجب تسجيل الدخول أولاً." }, { status: 401 });
  }

  const adminDb = createAdminClient();
  if (!adminDb) {
    return NextResponse.json(
      { error: "تعذر تهيئة خدمة الإشعارات." },
      { status: 503 }
    );
  }

  const [{ data: profile }, { data: subs }] = await Promise.all([
    adminDb.from("profiles").select("role").eq("id", user.id).maybeSingle(),
    adminDb
      .from("push_subscriptions")
      .select("id, endpoint, p256dh, auth")
      .eq("user_id", user.id),
  ]);

  const list = (subs || []) as PushSubscriptionRow[];
  if (list.length === 0) {
    return NextResponse.json(
      { error: "لا توجد أجهزة مسجلة للإشعارات في حسابك حالياً." },
      { status: 400 }
    );
  }

  const isAdmin = profile?.role === "admin";
  const result = await sendPushToSubscriptions(list, {
    title: isAdmin
      ? "🎉 إشعار تجريبي — إدارة سلتك"
      : "🎉 إشعار تجريبي — متجرك في سلتك",
    body: isAdmin
      ? "إشعارات لوحة الإدارة تعمل بنجاح! ستصلك تنبيهات سندات الإيداع والرسائل الجديدة فوراً."
      : "إشعارات متجرك تعمل بنجاح! ستصلك تنبيهات الطلبات الجديدة حتى لو كان التطبيق مغلقاً.",
    url: isAdmin ? "/admin/deposits" : "/dashboard/orders",
    tag: "sallatak-test",
  });

  if (result.sent === 0) {
    return NextResponse.json(
      { error: "تعذر إيصال الإشعار التجريبي. جرّب إيقاف الإشعارات وإعادة تفعيلها." },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true, sent: result.sent });
}
