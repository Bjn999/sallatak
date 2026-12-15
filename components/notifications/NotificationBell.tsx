"use client";

import React, { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Bell,
  BellOff,
  BellRing,
  CheckCheck,
  CheckCircle2,
  ExternalLink,
  Gift,
  Loader2,
  Mail,
  Megaphone,
  PlusSquare,
  ReceiptText,
  Send,
  Share,
  ShoppingBag,
  Smartphone,
  Store,
  X,
  XCircle,
} from "lucide-react";
import { useToast } from "@/components/ui/toast";
import {
  isCustomAdminNotificationType,
  isExternalHttpUrl,
  sanitizeActionUrl,
} from "@/lib/broadcasts";
import {
  isIosDevice,
  isStandalonePwa,
  isWebPushSupportedInBrowser,
  urlBase64ToUint8Array,
} from "@/lib/push-client";
import { getErrorMessage } from "@/lib/utils";
import {
  useNotifications,
  type NotificationRow,
  type NotificationType,
} from "@/components/notifications/notifications-context";

type PushBgState =
  | "hidden"
  | "ios_needs_install"
  | "denied"
  | "idle"
  | "subscribed";

function formatRelativeTimeAr(iso: string, nowMs: number): string {
  const ms = new Date(iso).getTime();
  if (Number.isNaN(ms)) return "";
  const diffSec = Math.max(0, Math.floor((nowMs - ms) / 1000));

  if (diffSec < 45) return "الآن";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) {
    if (mins === 1) return "منذ دقيقة";
    if (mins === 2) return "منذ دقيقتين";
    if (mins <= 10) return `منذ ${mins} دقائق`;
    return `منذ ${mins} دقيقة`;
  }
  const hours = Math.floor(mins / 60);
  if (hours < 24) {
    if (hours === 1) return "منذ ساعة";
    if (hours === 2) return "منذ ساعتين";
    if (hours <= 10) return `منذ ${hours} ساعات`;
    return `منذ ${hours} ساعة`;
  }
  const days = Math.floor(hours / 24);
  if (days === 1) return "أمس";
  if (days === 2) return "منذ يومين";
  if (days <= 7) return `منذ ${days} أيام`;

  try {
    return new Intl.DateTimeFormat("ar-YE", {
      month: "short",
      day: "numeric",
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleDateString("ar");
  }
}

function getNotificationMeta(type: NotificationType) {
  switch (type) {
    case "new_order":
      return {
        Icon: ShoppingBag,
        boxClass: "bg-emerald-50 text-emerald-600",
        label: "طلب جديد",
      };
    case "deposit_approved":
      return {
        Icon: CheckCircle2,
        boxClass: "bg-emerald-50 text-emerald-600",
        label: "اعتماد إيداع",
      };
    case "deposit_rejected":
      return {
        Icon: XCircle,
        boxClass: "bg-rose-50 text-rose-600",
        label: "رفض إيداع",
      };
    case "new_deposit":
      return {
        Icon: ReceiptText,
        boxClass: "bg-amber-50 text-amber-600",
        label: "سند إيداع",
      };
    case "new_contact_message":
      return {
        Icon: Mail,
        boxClass: "bg-sky-50 text-sky-600",
        label: "رسالة تواصل",
      };
    case "new_store":
      return {
        Icon: Store,
        boxClass: "bg-violet-50 text-violet-600",
        label: "متجر جديد",
      };
    case "store_featured_granted":
      return {
        Icon: CheckCircle2,
        boxClass: "bg-sky-50 text-sky-600",
        label: "توثيق المتجر",
      };
    case "store_featured_revoked":
      return {
        Icon: XCircle,
        boxClass: "bg-amber-50 text-amber-600",
        label: "إلغاء التوثيق",
      };
    case "addon_granted":
      return {
        Icon: PlusSquare,
        boxClass: "bg-emerald-50 text-emerald-600",
        label: "حزمة إضافية",
      };
    case "addon_revoked":
      return {
        Icon: XCircle,
        boxClass: "bg-rose-50 text-rose-600",
        label: "إلغاء حزمة",
      };
    case "subscription_updated":
      return {
        Icon: CheckCircle2,
        boxClass: "bg-emerald-50 text-emerald-600",
        label: "تحديث الاشتراك",
      };
    case "admin_announcement":
      return {
        Icon: Megaphone,
        boxClass: "bg-sky-50 text-sky-600",
        label: "إعلان من الإدارة",
      };
    case "admin_offer":
      return {
        Icon: Gift,
        boxClass: "bg-emerald-50 text-emerald-600",
        label: "عرض خاص",
      };
    case "admin_alert":
      return {
        Icon: AlertTriangle,
        boxClass: "bg-amber-50 text-amber-600",
        label: "تنبيه إداري",
      };
    default:
      return {
        Icon: Bell,
        boxClass: "bg-slate-100 text-slate-600",
        label: "إشعار",
      };
  }
}

export function NotificationBell() {
  const router = useRouter();
  const toast = useToast();
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  const {
    variant,
    notifications,
    unreadCount,
    loading,
    markingAll,
    refreshNotifications,
    markAsRead,
    markAllAsRead,
  } = useNotifications();

  const [open, setOpen] = useState(false);
  const [selectedNotification, setSelectedNotification] =
    useState<NotificationRow | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // حالة إشعارات الجهاز في الخلفية (PWA Push) داخل نفس قائمة الجرس
  const vapidPublicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "";
  const [pushState, setPushState] = useState<PushBgState>("hidden");
  const [pushBusy, setPushBusy] = useState(false);
  const [pushTesting, setPushTesting] = useState(false);

  // فحص حالة إشعارات الخلفية PWA (اختيارية ومخفية إذا لم تُهيّأ مفاتيح VAPID)
  useEffect(() => {
    let active = true;

    async function checkBgPush(): Promise<PushBgState> {
      if (typeof window === "undefined" || !vapidPublicKey) return "hidden";
      if (isIosDevice() && !isStandalonePwa()) return "ios_needs_install";
      if (!isWebPushSupportedInBrowser()) return "hidden";
      if (Notification.permission === "denied") return "denied";

      try {
        const res = await fetch("/api/push/subscribe", { method: "GET" });
        if (!res.ok) return "hidden";
        const json = (await res.json()) as { configured?: boolean };
        if (json.configured === false) return "hidden";

        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.getSubscription();
        if (sub && Notification.permission === "granted") {
          return "subscribed";
        }
        return "idle";
      } catch {
        return "hidden";
      }
    }

    checkBgPush().then((next) => {
      if (active) setPushState(next);
    });

    return () => {
      active = false;
    };
  }, [vapidPublicKey]);

  // إغلاق القائمة عند النقر خارجها
  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (
        wrapperRef.current &&
        !wrapperRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [open]);

  const handleToggleOpen = () => {
    setNowMs(Date.now());
    setOpen((prev) => {
      const next = !prev;
      if (next) void refreshNotifications();
      return next;
    });
  };

  const handleClickNotification = (item: NotificationRow) => {
    setOpen(false);
    if (!item.is_read) {
      void markAsRead(item.id);
    }
    if (isCustomAdminNotificationType(item.type)) {
      setSelectedNotification(item);
      return;
    }
    router.push(item.url || (variant === "admin" ? "/admin" : "/dashboard"));
  };

  const handleEnablePush = async () => {
    if (pushBusy || !vapidPublicKey) return;
    setPushBusy(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setPushState(permission === "denied" ? "denied" : "idle");
        toast.warning("لم يتم منح إذن إشعارات الجهاز.");
        return;
      }

      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
        });
      }

      const jsonSub = sub.toJSON();
      const res = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          endpoint: jsonSub.endpoint,
          keys: jsonSub.keys,
          userAgent: navigator.userAgent,
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || "تعذر تفعيل إشعارات الجهاز.");
      }

      setPushState("subscribed");
      toast.success("تم تفعيل إشعارات الجهاز في الخلفية بنجاح.");
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, "تعذر تفعيل إشعارات الجهاز."));
    } finally {
      setPushBusy(false);
    }
  };

  const handleDisablePush = async () => {
    if (pushBusy) return;
    setPushBusy(true);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        const endpoint = sub.endpoint;
        await sub.unsubscribe();
        await fetch("/api/push/subscribe", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint }),
        });
      }
      setPushState("idle");
      toast.info("تم إيقاف إشعارات الخلفية على هذا الجهاز.");
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, "تعذر إيقاف إشعارات الجهاز."));
    } finally {
      setPushBusy(false);
    }
  };

  const handleTestPush = async () => {
    if (pushTesting) return;
    setPushTesting(true);
    try {
      const res = await fetch("/api/push/test", { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || "تعذر إرسال الإشعار التجريبي.");
      }
      toast.success("تم إرسال إشعار تجريبي إلى جهازك.");
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, "تعذر إرسال الإشعار التجريبي."));
    } finally {
      setPushTesting(false);
    }
  };

  return (
    <div ref={wrapperRef} className="relative">
      {/* زر الجرس الموحّد للإشعارات */}
      <button
        type="button"
        onClick={handleToggleOpen}
        className={`relative grid h-9 w-9 place-items-center rounded-xl border transition cursor-pointer ${
          open
            ? "border-emerald-300 bg-emerald-50 text-emerald-700"
            : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-emerald-700"
        }`}
        title={
          unreadCount > 0 ? `لديك ${unreadCount} إشعارات غير مقروءة` : "الإشعارات"
        }
        aria-label="الإشعارات"
      >
        <Bell size={17} />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -left-1 grid h-4.5 min-w-4.5 place-items-center rounded-full bg-rose-600 px-1 text-[10px] font-black text-white shadow-xs">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {/* نافذة مركز الإشعارات */}
      {open && (
        <div
          className="fixed left-3 right-3 top-16 z-50 flex max-h-[80vh] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-right shadow-2xl sm:absolute sm:left-0 sm:right-auto sm:top-11 sm:w-[370px]"
          dir="rtl"
        >
          {/* رأس النافذة */}
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-black text-slate-900">الإشعارات</h3>
              {unreadCount > 0 && (
                <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-black text-rose-600">
                  {unreadCount} جديد
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {unreadCount > 0 && (
                <button
                  type="button"
                  disabled={markingAll}
                  onClick={() => void markAllAsRead()}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold text-emerald-700 hover:bg-emerald-50 transition cursor-pointer disabled:opacity-50"
                >
                  <CheckCheck size={13} />
                  <span>قراءة الكل</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
                aria-label="إغلاق"
              >
                <X size={16} />
              </button>
            </div>
          </div>

          {/* قائمة الإشعارات */}
          <div className="thin-scrollbar flex-1 overflow-y-auto divide-y divide-slate-100">
            {loading ? (
              <div className="space-y-2 p-4">
                {[1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-14 animate-pulse rounded-xl bg-slate-50"
                  />
                ))}
              </div>
            ) : notifications.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                <span className="grid h-12 w-12 place-items-center rounded-2xl bg-slate-100 text-slate-400">
                  <Bell size={22} />
                </span>
                <p className="mt-3 text-xs font-black text-slate-700">
                  لا توجد إشعارات حالياً
                </p>
                <p className="mt-1 text-[11px] leading-5 text-slate-400">
                  {variant === "admin"
                    ? "ستظهر هنا تنبيهات سندات الإيداع ورسائل التواصل فور وصولها."
                    : "ستظهر هنا تنبيهات الطلبات الجديدة وتحديثات الاشتراك فور وصولها."}
                </p>
              </div>
            ) : (
              notifications.map((item) => {
                const meta = getNotificationMeta(item.type);
                const Icon = meta.Icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleClickNotification(item)}
                    className={`flex w-full items-start gap-3 px-4 py-3 text-right transition hover:bg-slate-50 cursor-pointer ${
                      !item.is_read ? "bg-emerald-50/40" : "bg-white"
                    }`}
                  >
                    <span
                      className={`mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl ${meta.boxClass}`}
                    >
                      <Icon size={16} />
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <p
                          className={`truncate text-xs ${
                            !item.is_read
                              ? "font-black text-slate-900"
                              : "font-bold text-slate-700"
                          }`}
                        >
                          {item.title}
                        </p>
                        <span className="shrink-0 text-[10px] font-bold text-slate-400">
                          {formatRelativeTimeAr(item.created_at, nowMs)}
                        </span>
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-[11px] leading-5 text-slate-500">
                        {item.body}
                      </p>
                    </div>

                    {!item.is_read && (
                      <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
                    )}
                  </button>
                );
              })
            )}
          </div>

          {/* شريط اختياري مدمج لإشعارات الجهاز في الخلفية (PWA) عند تهيئتها */}
          {pushState !== "hidden" && (
            <div className="border-t border-slate-100 bg-slate-50/80 px-4 py-2.5 text-[11px]">
              {pushState === "idle" && (
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 font-bold text-slate-600">
                    <Smartphone size={13} className="text-emerald-600" />
                    إشعارات الجهاز (في الخلفية)
                  </span>
                  <button
                    type="button"
                    disabled={pushBusy}
                    onClick={() => void handleEnablePush()}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-black text-white hover:bg-emerald-700 disabled:opacity-50 transition cursor-pointer"
                  >
                    {pushBusy ? (
                      <Loader2 size={12} className="animate-spin" />
                    ) : (
                      <BellRing size={12} />
                    )}
                    تفعيل
                  </button>
                </div>
              )}

              {pushState === "subscribed" && (
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 font-bold text-emerald-700">
                    <BellRing size={13} />
                    إشعارات الجهاز مفعّلة
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={pushTesting}
                      onClick={() => void handleTestPush()}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-white px-2 py-1 text-[10px] font-bold text-emerald-700 hover:bg-emerald-50 cursor-pointer disabled:opacity-50"
                    >
                      {pushTesting ? (
                        <Loader2 size={11} className="animate-spin" />
                      ) : (
                        <Send size={11} />
                      )}
                      تجربة
                    </button>
                    <button
                      type="button"
                      disabled={pushBusy}
                      onClick={() => void handleDisablePush()}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-bold text-slate-500 hover:border-rose-200 hover:text-rose-600 cursor-pointer disabled:opacity-50"
                    >
                      <BellOff size={11} />
                      إيقاف
                    </button>
                  </div>
                </div>
              )}

              {pushState === "ios_needs_install" && (
                <p className="flex flex-wrap items-center gap-1 leading-5 text-slate-600">
                  <Share size={12} className="text-sky-600" />
                  <span>لإشعارات الآيفون في الخلفية: اضغط مشاركة ثم</span>
                  <PlusSquare size={12} className="text-emerald-600" />
                  <b>إضافة للشاشة الرئيسية</b>.
                </p>
              )}

              {pushState === "denied" && (
                <p className="font-bold text-rose-600">
                  إشعارات الجهاز محظورة في المتصفح (اسمح بها من إعدادات الموقع).
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {/* نافذة تفاصيل الإشعار الإداري المخصص (لعرض النص كاملاً مع الرابط الاختياري) */}
      {selectedNotification && (() => {
        const detailMeta = getNotificationMeta(selectedNotification.type);
        const DetailIcon = detailMeta.Icon;
        const safeUrl = sanitizeActionUrl(selectedNotification.url);
        const isExternal = safeUrl ? isExternalHttpUrl(safeUrl) : false;

        let formattedExactDate = "";
        try {
          formattedExactDate = new Intl.DateTimeFormat("ar-YE", {
            year: "numeric",
            month: "short",
            day: "numeric",
            hour: "2-digit",
            minute: "2-digit",
          }).format(new Date(selectedNotification.created_at));
        } catch {
          formattedExactDate = selectedNotification.created_at;
        }

        return (
          <div
            className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
            onClick={() => setSelectedNotification(null)}
            dir="rtl"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md overflow-hidden rounded-3xl border border-slate-200 bg-white text-right shadow-2xl"
            >
              <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className={`grid h-10 w-10 shrink-0 place-items-center rounded-2xl ${detailMeta.boxClass}`}
                  >
                    <DetailIcon size={19} />
                  </span>
                  <div className="min-w-0">
                    <span className="inline-block rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-black text-slate-600">
                      {detailMeta.label}
                    </span>
                    <p className="mt-1 text-[11px] font-bold text-slate-400">
                      {formattedExactDate}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedNotification(null)}
                  className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
                  aria-label="إغلاق"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="px-5 py-5 space-y-3">
                <h3 className="text-base font-black text-slate-900 leading-6">
                  {selectedNotification.title}
                </h3>
                <div className="max-h-[45vh] overflow-y-auto rounded-2xl border border-slate-100 bg-slate-50/70 p-4 text-sm font-medium leading-7 text-slate-700 whitespace-pre-line break-words select-text">
                  {selectedNotification.body}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 px-5 py-3.5">
                {safeUrl &&
                  (isExternal ? (
                    <a
                      href={safeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => setSelectedNotification(null)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-black text-white hover:bg-emerald-700 transition"
                    >
                      <span>فتح الرابط</span>
                      <ExternalLink size={14} />
                    </a>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedNotification(null);
                        router.push(safeUrl);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-black text-white hover:bg-emerald-700 transition cursor-pointer"
                    >
                      <span>الانتقال الآن</span>
                    </button>
                  ))}
                <button
                  type="button"
                  onClick={() => setSelectedNotification(null)}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
                >
                  إغلاق
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
