export type PushEventPayload =
  | { event: "new_order"; orderId: string }
  | { event: "new_deposit"; depositId: string }
  | { event: "deposit_reviewed"; depositId: string }
  | { event: "new_contact_message"; messageId: string }
  | { event: "new_store"; storeId: string }
  | {
      event: "admin_store_action";
      storeId: string;
      actionType:
        | "store_featured_granted"
        | "store_featured_revoked"
        | "addon_granted"
        | "addon_revoked"
        | "subscription_updated";
      slotsAdded?: number;
      planCode?: string;
      featuredUntil?: string | null;
    };

export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function isWebPushSupportedInBrowser(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

export function isIosDevice(): boolean {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent || "";
  return (
    /iPad|iPhone|iPod/i.test(ua) ||
    (window.navigator.platform === "MacIntel" &&
      window.navigator.maxTouchPoints > 1)
  );
}

export function isStandalonePwa(): boolean {
  if (typeof window === "undefined") return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    Boolean(nav.standalone)
  );
}

/**
 * Fire-and-forget client trigger to notify server push route after a real DB mutation.
 * Never throws or blocks the primary user action.
 */
export function triggerPushNotification(payload: PushEventPayload): void {
  if (typeof window === "undefined") return;
  try {
    void fetch("/api/push/notify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // تجاهل أي خطأ شبكي ثانوي
  }
}
