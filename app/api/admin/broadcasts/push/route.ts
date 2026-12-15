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

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(val: unknown): val is string {
  return typeof val === "string" && UUID_REGEX.test(val.trim());
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

async function resolveAuthenticatedAdmin(
  req: Request,
  adminDb: NonNullable<ReturnType<typeof createAdminClient>>
): Promise<{ id: string } | null> {
  let userId: string | null = null;

  const authHeader = req.headers.get("authorization") || "";
  if (authHeader.toLowerCase().startsWith("bearer ")) {
    const jwt = authHeader.slice(7).trim();
    if (jwt.length > 20) {
      const { data, error } = await adminDb.auth.getUser(jwt);
      if (!error && data.user) {
        userId = data.user.id;
      }
    }
  }

  if (!userId) {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    userId = user?.id ?? null;
  }

  if (!userId) return null;

  const { data: profile } = await adminDb
    .from("profiles")
    .select("role")
    .eq("id", userId)
    .maybeSingle();

  if (profile?.role !== "admin") return null;
  return { id: userId };
}

export async function POST(req: Request) {
  const adminDb = createAdminClient();
  if (!adminDb) {
    return NextResponse.json(
      { ok: true, skipped: "no_admin_client", sent: 0, failed: 0 },
      { status: 200 }
    );
  }

  const adminUser = await resolveAuthenticatedAdmin(req, adminDb);
  if (!adminUser) {
    return NextResponse.json(
      { error: "صلاحية الإدارة مطلوبة." },
      { status: 403 }
    );
  }

  const body = (await req.json().catch(() => null)) as {
    campaignId?: unknown;
  } | null;

  if (!isUuid(body?.campaignId)) {
    return NextResponse.json(
      { error: "معرّف الحملة غير صالح." },
      { status: 400 }
    );
  }

  const campaignId = body.campaignId.trim();

  // Atomically claim dispatch so concurrent/duplicate calls cannot re-send push
  const { data: campaign, error: claimError } = await adminDb
    .from("admin_notification_campaigns")
    .update({ push_dispatched_at: new Date().toISOString() })
    .eq("id", campaignId)
    .eq("push_requested", true)
    .is("push_dispatched_at", null)
    .select("id, category, title, body, url")
    .maybeSingle();

  if (claimError) {
    console.error("Claim broadcast campaign push error:", claimError);
    return NextResponse.json(
      { error: "تعذر تجهيز إرسال إشعارات الأجهزة." },
      { status: 500 }
    );
  }

  if (!campaign) {
    return NextResponse.json({
      ok: true,
      skipped: "already_dispatched_or_not_requested",
      sent: 0,
      failed: 0,
    });
  }

  const webConfigured = isWebPushServerConfigured();
  const fcmConfigured = isFcmServerConfigured();

  if (!webConfigured && !fcmConfigured) {
    return NextResponse.json({
      ok: true,
      skipped: "not_configured",
      sent: 0,
      failed: 0,
    });
  }

  try {
    // Load distinct recipient user IDs for this campaign
    const { data: notifRows, error: notifError } = await adminDb
      .from("notifications")
      .select("user_id")
      .eq("campaign_id", campaign.id);

    if (notifError) {
      throw notifError;
    }

    const userIds = Array.from(
      new Set(
        ((notifRows || []) as Array<{ user_id?: string | null }>)
          .map((r) => r.user_id)
          .filter((id): id is string => Boolean(id))
      )
    );

    if (userIds.length === 0) {
      return NextResponse.json({ ok: true, sent: 0, failed: 0 });
    }

    // Fetch push subscriptions & FCM tokens in chunks of 150 user IDs
    const webSubs: PushSubscriptionRow[] = [];
    const fcmTokens: MobilePushTokenRow[] = [];

    for (const userChunk of chunkArray(userIds, 150)) {
      const [webRes, mobileRes] = await Promise.all([
        webConfigured
          ? adminDb
              .from("push_subscriptions")
              .select("id, endpoint, p256dh, auth")
              .in("user_id", userChunk)
          : Promise.resolve({ data: [] as PushSubscriptionRow[] }),
        fcmConfigured
          ? adminDb
              .from("mobile_push_tokens")
              .select("id, fcm_token")
              .in("user_id", userChunk)
          : Promise.resolve({ data: [] as MobilePushTokenRow[] }),
      ]);

      if (Array.isArray(webRes.data)) {
        webSubs.push(...(webRes.data as PushSubscriptionRow[]));
      }
      if (Array.isArray(mobileRes.data)) {
        fcmTokens.push(...(mobileRes.data as MobilePushTokenRow[]));
      }
    }

    const targetUrl =
      typeof campaign.url === "string" && campaign.url.trim()
        ? campaign.url.trim()
        : "/dashboard";

    const payload = {
      title: campaign.title,
      body: campaign.body,
      url: targetUrl,
      tag: `broadcast-${campaign.id}`,
      type: campaign.category || "admin_announcement",
    };

    let webSent = 0;
    let webFailed = 0;
    let fcmSent = 0;
    let fcmFailed = 0;

    // Dispatch in manageable concurrency batches (50 devices per batch)
    for (const batch of chunkArray(webSubs, 50)) {
      const res = await sendPushToSubscriptions(batch, payload);
      webSent += res.sent;
      webFailed += res.failed;
    }

    for (const batch of chunkArray(fcmTokens, 50)) {
      const res = await sendFcmToTokens(batch, payload);
      fcmSent += res.sent;
      fcmFailed += res.failed;
    }

    const totalSent = webSent + fcmSent;
    const totalFailed = webFailed + fcmFailed;

    await adminDb
      .from("admin_notification_campaigns")
      .update({
        push_sent_count: totalSent,
        push_failed_count: totalFailed,
      })
      .eq("id", campaign.id);

    return NextResponse.json({
      ok: true,
      sent: totalSent,
      failed: totalFailed,
      webSent,
      fcmSent,
    });
  } catch (err: unknown) {
    console.error("Broadcast push dispatch error:", err);
    return NextResponse.json(
      { ok: false, error: "تعذر إرسال إشعارات الأجهزة للحملة." },
      { status: 500 }
    );
  }
}
