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
import { formatOrderTotal, type PricedLineItem } from "@/lib/currency";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(val: unknown): val is string {
  return typeof val === "string" && UUID_REGEX.test(val.trim());
}

/**
 * يدعم المصادقة عبر كوكيز المتصفح (الموقع) أو Authorization: Bearer <JWT> (تطبيق الموبايل)
 */
async function resolveAuthenticatedUser(
  req: Request,
  adminDb: NonNullable<ReturnType<typeof createAdminClient>>
): Promise<{ id: string } | null> {
  const authHeader = req.headers.get("authorization") || "";
  if (authHeader.toLowerCase().startsWith("bearer ")) {
    const jwt = authHeader.slice(7).trim();
    if (jwt.length > 20) {
      const { data, error } = await adminDb.auth.getUser(jwt);
      if (!error && data.user) {
        return { id: data.user.id };
      }
    }
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user ? { id: user.id } : null;
}

async function dispatchToUser(
  adminDb: NonNullable<ReturnType<typeof createAdminClient>>,
  userId: string,
  payload: { title: string; body: string; url: string; tag: string; type: string }
) {
  const [webRes, mobileRes] = await Promise.all([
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

  const [webStats, fcmStats] = await Promise.all([
    sendPushToSubscriptions(
      ((webRes.data || []) as PushSubscriptionRow[]),
      payload
    ),
    sendFcmToTokens(((mobileRes.data || []) as MobilePushTokenRow[]), payload),
  ]);

  return {
    sent: webStats.sent + fcmStats.sent,
    failed: webStats.failed + fcmStats.failed,
    removed: webStats.removed + fcmStats.removed,
    web: webStats,
    fcm: fcmStats,
  };
}

async function dispatchToAdmins(
  adminDb: NonNullable<ReturnType<typeof createAdminClient>>,
  payload: { title: string; body: string; url: string; tag: string; type: string }
) {
  const [webRes, mobileRes] = await Promise.all([
    isWebPushServerConfigured()
      ? adminDb
          .from("push_subscriptions")
          .select("id, endpoint, p256dh, auth")
          .eq("role", "admin")
      : Promise.resolve({ data: [] as PushSubscriptionRow[] }),
    isFcmServerConfigured()
      ? adminDb
          .from("mobile_push_tokens")
          .select("id, fcm_token")
          .eq("role", "admin")
      : Promise.resolve({ data: [] as MobilePushTokenRow[] }),
  ]);

  const [webStats, fcmStats] = await Promise.all([
    sendPushToSubscriptions(
      ((webRes.data || []) as PushSubscriptionRow[]),
      payload
    ),
    sendFcmToTokens(((mobileRes.data || []) as MobilePushTokenRow[]), payload),
  ]);

  return {
    sent: webStats.sent + fcmStats.sent,
    failed: webStats.failed + fcmStats.failed,
    removed: webStats.removed + fcmStats.removed,
    web: webStats,
    fcm: fcmStats,
  };
}

export async function POST(req: Request) {
  // إذا لم تُهيّأ لا مفاتيح Web Push ولا مفاتيح FCM، نرجع 200 بصمت دون تعطيل أي عملية أساسية
  if (!isWebPushServerConfigured() && !isFcmServerConfigured()) {
    return NextResponse.json({ ok: true, skipped: "not_configured" });
  }

  const adminDb = createAdminClient();
  if (!adminDb) {
    return NextResponse.json({ ok: true, skipped: "no_admin_client" });
  }

  const body = (await req.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  const event = typeof body?.event === "string" ? body.event : "";

  try {
    // 1) طلب جديد للعميل -> إشعار فوري لصاحب المتجر (ويب + تطبيق الموبايل)
    if (event === "new_order") {
      if (!isUuid(body?.orderId)) {
        return NextResponse.json(
          { error: "معرّف الطلب غير صالح." },
          { status: 400 }
        );
      }

      const cutoffIso = new Date(Date.now() - 15 * 60 * 1000).toISOString();
      const { data: orderRow } = await adminDb
        .from("orders")
        .update({ push_notified_at: new Date().toISOString() })
        .eq("id", body.orderId)
        .is("push_notified_at", null)
        .gte("created_at", cutoffIso)
        .select(
          "id, store_id, total, items, customers(name), stores(name, currency, owner_id)"
        )
        .maybeSingle();

      if (!orderRow) {
        return NextResponse.json({
          ok: true,
          skipped: "already_notified_or_missing",
        });
      }

      const storeObj = Array.isArray(orderRow.stores)
        ? orderRow.stores[0]
        : (orderRow.stores as {
            name?: string;
            currency?: string;
            owner_id?: string;
          } | null);
      const custObj = Array.isArray(orderRow.customers)
        ? orderRow.customers[0]
        : (orderRow.customers as { name?: string } | null);

      const ownerId = storeObj?.owner_id;
      if (!ownerId) {
        return NextResponse.json({ ok: true, sent: 0 });
      }

      const orderCode =
        "#" + String(orderRow.id).replace(/-/g, "").slice(0, 6).toUpperCase();
      const totalFormatted = formatOrderTotal(
        {
          total: Number(orderRow.total ?? 0),
          items: Array.isArray(orderRow.items)
            ? (orderRow.items as PricedLineItem[])
            : [],
        },
        storeObj?.currency || "YER"
      );
      const customerName = custObj?.name?.trim() || "عميل جديد";

      const result = await dispatchToUser(adminDb, ownerId, {
        title: `🛒 طلب جديد ${orderCode}`,
        body: `من ${customerName} · الإجمالي: ${totalFormatted}`,
        url: "/dashboard/orders",
        tag: `order-${orderRow.id}`,
        type: "new_order",
      });

      return NextResponse.json({ ok: true, ...result });
    }

    // 2) سند إيداع جديد من التاجر -> إشعار فوري لجميع مديري المنصة
    if (event === "new_deposit") {
      if (!isUuid(body?.depositId)) {
        return NextResponse.json(
          { error: "معرّف السند غير صالح." },
          { status: 400 }
        );
      }

      const user = await resolveAuthenticatedUser(req, adminDb);
      if (!user) {
        return NextResponse.json({ error: "غير مصرح." }, { status: 401 });
      }

      const { data: depositRow } = await adminDb
        .from("deposit_requests")
        .select(
          "id, store_id, request_type, amount, requested_extra_slots, featured_period, payment_method, push_notified_at, stores(name, owner_id)"
        )
        .eq("id", body.depositId)
        .maybeSingle();

      const storeObj = depositRow
        ? Array.isArray(depositRow.stores)
          ? depositRow.stores[0]
          : (depositRow.stores as { name?: string; owner_id?: string } | null)
        : null;

      if (!depositRow || storeObj?.owner_id !== user.id) {
        return NextResponse.json({ error: "غير مصرح." }, { status: 403 });
      }

      const { data: claimed } = await adminDb
        .from("deposit_requests")
        .update({ push_notified_at: new Date().toISOString() })
        .eq("id", depositRow.id)
        .is("push_notified_at", null)
        .select("id")
        .maybeSingle();

      if (!claimed) {
        return NextResponse.json({ ok: true, skipped: "already_notified" });
      }

      const typeLabel =
        depositRow.request_type === "store_featured"
          ? `توثيق متجر (${depositRow.featured_period === "yearly" ? "سنوي" : "شهري"})`
          : depositRow.request_type === "extra_slots"
          ? `زيادة +${depositRow.requested_extra_slots || 10} منتج`
          : "ترقية للباقة المدفوعة";

      const isWaReq = depositRow.payment_method === "whatsapp_request";
      const result = await dispatchToAdmins(adminDb, {
        title: isWaReq
          ? "💬 طلب ترقية / دفع جديد (واتساب)"
          : "💳 سند إيداع جديد للمراجعة",
        body: `متجر "${storeObj?.name || "متجر"}" · ${typeLabel} (${Number(
          depositRow.amount ?? 0
        )} ر.س)`,
        url: "/admin/deposits",
        tag: `deposit-${depositRow.id}`,
        type: "new_deposit",
      });

      return NextResponse.json({ ok: true, ...result });
    }

    // 3) قرار مراجعة سند الإيداع من الإدمن -> إشعار فوري لصاحب المتجر
    if (event === "deposit_reviewed") {
      if (!isUuid(body?.depositId)) {
        return NextResponse.json(
          { error: "معرّف السند غير صالح." },
          { status: 400 }
        );
      }

      const user = await resolveAuthenticatedUser(req, adminDb);
      if (!user) {
        return NextResponse.json({ error: "غير مصرح." }, { status: 401 });
      }

      const { data: profile } = await adminDb
        .from("profiles")
        .select("role")
        .eq("id", user.id)
        .maybeSingle();

      if (profile?.role !== "admin") {
        return NextResponse.json(
          { error: "صلاحية الإدارة مطلوبة." },
          { status: 403 }
        );
      }

      const { data: depositRow } = await adminDb
        .from("deposit_requests")
        .update({ review_push_notified_at: new Date().toISOString() })
        .eq("id", body.depositId)
        .in("status", ["approved", "rejected"])
        .is("review_push_notified_at", null)
        .select(
          "id, status, request_type, requested_extra_slots, featured_period, note, stores(name, owner_id)"
        )
        .maybeSingle();

      if (!depositRow) {
        return NextResponse.json({
          ok: true,
          skipped: "already_notified_or_pending",
        });
      }

      const storeObj = Array.isArray(depositRow.stores)
        ? depositRow.stores[0]
        : (depositRow.stores as { name?: string; owner_id?: string } | null);
      const ownerId = storeObj?.owner_id;
      if (!ownerId) {
        return NextResponse.json({ ok: true, sent: 0 });
      }

      const isApproved = depositRow.status === "approved";
      const approvedDetail =
        depositRow.request_type === "store_featured"
          ? "تم توثيق متجرك وظهوره في المتاجر الموثّقة بنجاح."
          : depositRow.request_type === "extra_slots"
          ? `تمت إضافة +${depositRow.requested_extra_slots || 10} منتج إلى حصة متجرك.`
          : "تم تفعيل اشتراك متجرك وفتح جميع المزايا بنجاح.";

      const result = await dispatchToUser(adminDb, ownerId, {
        title: isApproved
          ? "✅ تمت الموافقة على طلبك!"
          : "❌ تحديث بخصوص سند الإيداع",
        body: isApproved
          ? approvedDetail
          : depositRow.note?.trim()
          ? `تم رفض السند: ${depositRow.note.trim()}`
          : "تم رفض سند الإيداع. راجع التفاصيل من إعدادات الاشتراك.",
        url: "/dashboard/settings?tab=subscription",
        tag: `deposit-review-${depositRow.id}`,
        type: isApproved ? "deposit_approved" : "deposit_rejected",
      });

      return NextResponse.json({ ok: true, ...result });
    }

    // 4) رسالة تواصل جديدة من الصفحة الرئيسية -> إشعار فوري للإدمن
    if (event === "new_contact_message") {
      if (!isUuid(body?.messageId)) {
        return NextResponse.json(
          { error: "معرّف الرسالة غير صالح." },
          { status: 400 }
        );
      }

      const cutoffIso = new Date(Date.now() - 15 * 60 * 1000).toISOString();
      const { data: msgRow } = await adminDb
        .from("contact_messages")
        .update({ push_notified_at: new Date().toISOString() })
        .eq("id", body.messageId)
        .is("push_notified_at", null)
        .gte("created_at", cutoffIso)
        .select("id, name, subject")
        .maybeSingle();

      if (!msgRow) {
        return NextResponse.json({
          ok: true,
          skipped: "already_notified_or_missing",
        });
      }

      const result = await dispatchToAdmins(adminDb, {
        title: "📩 رسالة تواصل جديدة",
        body: `من ${msgRow.name}${msgRow.subject ? ` · ${msgRow.subject}` : ""}`,
        url: "/admin/messages",
        tag: `contact-${msgRow.id}`,
        type: "new_contact_message",
      });

      return NextResponse.json({ ok: true, ...result });
    }

    // 5) تسجيل متجر جديد -> إشعار فوري لجميع مديري المنصة
    if (event === "new_store") {
      if (!isUuid(body?.storeId)) {
        return NextResponse.json(
          { error: "معرّف المتجر غير صالح." },
          { status: 400 }
        );
      }

      const user = await resolveAuthenticatedUser(req, adminDb);
      if (!user) {
        return NextResponse.json({ error: "غير مصرح." }, { status: 401 });
      }

      const { data: storeRow } = await adminDb
        .from("stores")
        .select("id, name, category, owner_id, push_notified_at, profiles(full_name)")
        .eq("id", body.storeId)
        .maybeSingle();

      if (!storeRow || storeRow.owner_id !== user.id) {
        return NextResponse.json({ error: "غير مصرح." }, { status: 403 });
      }

      const { data: claimed } = await adminDb
        .from("stores")
        .update({ push_notified_at: new Date().toISOString() })
        .eq("id", storeRow.id)
        .is("push_notified_at", null)
        .select("id")
        .maybeSingle();

      if (!claimed) {
        return NextResponse.json({ ok: true, skipped: "already_notified" });
      }

      const profileObj = Array.isArray(storeRow.profiles)
        ? storeRow.profiles[0]
        : (storeRow.profiles as { full_name?: string | null } | null);
      const ownerName = profileObj?.full_name?.trim() || "";

      const bodyText = [
        `متجر "${storeRow.name || "متجر جديد"}"`,
        storeRow.category ? `(${storeRow.category})` : "",
        ownerName ? `· بواسطة ${ownerName}` : "",
      ]
        .filter(Boolean)
        .join(" ");

      const result = await dispatchToAdmins(adminDb, {
        title: "🏪 متجر جديد انضم إلى سلتك",
        body: bodyText,
        url: "/admin/stores",
        tag: `store-${storeRow.id}`,
        type: "new_store",
      });

      return NextResponse.json({ ok: true, ...result });
    }

    // 6) إجراء إداري مباشر على المتجر (توثيق / حزمة إضافية / تحديث اشتراك) -> إشعار فوري لصاحب المتجر
    if (event === "admin_store_action") {
      if (!isUuid(body?.storeId)) {
        return NextResponse.json(
          { error: "معرّف المتجر غير صالح." },
          { status: 400 }
        );
      }

      const user = await resolveAuthenticatedUser(req, adminDb);
      if (!user) {
        return NextResponse.json({ error: "غير مصرح." }, { status: 401 });
      }

      const { data: profile } = await adminDb
        .from("profiles")
        .select("role")
        .eq("id", user.id)
        .maybeSingle();

      if (profile?.role !== "admin") {
        return NextResponse.json(
          { error: "صلاحية الإدارة مطلوبة." },
          { status: 403 }
        );
      }

      const { data: storeRow } = await adminDb
        .from("stores")
        .select("id, owner_id")
        .eq("id", body.storeId)
        .maybeSingle();

      if (!storeRow?.owner_id) {
        return NextResponse.json({ ok: true, sent: 0 });
      }

      const actionType =
        typeof body?.actionType === "string" ? body.actionType : "";
      let title = "تحديث على متجرك في سلتك";
      let msgBody = "تم تحديث صلاحيات واشتراك متجرك من قِبل الإدارة.";

      if (actionType === "store_featured_granted") {
        title = "✅ تم توثيق متجرك بنجاح!";
        const untilStr =
          typeof body?.featuredUntil === "string" && body.featuredUntil.trim()
            ? ` حتى ${body.featuredUntil.slice(0, 10)}`
            : "";
        msgBody = `منحتك إدارة سلتك شارة التوثيق والتمييز لمتجرك${untilStr}.`;
      } else if (actionType === "store_featured_revoked") {
        title = "تحديث بخصوص توثيق المتجر";
        msgBody = "تم إلغاء شارة التوثيق والتمييز عن متجرك من قِبل الإدارة.";
      } else if (actionType === "addon_granted") {
        const slots = Number(body?.slotsAdded ?? 10);
        title = "🎁 تمت إضافة حزمة منتجات لمتجرك!";
        msgBody = `منحتك إدارة سلتك حزمة إضافية (+${
          Number.isFinite(slots) && slots > 0 ? Math.round(slots) : 10
        } منتج) إلى حصة متجرك.`;
      } else if (actionType === "addon_revoked") {
        title = "تحديث بخصوص الحزم الإضافية";
        msgBody = "تم إلغاء إحدى حزم المنتجات الإضافية من متجرك بواسطة الإدارة.";
      } else if (actionType === "subscription_updated") {
        const pCode = typeof body?.planCode === "string" ? body.planCode : "";
        const planLabel =
          pCode === "pro_annual"
            ? "الباقة الاحترافية"
            : pCode === "basic_annual"
            ? "الباقة الأساسية"
            : pCode === "free"
            ? "الباقة المجانية"
            : "الباقة المحددة";
        title = "⭐ تم تحديث اشتراك متجرك";
        msgBody = `حدّثت إدارة سلتك اشتراك متجرك إلى ${planLabel}.`;
      } else {
        return NextResponse.json(
          { error: "نوع الإجراء الإداري غير مدعوم." },
          { status: 400 }
        );
      }

      const result = await dispatchToUser(adminDb, storeRow.owner_id, {
        title,
        body: msgBody,
        url: "/dashboard/settings?tab=subscription",
        tag: `admin-action-${actionType}-${storeRow.id}-${Date.now()}`,
        type: actionType,
      });

      return NextResponse.json({ ok: true, ...result });
    }

    return NextResponse.json({ error: "نوع الحدث غير مدعوم." }, { status: 400 });
  } catch (err: unknown) {
    console.error("Push notify error:", err);
    return NextResponse.json(
      { ok: false, error: "تعذر معالجة الإشعار." },
      { status: 500 }
    );
  }
}
