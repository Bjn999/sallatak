import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  isWebPushServerConfigured,
  sendPushToSubscriptions,
  type PushSubscriptionRow,
} from "@/lib/push-server";
import {
  isFcmServerConfigured,
  sendFcmToTokens,
  type MobilePushTokenRow,
} from "@/lib/fcm-server";

export async function POST(req: Request) {
  if (!isWebPushServerConfigured() && !isFcmServerConfigured()) {
    return NextResponse.json(
      { error: "مفاتيح إشعارات الخادم غير مهيأة بعد." },
      { status: 503 }
    );
  }

  const adminDb = createAdminClient();
  if (!adminDb) {
    return NextResponse.json(
      { error: "تعذر تهيئة خدمة الإشعارات." },
      { status: 503 }
    );
  }

  let userId: string | null = null;
  const authHeader = req.headers.get("authorization") || "";
  if (authHeader.toLowerCase().startsWith("bearer ")) {
    const jwt = authHeader.slice(7).trim();
    if (jwt.length > 20) {
      const { data } = await adminDb.auth.getUser(jwt);
      userId = data.user?.id ?? null;
    }
  }
  if (!userId) {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    userId = user?.id ?? null;
  }

  if (!userId) {
    return NextResponse.json({ error: "يجب تسجيل الدخول أولاً." }, { status: 401 });
  }

  const [{ data: profile }, { data: subs }, { data: mobileTokens }] =
    await Promise.all([
      adminDb.from("profiles").select("role").eq("id", userId).maybeSingle(),
      isWebPushServerConfigured()
        ? adminDb
            .from("push_subscriptions")
            .select("id, endpoint, p256dh, auth")
            .eq("user_id", userId)
        : Promise.resolve({ data: [] as PushSubscriptionRow[] }),
      isFcmServerConfigured()
        ? adminDb
            .from("mobile_push_tokens")
            .select("id, fcm_token")
            .eq("user_id", userId)
        : Promise.resolve({ data: [] as MobilePushTokenRow[] }),
    ]);

  const webList = (subs || []) as PushSubscriptionRow[];
  const fcmList = (mobileTokens || []) as MobilePushTokenRow[];
  if (webList.length === 0 && fcmList.length === 0) {
    return NextResponse.json(
      { error: "لا توجد أجهزة مسجلة للإشعارات في حسابك حالياً." },
      { status: 400 }
    );
  }

  const isAdmin = profile?.role === "admin";
  const payload = {
    title: isAdmin
      ? "🎉 إشعار تجريبي — إدارة سلتك"
      : "🎉 إشعار تجريبي — متجرك في سلتك",
    body: isAdmin
      ? "إشعارات لوحة الإدارة تعمل بنجاح! ستصلك تنبيهات سندات الإيداع والرسائل الجديدة فوراً."
      : "إشعارات متجرك تعمل بنجاح! ستصلك تنبيهات الطلبات الجديدة حتى لو كان التطبيق مغلقاً.",
    url: isAdmin ? "/admin/deposits" : "/dashboard/orders",
    tag: "sallatak-test",
    type: "test",
  };

  const [webResult, fcmResult] = await Promise.all([
    sendPushToSubscriptions(webList, payload),
    sendFcmToTokens(fcmList, payload),
  ]);

  const totalSent = webResult.sent + fcmResult.sent;
  if (totalSent === 0) {
    return NextResponse.json(
      { error: "تعذر إيصال الإشعار التجريبي. جرّب إيقاف الإشعارات وإعادة تفعيلها." },
      { status: 500 }
    );
  }

  return NextResponse.json({
    ok: true,
    sent: totalSent,
    web: webResult.sent,
    fcm: fcmResult.sent,
  });
}
