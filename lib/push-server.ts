import webpush from "web-push";
import { createAdminClient } from "@/lib/supabase/admin";

export interface PushSubscriptionRow {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface WebPushMessage {
  title: string;
  body: string;
  url: string;
  tag?: string;
  icon?: string;
}

let vapidInitialized = false;

export function isWebPushServerConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY &&
      process.env.VAPID_PRIVATE_KEY &&
      process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.SUPABASE_SERVICE_ROLE_KEY
  );
}

function ensureVapidConfigured(): boolean {
  if (vapidInitialized) return true;
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT || "mailto:support@sallatak.com";

  if (!publicKey || !privateKey) {
    return false;
  }

  webpush.setVapidDetails(subject, publicKey, privateKey);
  vapidInitialized = true;
  return true;
}

export async function sendPushToSubscriptions(
  subscriptions: PushSubscriptionRow[],
  message: WebPushMessage
): Promise<{ sent: number; failed: number; removed: number }> {
  if (!subscriptions.length || !ensureVapidConfigured()) {
    return { sent: 0, failed: 0, removed: 0 };
  }

  const payloadStr = JSON.stringify({
    title: message.title,
    body: message.body,
    url: message.url,
    tag: message.tag || "sallatak-alert",
    icon: message.icon || "/brand-logos/icon-png/sallatak-icon-192x192.png",
  });

  let sent = 0;
  let failed = 0;
  const staleIds: string[] = [];

  await Promise.allSettled(
    subscriptions.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: {
              p256dh: sub.p256dh,
              auth: sub.auth,
            },
          },
          payloadStr,
          { TTL: 60 * 60 * 12 } // صالح لمدة 12 ساعة إذا كان الهاتف غير متصل مؤقتاً
        );
        sent += 1;
      } catch (err: unknown) {
        failed += 1;
        const statusCode =
          typeof err === "object" && err !== null && "statusCode" in err
            ? Number((err as { statusCode?: unknown }).statusCode)
            : 0;
        if (statusCode === 404 || statusCode === 410) {
          staleIds.push(sub.id);
        }
      }
    })
  );

  // تنظيف الاشتراكات المنتهية أو الملغاة تلقائياً
  if (staleIds.length > 0) {
    const adminDb = createAdminClient();
    if (adminDb) {
      await adminDb
        .from("push_subscriptions")
        .delete()
        .in("id", staleIds);
    }
  }

  return { sent, failed, removed: staleIds.length };
}
