"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useToast } from "@/components/ui/toast";
import { AUTH_SESSION_EXPIRED_EVENT } from "@/lib/utils";

let intentionalSignOutUntil = 0;

export function markIntentionalSignOut() {
  intentionalSignOutUntil = Date.now() + 8000;
}

function isIntentionalSignOut() {
  return Date.now() < intentionalSignOutUntil;
}

/**
 * مراقب خفيف لصلاحية الجلسة داخل لوحة التاجر ولوحة الإدارة:
 * - يكتشف فوراً انتهاء الجلسة أو تسجيل الخروج أو تغيّر الحساب من تبويب آخر.
 * - يتحقق عند حدوث أي خطأ 401/403/RLS مما إذا كانت الجلسة قد انتهت فعلاً.
 * - يحوّل المستخدم تلقائياً إلى /login برسالة واضحة بدلاً من ظهور أخطاء تقنية غريبة.
 */
export function AuthSessionGuard({
  expectedUserId,
}: {
  expectedUserId: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const toastRef = useRef(toast);
  const redirectedRef = useRef(false);
  const lastCheckAtRef = useRef(0);
  const checkingRef = useRef(false);

  useEffect(() => {
    toastRef.current = toast;
  }, [toast]);

  useEffect(() => {
    if (!expectedUserId) return;
    let active = true;
    const db = createClient();

    const redirectExpired = () => {
      if (!active || redirectedRef.current || isIntentionalSignOut()) return;
      redirectedRef.current = true;
      toastRef.current.warning(
        "انتهت صلاحية جلستك. جاري تحويلك لتسجيل الدخول..."
      );
      router.replace("/login?reason=session_expired");
    };

    const verifySession = async (options: {
      forceServerCheck?: boolean;
      cooldownMs?: number;
    }) => {
      if (!active || redirectedRef.current || isIntentionalSignOut()) return;
      if (checkingRef.current) return;

      const cooldown = options.cooldownMs ?? 0;
      if (cooldown > 0 && Date.now() - lastCheckAtRef.current < cooldown) {
        return;
      }

      checkingRef.current = true;
      lastCheckAtRef.current = Date.now();

      try {
        // فحص محلي أولاً (يجدد التوكن تلقائياً فقط إن اقترب من الانتهاء)
        const {
          data: { session },
          error: sessionErr,
        } = await db.auth.getSession();

        if (!active) return;

        if (
          sessionErr ||
          !session?.user ||
          session.user.id !== expectedUserId
        ) {
          redirectExpired();
          return;
        }

        // عند الاشتباه بانتهاء الجلسة من خطأ 401/403/RLS نتحقق من الخادم مباشرة
        if (options.forceServerCheck) {
          const {
            data: { user },
            error: userErr,
          } = await db.auth.getUser();

          if (!active) return;

          if (userErr || !user || user.id !== expectedUserId) {
            redirectExpired();
          }
        }
      } catch {
        // تجاهل أخطاء الشبكة المؤقتة حتى لا نطرد المستخدم عند انقطاع الإنترنت
      } finally {
        checkingRef.current = false;
      }
    };

    // 1) الاستماع لتغيّر حالة المصادقة (تسجيل خروج / انتهاء جلسة / تبديل حساب)
    const {
      data: { subscription },
    } = db.auth.onAuthStateChange((event, session) => {
      if (!active || redirectedRef.current || isIntentionalSignOut()) return;

      if (event === "SIGNED_OUT") {
        redirectExpired();
        return;
      }

      if (session?.user?.id && session.user.id !== expectedUserId) {
        redirectExpired();
      }
    });

    // 2) التحقق عند وصول خطأ 401 / 403 / RLS من أي عملية داخل اللوحة
    const handleSuspectedExpiry = () => {
      void verifySession({ forceServerCheck: true, cooldownMs: 3000 });
    };

    // 3) فحص محلي خفيف عند العودة من تبويب كان في الخلفية لفترة (≥ 30 ثانية)
    const handleVisibilityChange = () => {
      if (document.visibilityState !== "visible") return;
      void verifySession({ forceServerCheck: false, cooldownMs: 30000 });
    };

    window.addEventListener(AUTH_SESSION_EXPIRED_EVENT, handleSuspectedExpiry);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      active = false;
      subscription.unsubscribe();
      window.removeEventListener(
        AUTH_SESSION_EXPIRED_EVENT,
        handleSuspectedExpiry
      );
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [expectedUserId, router]);

  return null;
}
