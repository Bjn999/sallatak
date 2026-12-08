"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import { usePathname } from "next/navigation";
import { Download, PlusSquare, Share, Smartphone, X } from "lucide-react";
import { BrandMark } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: "accepted" | "dismissed";
    platform: string;
  }>;
  prompt(): Promise<void>;
}

interface PwaInstallContextValue {
  canInstall: boolean;
  isInstalled: boolean;
  isIosSafari: boolean;
  promptInstall: () => Promise<void>;
}

const PwaInstallContext = createContext<PwaInstallContextValue>({
  canInstall: false,
  isInstalled: false,
  isIosSafari: false,
  promptInstall: async () => {},
});

const DISMISS_STORAGE_KEY = "sallatak_pwa_prompt_dismissed_at";
const DISMISS_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

function isRunningStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    Boolean(nav.standalone)
  );
}

function detectIosSafari(): boolean {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent || "";
  const isIos =
    /iPad|iPhone|iPod/i.test(ua) ||
    (window.navigator.platform === "MacIntel" &&
      window.navigator.maxTouchPoints > 1);
  const isWebkit = /WebKit/i.test(ua);
  const isOtherIosBrowser = /CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua);
  return isIos && isWebkit && !isOtherIosBrowser;
}

function isBannerDismissedRecently(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const raw = window.localStorage.getItem(DISMISS_STORAGE_KEY);
    if (!raw) return false;
    const ts = Number(raw);
    if (!Number.isFinite(ts)) return false;
    return Date.now() - ts < DISMISS_COOLDOWN_MS;
  } catch {
    return false;
  }
}

function markBannerDismissed() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(DISMISS_STORAGE_KEY, String(Date.now()));
  } catch {
    // تجاهل
  }
}

