import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isWebPushServerConfigured } from "@/lib/push-server";

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "غير مصرح." }, { status: 401 });
  }

  const configured = isWebPushServerConfigured();
  const { count } = await supabase
    .from("push_subscriptions")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id);

  return NextResponse.json({
    configured,
    subscribedCount: count ?? 0,
  });
}

export async function POST(req: Request) {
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

  const body = (await req.json().catch(() => null)) as {
    endpoint?: string;
    keys?: { p256dh?: string; auth?: string };
    userAgent?: string;
  } | null;

  const endpoint = body?.endpoint?.trim() || "";
  const p256dh = body?.keys?.p256dh?.trim() || "";
  const auth = body?.keys?.auth?.trim() || "";
  const userAgent = body?.userAgent?.slice(0, 300) || null;

  if (!endpoint || !p256dh || !auth) {
    return NextResponse.json(
      { error: "بيانات اشتراك الإشعارات غير مكتملة." },
      { status: 400 }
    );
  }

  const [{ data: profile }, { data: storeRow }] = await Promise.all([
    supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .maybeSingle(),
    supabase
      .from("stores")
      .select("id")
      .eq("owner_id", user.id)
      .maybeSingle(),
  ]);

  const role = profile?.role === "admin" ? "admin" : "store_owner";
  const storeId = role === "store_owner" ? storeRow?.id ?? null : null;

  const adminDb = createAdminClient();
  if (!adminDb) {
    return NextResponse.json(
      { error: "تعذر الاتصال بخدمة الإشعارات في الخادم." },
      { status: 503 }
    );
  }

  const { error: upsertErr } = await adminDb
    .from("push_subscriptions")
    .upsert(
      {
        user_id: user.id,
        role,
        store_id: storeId,
        endpoint,
        p256dh,
        auth,
        user_agent: userAgent,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "endpoint" }
    );

  if (upsertErr) {
    return NextResponse.json(
      { error: upsertErr.message || "تعذر حفظ اشتراك الإشعارات." },
      { status: 500 }
    );
  }

  const { count } = await adminDb
    .from("push_subscriptions")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id);

  return NextResponse.json({
    ok: true,
    subscribedCount: count ?? 1,
  });
}

export async function DELETE(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "غير مصرح." }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as {
    endpoint?: string;
  } | null;

  const endpoint = body?.endpoint?.trim() || "";
  if (!endpoint) {
    return NextResponse.json({ ok: true });
  }

  await supabase
    .from("push_subscriptions")
    .delete()
    .eq("user_id", user.id)
    .eq("endpoint", endpoint);

  return NextResponse.json({ ok: true });
}
