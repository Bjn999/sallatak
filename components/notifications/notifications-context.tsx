"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";
import { useToast } from "@/components/ui/toast";

export type NotificationType =
  | "new_order"
  | "deposit_approved"
  | "deposit_rejected"
  | "new_deposit"
  | "new_contact_message"
  | "new_store"
  | "store_featured_granted"
  | "store_featured_revoked"
  | "addon_granted"
  | "addon_revoked"
  | "subscription_updated"
  | "admin_announcement"
  | "admin_offer"
  | "admin_alert";

export interface NotificationRow {
  id: string;
  user_id: string;
  type: NotificationType;
  title: string;
  body: string;
  url: string;
  is_read: boolean;
  created_at: string;
}

export interface NotificationsContextValue {
  variant: "merchant" | "admin";
  notifications: NotificationRow[];
  unreadCount: number;
  loading: boolean;
  markingAll: boolean;
  refreshNotifications: () => Promise<void>;
  markAsRead: (id: string) => Promise<void>;
  markAllAsRead: () => Promise<void>;
}

const NotificationsContext = createContext<NotificationsContextValue | null>(
  null
);

let globalChannelSeq = 0;

function playNotificationChime() {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const notes = [
      { freq: 659.25, start: 0, duration: 0.14 }, // E5
      { freq: 880.0, start: 0.13, duration: 0.24 }, // A5
    ];

    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(note.freq, now + note.start);
      gain.gain.setValueAtTime(0.001, now + note.start);
      gain.gain.exponentialRampToValueAtTime(0.14, now + note.start + 0.02);
      gain.gain.exponentialRampToValueAtTime(
        0.001,
        now + note.start + note.duration
      );
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + note.start);
      osc.stop(now + note.start + note.duration + 0.02);
    }

    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 600);
  } catch {
    // تجاهل قيود التشغيل التلقائي للصوت في المتصفح
  }
}