export function PwaProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const toast = useToast();

  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIosSafari, setIsIosSafari] = useState(false);
  const [bannerVisible, setBannerVisible] = useState(false);
  const [iosGuideOpen, setIosGuideOpen] = useState(false);
  const [installing, setInstalling] = useState(false);

  // تسجيل Service Worker واستماع لأحداث تثبيت PWA
  useEffect(() => {
    if (typeof window === "undefined") return;

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/", updateViaCache: "none" })
        .catch(() => {
          // تجاهل أخطاء التسجيل في بيئات غير مدعومة
        });
    }

    const standalone = isRunningStandalone();
    const iosSafari = detectIosSafari();
    const dismissed = isBannerDismissedRecently();

    const initTimer = window.setTimeout(() => {
      if (standalone) {
        setIsInstalled(true);
        return;
      }
      if (iosSafari) {
        setIsIosSafari(true);
        if (!dismissed) {
          setBannerVisible(true);
        }
      }
    }, 1200);

    const handleBeforeInstall = (event: Event) => {
      event.preventDefault();
      const promptEvent = event as BeforeInstallPromptEvent;
      setDeferredPrompt(promptEvent);
      if (!isBannerDismissedRecently()) {
        setBannerVisible(true);
      }
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
      setBannerVisible(false);
      setIosGuideOpen(false);
      toast.success("تم تثبيت تطبيق سلتك على جهازك بنجاح!");
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    window.addEventListener("appinstalled", handleAppInstalled);

    return () => {
      window.clearTimeout(initTimer);
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, [toast]);

  const handleDismissBanner = useCallback(() => {
    setBannerVisible(false);
    markBannerDismissed();
  }, []);

  const promptInstall = useCallback(async () => {
    if (isInstalled) return;

    if (deferredPrompt) {
      setInstalling(true);
      try {
        await deferredPrompt.prompt();
        const { outcome } = await deferredPrompt.userChoice;
        if (outcome === "accepted") {
          setBannerVisible(false);
          setDeferredPrompt(null);
        } else {
          markBannerDismissed();
          setBannerVisible(false);
        }
      } catch {
        // تجاهل إلغاء المستخدم
      } finally {
        setInstalling(false);
      }
      return;
    }

    if (isIosSafari) {
      setIosGuideOpen(true);
    }
  }, [deferredPrompt, isInstalled, isIosSafari]);

  const canInstall = !isInstalled && (Boolean(deferredPrompt) || isIosSafari);

  // تحديد موضع الشريط العائم بذكاء حتى لا يتداخل مع شريط التنقل السفلي أو شريط السلة
  const isDashboardOrAdmin =
    pathname?.startsWith("/dashboard") || pathname?.startsWith("/admin");
  const isStorefront = pathname?.startsWith("/store/");
  const bottomOffsetClass = isDashboardOrAdmin
    ? "bottom-16 lg:bottom-5"
    : isStorefront
    ? "bottom-20 sm:bottom-5"
    : "bottom-4";

  return (
    <PwaInstallContext.Provider
      value={{ canInstall, isInstalled, isIosSafari, promptInstall }}
    >
      {children}

      {/* بطاقة تثبيت التطبيق الخفيفة (تظهر عند توفر التثبيت ولم تُغلق مؤخراً) */}
      {canInstall && bannerVisible && (
        <div
          className={`fixed right-3 left-3 z-40 mx-auto max-w-md sm:right-5 sm:left-auto sm:w-[370px] ${bottomOffsetClass}`}
          dir="rtl"
        >
          <div className="flex items-center gap-3 rounded-2xl border border-emerald-200/90 bg-white/95 p-3 shadow-xl shadow-slate-900/10 backdrop-blur-md">
            <BrandMark
              size={42}
              className="rounded-xl shadow-sm shadow-emerald-600/20"
            />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-black text-slate-900 sm:text-sm">
                ثبّت تطبيق سلتك
              </p>
              <p className="mt-0.5 text-[11px] leading-4 text-slate-500">
                افتحه مباشرة من شاشتك الرئيسية بسرعة وسلاسة مثل التطبيقات.
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                disabled={installing}
                onClick={() => void promptInstall()}
                className="inline-flex h-9 items-center gap-1 rounded-xl bg-emerald-600 px-3 text-xs font-black text-white shadow-xs hover:bg-emerald-700 transition cursor-pointer disabled:opacity-60"
              >
                <Download size={14} />
                <span>{isIosSafari && !deferredPrompt ? "كيف؟" : "تثبيت"}</span>
              </button>
              <button
                type="button"
                onClick={handleDismissBanner}
                className="grid h-8 w-8 place-items-center rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition cursor-pointer"
                aria-label="إخفاء إشعار التثبيت"
              >
                <X size={16} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* دليل التثبيت السريع لأجهزة آيفون / آيباد (iOS Safari) */}
      {iosGuideOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 backdrop-blur-xs p-0 sm:items-center sm:p-4"
          onClick={() => setIosGuideOpen(false)}
          dir="rtl"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl sm:p-6"
          >
            <div className="mb-3 flex justify-center sm:hidden">
              <span className="h-1 w-10 rounded-full bg-slate-200" />
            </div>

            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="grid h-10 w-10 place-items-center rounded-2xl bg-emerald-50 text-emerald-600">
                  <Smartphone size={20} />
                </span>
                <div>
                  <h3 className="text-base font-black text-slate-900">
                    تثبيت سلتك على الآيفون
                  </h3>
                  <p className="text-xs text-slate-500">
                    بخطوتين سريعتين من متصفح Safari
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIosGuideOpen(false)}
                className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
                aria-label="إغلاق"
              >
                <X size={18} />
              </button>
            </div>

            <ol className="mt-5 space-y-3 text-xs leading-6 text-slate-700">
              <li className="flex items-start gap-3 rounded-2xl border border-slate-100 bg-slate-50 p-3">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-xl bg-sky-100 text-sky-700">
                  <Share size={15} />
                </span>
                <span>
                  اضغط على زر <b>المشاركة (Share)</b> في الشريط السفلي لمتصفح
                  Safari.
                </span>
              </li>
              <li className="flex items-start gap-3 rounded-2xl border border-slate-100 bg-slate-50 p-3">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-xl bg-emerald-100 text-emerald-700">
                  <PlusSquare size={15} />
                </span>
                <span>
                  مرّر للأسفل واختر{" "}
                  <b>«إضافة إلى الشاشة الرئيسية» (Add to Home Screen)</b> ثم
                  اضغط <b>إضافة</b>.
                </span>
              </li>
            </ol>

            <Button
              type="button"
              onClick={() => setIosGuideOpen(false)}
              className="mt-5 w-full"
            >
              فهمت، شكراً
            </Button>
          </div>
        </div>
      )}
    </PwaInstallContext.Provider>
  );
}

export function usePwaInstall(): PwaInstallContextValue {
  return useContext(PwaInstallContext);
}