export function NotificationsProvider({
  userId,
  variant,
  onNewNotification,
  children,
}: {
  userId: string;
  variant: "merchant" | "admin";
  onNewNotification?: (row: NotificationRow) => void;
  children: React.ReactNode;
}) {
  const toast = useToast();
  const toastRef = useRef(toast);
  const onNewRef = useRef(onNewNotification);

  const [notifications, setNotifications] = useState<NotificationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [markingAll, setMarkingAll] = useState(false);

  const knownIdsRef = useRef<Set<string>>(new Set());
  const hasInitialLoadRef = useRef(false);
  const pendingReadIdsRef = useRef<Set<string>>(new Set());
  const syncInFlightRef = useRef(false);
  const lastSyncAtRef = useRef<number>(0);

  useEffect(() => {
    toastRef.current = toast;
  }, [toast]);

  useEffect(() => {
    onNewRef.current = onNewNotification;
  }, [onNewNotification]);

  const announceIncoming = useCallback((rows: NotificationRow[]) => {
    if (rows.length === 0) return;

    playNotificationChime();

    // عرض إشعار Toast لأحدث عنصر (أو كل عنصر إذا كان واحداً)
    const latest = rows[0];
    if (latest.type === "deposit_rejected" || latest.type === "admin_alert") {
      toastRef.current.warning(`${latest.title} — ${latest.body}`);
    } else if (latest.type === "admin_announcement") {
      toastRef.current.info(`${latest.title} — ${latest.body}`);
    } else {
      toastRef.current.success(`${latest.title} — ${latest.body}`);
    }

    for (const row of rows) {
      onNewRef.current?.(row);
    }
  }, []);

  const syncNotifications = useCallback(
    async (options?: { announceNew?: boolean }) => {
      if (!userId || syncInFlightRef.current) return;
      syncInFlightRef.current = true;

      try {
        const db = createClient();
        const { data, error } = await db
          .from("notifications")
          .select("id, user_id, type, title, body, url, is_read, created_at")
          .eq("user_id", userId)
          .order("created_at", { ascending: false })
          .limit(30);

        if (error || !Array.isArray(data)) return;

        const rows = (data as NotificationRow[]).map((row) =>
          pendingReadIdsRef.current.has(row.id) ? { ...row, is_read: true } : row
        );

        const newlyArrivedUnread: NotificationRow[] = [];

        if (!hasInitialLoadRef.current) {
          for (const row of rows) {
            knownIdsRef.current.add(row.id);
          }
          hasInitialLoadRef.current = true;
        } else {
          for (const row of rows) {
            if (!knownIdsRef.current.has(row.id)) {
              knownIdsRef.current.add(row.id);
              if (!row.is_read) {
                newlyArrivedUnread.push(row);
              }
            }
          }
        }

        setNotifications(rows);
        lastSyncAtRef.current = Date.now();

        if (options?.announceNew && newlyArrivedUnread.length > 0) {
          announceIncoming(newlyArrivedUnread);
        }
      } catch {
        // تجاهل الأخطاء المؤقتة في الشبكة
      } finally {
        syncInFlightRef.current = false;
        setLoading(false);
      }
    },
    [userId, announceIncoming]
  );

  // الاشتراك الفوري عبر Supabase Realtime (0 طلبات دورية طالما الاتصال سليم)
  useEffect(() => {
    if (!userId) return;
    let active = true;
    const db = createClient();
    let channel: RealtimeChannel | null = null;
    let fallbackTimer: number | null = null;
    let hadDisconnect = false;

    const stopFallbackPolling = () => {
      if (fallbackTimer !== null) {
        window.clearInterval(fallbackTimer);
        fallbackTimer = null;
      }
    };

    const startFallbackPolling = () => {
      if (!active || fallbackTimer !== null) return;
      fallbackTimer = window.setInterval(() => {
        if (
          typeof document === "undefined" ||
          document.visibilityState === "visible"
        ) {
          void syncNotifications({ announceNew: true });
        }
      }, 30000);
    };

    // 1) التحميل الأولي مرة واحدة عند الدخول للوحة
    void syncNotifications({ announceNew: false });

    // 2) تهيئة توثيق Realtime بشكل صريح قبل الاشتراك لتفادي إسقاط أحداث RLS
    const startRealtime = async () => {
      try {
        const {
          data: { session },
        } = await db.auth.getSession();
        if (!active) return;

        if (session?.access_token) {
          db.realtime.setAuth(session.access_token);
        }
      } catch {
        // نكمل المحاولة حتى لو فشل جلب الجلسة مؤقتاً
      }

      if (!active) return;

      const uniqueName = `user-notifications-${userId}-${++globalChannelSeq}`;
      channel = db
        .channel(uniqueName)
        .on(
          "postgres_changes",
          {
            event: "INSERT",
            schema: "public",
            table: "notifications",
            filter: `user_id=eq.${userId}`,
          },
          (payload) => {
            if (!active) return;
            const row = payload.new as NotificationRow | null;
            if (!row?.id) return;

            const isBrandNew = !knownIdsRef.current.has(row.id);
            knownIdsRef.current.add(row.id);

            setNotifications((prev) => {
              if (prev.some((n) => n.id === row.id)) return prev;
              return [row, ...prev].slice(0, 30);
            });

            if (isBrandNew) {
              announceIncoming([row]);
            }
          }
        )
        .on(
          "postgres_changes",
          {
            event: "UPDATE",
            schema: "public",
            table: "notifications",
            filter: `user_id=eq.${userId}`,
          },
          (payload) => {
            if (!active) return;
            const updated = payload.new as NotificationRow | null;
            if (!updated?.id) return;
            setNotifications((prev) =>
              prev.map((n) => (n.id === updated.id ? { ...n, ...updated } : n))
            );
          }
        )
        .subscribe((status) => {
          if (!active) return;
          if (status === "SUBSCRIBED") {
            stopFallbackPolling();
            if (hadDisconnect) {
              hadDisconnect = false;
              void syncNotifications({ announceNew: true });
            }
          } else if (
            status === "CHANNEL_ERROR" ||
            status === "TIMED_OUT" ||
            status === "CLOSED"
          ) {
            hadDisconnect = true;
            startFallbackPolling();
          }
        });
    };

    void startRealtime();

    // 3) تحديث رمز المصادقة للـ Realtime تلقائياً عند تجديد الجلسة
    const {
      data: { subscription: authSubscription },
    } = db.auth.onAuthStateChange((_event, session) => {
      if (session?.access_token) {
        db.realtime.setAuth(session.access_token);
      }
    });

    // 4) مزامنة خفيفة فقط عند العودة من تبويب مخفي (بحد أدنى 20 ثانية) أو عودة الإنترنت
    const handleVisibilityChange = () => {
      if (!active || document.visibilityState !== "visible") return;
      if (Date.now() - lastSyncAtRef.current < 20000) return;
      void syncNotifications({ announceNew: true });
    };

    const handleOnline = () => {
      if (!active) return;
      void syncNotifications({ announceNew: true });
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("online", handleOnline);

    return () => {
      active = false;
      stopFallbackPolling();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("online", handleOnline);
      authSubscription.unsubscribe();
      if (channel) {
        void db.removeChannel(channel);
      }
    };
  }, [userId, syncNotifications, announceIncoming]);

  const refreshNotifications = useCallback(async () => {
    await syncNotifications({ announceNew: false });
  }, [syncNotifications]);

  const markAsRead = useCallback(
    async (id: string) => {
      if (!userId || !id) return;

      pendingReadIdsRef.current.add(id);
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, is_read: true } : n))
      );

      try {
        const db = createClient();
        const { error } = await db
          .from("notifications")
          .update({ is_read: true })
          .eq("id", id)
          .eq("user_id", userId);

        if (error) {
          setNotifications((prev) =>
            prev.map((n) => (n.id === id ? { ...n, is_read: false } : n))
          );
        }
      } finally {
        pendingReadIdsRef.current.delete(id);
      }
    },
    [userId]
  );

  const markAllAsRead = useCallback(async () => {
    if (!userId || markingAll) return;

    const unreadIds = notifications.filter((n) => !n.is_read).map((n) => n.id);
    if (unreadIds.length === 0) return;

    setMarkingAll(true);
    for (const id of unreadIds) {
      pendingReadIdsRef.current.add(id);
    }
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));

    try {
      const db = createClient();
      await db
        .from("notifications")
        .update({ is_read: true })
        .eq("user_id", userId)
        .eq("is_read", false);
    } finally {
      for (const id of unreadIds) {
        pendingReadIdsRef.current.delete(id);
      }
      setMarkingAll(false);
    }
  }, [userId, markingAll, notifications]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.is_read).length,
    [notifications]
  );

  const value = useMemo<NotificationsContextValue>(
    () => ({
      variant,
      notifications,
      unreadCount,
      loading,
      markingAll,
      refreshNotifications,
      markAsRead,
      markAllAsRead,
    }),
    [
      variant,
      notifications,
      unreadCount,
      loading,
      markingAll,
      refreshNotifications,
      markAsRead,
      markAllAsRead,
    ]
  );

  return (
    <NotificationsContext.Provider value={value}>
      {children}
    </NotificationsContext.Provider>
  );
}

export function useNotifications(): NotificationsContextValue {
  const ctx = useContext(NotificationsContext);
  if (!ctx) {
    throw new Error(
      "useNotifications must be used inside NotificationsProvider"
    );
  }
  return ctx;
}
