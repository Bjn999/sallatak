"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Ban,
  BarChart3,
  Check,
  ClipboardList,
  Clock,
  Copy,
  Download,
  ExternalLink,
  LogOut,
  Package,
  Settings,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { useToast } from "@/components/ui/toast";
import { createClient } from "@/lib/supabase/client";
import { useMerchantStore } from "@/components/dashboard/store-context";
import { UpgradePlanModal } from "@/components/dashboard/UpgradePlanModal";
import { PlatformAnnouncementBar } from "@/components/dashboard/PlatformAnnouncementBar";
import { usePwaInstall } from "@/components/pwa/PwaProvider";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import { markIntentionalSignOut } from "@/components/auth/AuthSessionGuard";
import { formatSubscriptionPlanLabel } from "@/lib/store-utils";

const navigation = [
  ["/dashboard", "الرئيسية", BarChart3],
  ["/dashboard/products", "المخزون", Package],
  ["/dashboard/orders", "الطلبات", ClipboardList],
  ["/dashboard/customers", "العملاء", Users],
  ["/dashboard/settings", "الإعدادات", Settings],
] as const;

export function AppShell({
  children,
  active,
}: {
  children: React.ReactNode;
  active: string;
}) {
  const toast = useToast();
  const { user, store, refreshStore, newOrdersCount } = useMerchantStore();
  const { canInstall, promptInstall } = usePwaInstall();
  const [copied, setCopied] = useState(false);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [trialBarDismissed, setTrialBarDismissed] = useState(false);

  const initials = store.name ? store.name.trim().charAt(0) : "د";
  const storePath = `/store/${store.slug}`;

  const handleCopyStoreLink = async () => {
    try {
      const fullUrl = `${window.location.origin}${storePath}`;
      await navigator.clipboard.writeText(fullUrl);
      setCopied(true);
      toast.success("تم نسخ رابط المتجر.");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // تجاهل خطأ الحافظة
    }
  };

  const handleLogout = async () => {
    markIntentionalSignOut();
    const supabase = createClient();
    await supabase.auth.signOut();
    // انتقال كامل لمسح كاش Next.js Router Cache وبيانات المتجر السابق نهائياً
    window.location.replace("/login");
  };

  return (
    <main className="min-h-screen bg-slate-50" dir="rtl">
      <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-slate-100 bg-white px-4 md:px-9">
        <Link href="/dashboard" aria-label="سلتك - لوحة التحكم">
          <BrandLogo size="sm" />
        </Link>

        <div className="flex items-center gap-2 sm:gap-3 text-sm font-bold text-slate-600">
          <NotificationBell />

          {canInstall && (
            <button
              type="button"
              onClick={() => void promptInstall()}
              className="flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50/80 px-2.5 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-100 transition lg:hidden cursor-pointer"
              title="تثبيت التطبيق"
            >
              <Download size={14} />
              <span className="hidden sm:inline">تثبيت التطبيق</span>
            </button>
          )}

          <Link
            href="/download"
            className="flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50/70 px-2.5 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-100 transition"
            title="تحميل تطبيق سلتك للأندرويد"
          >
            <Download size={14} />
            <span className="hidden sm:inline">تطبيق الأندرويد</span>
          </Link>

          <button
            type="button"
            onClick={handleCopyStoreLink}
            className="hidden items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 transition sm:flex cursor-pointer"
            title="نسخ رابط المتجر"
          >
            {copied ? (
              <>
                <Check size={14} className="text-emerald-600" />
                <span className="text-emerald-700">تم النسخ</span>
              </>
            ) : (
              <>
                <Copy size={14} />
                <span>نسخ الرابط</span>
              </>
            )}
          </button>

          <Link
            href={storePath}
            target="_blank"
            className="flex items-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-100 transition"
          >
            <ExternalLink size={14} />
            <span className="hidden sm:inline">زيارة المتجر</span>
          </Link>

          <div className="hidden items-center gap-2 md:flex">
            <span className="max-w-36 truncate text-slate-700">{store.name}</span>
            {store.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={store.logoUrl}
                alt={store.name}
                className="h-9 w-9 rounded-full object-cover ring-1 ring-slate-200 bg-white"
              />
            ) : (
              <span className="grid h-9 w-9 place-items-center rounded-full bg-emerald-100 font-black text-emerald-700">
                {initials}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={handleLogout}
            className="flex items-center gap-1.5 rounded-xl border border-slate-100 px-3 py-1.5 text-xs text-slate-500 hover:border-rose-100 hover:bg-rose-50 hover:text-rose-600 transition cursor-pointer"
            title="تسجيل الخروج"
          >
            <LogOut size={15} />
            <span className="hidden sm:inline">خروج</span>
          </button>
        </div>
      </header>

      <PlatformAnnouncementBar />

      {store.status !== "active" && (
        <div className="border-b border-rose-200 bg-rose-50 px-5 py-3 text-xs font-bold text-rose-900 md:px-9">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-2 leading-5">
              <Ban size={16} className="shrink-0 text-rose-600" />
              <span>
                {store.status === "suspended"
                  ? "تم إيقاف متجرك مؤقتاً من قِبل إدارة النظام، وصفحة المتجر مخفية حالياً عن العملاء."
                  : "متجرك غير نشط حالياً وصفحته مخفية عن العملاء."}
                {store.statusReason ? ` السبب: ${store.statusReason}` : ""}
              </span>
            </span>
            <Link
              href="/#contact"
              className="rounded-lg bg-rose-600 px-3 py-1.5 text-white hover:bg-rose-700 transition"
            >
              تواصل مع الإدارة
            </Link>
          </div>
        </div>
      )}

      {/* تذكير هادئ وقابل للإغلاق فقط في آخر 7 أيام من التجربة المجانية (غير مزعج طوال الشهر) */}
      {store.isTrialActive &&
        store.trialDaysRemaining !== null &&
        store.trialDaysRemaining <= 7 &&
        !trialBarDismissed && (
          <div className="relative border-b border-amber-200/80 bg-amber-50/80 px-5 py-2.5 pl-10 text-xs font-bold text-amber-900 md:px-9 md:pl-12">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-2">
                <Clock size={15} className="shrink-0 text-amber-600" />
                تنتهي تجربتك الاحترافية خلال{" "}
                <b>
                  {store.trialDaysRemaining === 1
                    ? "يوم واحد"
                    : store.trialDaysRemaining === 2
                    ? "يومين"
                    : `${store.trialDaysRemaining} أيام`}
                </b>
                . بعدها يعود متجرك تلقائياً للباقة المجانية دون حذف أي بيانات.
              </span>
              <button
                type="button"
                onClick={() => setUpgradeOpen(true)}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-3 py-1 text-[11px] font-black text-white hover:bg-amber-700 transition cursor-pointer"
              >
                <Sparkles size={12} />
                الترقية الآن
              </button>
            </div>
            <button
              type="button"
              onClick={() => setTrialBarDismissed(true)}
              className="absolute left-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-amber-700/70 hover:bg-amber-100 hover:text-amber-900 transition cursor-pointer"
              aria-label="إخفاء التذكير"
            >
              <X size={14} />
            </button>
          </div>
        )}

      {store.isExpired && (
        <div className="border-b border-amber-200 bg-amber-50 px-5 py-3 text-xs font-bold text-amber-900 md:px-9">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <AlertTriangle size={16} className="shrink-0 text-amber-600" />
              انتهت صلاحية اشتراكك السنوي. تم تقييد إضافة وتعديل وحذف المنتجات وإخفاء المنتجات ما بعد الـ {store.baseMaxProducts} منتجاً الأساسية حتى يتم التجديد.
            </span>
            <button
              type="button"
              onClick={() => setUpgradeOpen(true)}
              className="rounded-lg bg-amber-600 px-3 py-1.5 text-white hover:bg-amber-700 transition cursor-pointer"
            >
              تجديد الاشتراك الآن
            </button>
          </div>
        </div>
      )}

      <div className="flex min-h-[calc(100vh-64px)] w-full">
        <aside className="hidden sticky top-16 h-[calc(100vh-64px)] w-64 shrink-0 flex-col justify-between overflow-y-auto border-l border-slate-100 bg-white p-4 lg:flex">
          <div>
            <nav className="space-y-1">
              {navigation.map(([href, label, Icon]) => {
                const isOrders = href === "/dashboard/orders";
                return (
                  <Link
                    key={href}
                    href={href}
                    className={`flex items-center justify-between gap-3 rounded-xl px-4 py-3 text-sm font-bold transition ${
                      active === href
                        ? "bg-emerald-50 text-emerald-700"
                        : "text-slate-500 hover:bg-slate-50"
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon size={18} />
                      {label}
                    </span>
                    {isOrders && newOrdersCount > 0 && (
                      <span className="grid h-5 min-w-5 place-items-center rounded-full bg-rose-600 px-1.5 text-[10px] font-black text-white">
                        {newOrdersCount > 99 ? "99+" : newOrdersCount}
                      </span>
                    )}
                  </Link>
                );
              })}
            </nav>

            <div className="mt-8 rounded-2xl border border-slate-100 bg-slate-50 p-4 text-xs">
              <p className="font-black text-slate-800">
                {formatSubscriptionPlanLabel({
                  planCode: store.planCode,
                  planName: store.planName,
                  subscriptionStatus: store.subscriptionStatus,
                  isTrialActive: store.isTrialActive,
                  isExpired: store.isExpired,
                })}
              </p>
              {store.isTrialActive && store.trialDaysRemaining !== null && (
                <p className="mt-1 font-bold text-emerald-700">
                  متبقي {store.trialDaysRemaining}{" "}
                  {store.trialDaysRemaining === 1
                    ? "يوم"
                    : store.trialDaysRemaining <= 10
                    ? "أيام"
                    : "يوماً"}
                </p>
              )}
              <p className="mt-1 text-slate-500">
                الحد الحالي: <b>{store.effectiveProductLimit} منتج</b>
              </p>
              <Link
                href="/dashboard/settings?tab=subscription"
                className="mt-3 inline-block font-bold text-emerald-600 hover:underline"
              >
                إدارة الاشتراك ←
              </Link>
            </div>

            {canInstall && (
              <button
                type="button"
                onClick={() => void promptInstall()}
                className="mt-3 flex w-full items-center justify-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50/70 px-3 py-2.5 text-xs font-black text-emerald-700 hover:bg-emerald-100 transition cursor-pointer"
              >
                <Download size={15} />
                تثبيت التطبيق على جهازك
              </button>
            )}
          </div>

          <p className="mt-6 border-t border-slate-100 pt-3 text-center text-[11px] font-normal tracking-wide text-slate-400">
            سلتك · الإصدار 1.0
          </p>
        </aside>

        <section className="min-w-0 flex-1">{children}</section>
      </div>

      <nav className="fixed bottom-0 right-0 left-0 z-20 flex justify-around border-t border-slate-100 bg-white p-2 lg:hidden">
        {navigation.map(([href, label, Icon]) => {
          const isOrders = href === "/dashboard/orders";
          return (
            <Link
              key={href}
              href={href}
              className={`relative grid place-items-center gap-1 px-2 py-1 text-[10px] font-bold ${
                active === href ? "text-emerald-600" : "text-slate-400"
              }`}
            >
              <span className="relative">
                <Icon size={18} />
                {isOrders && newOrdersCount > 0 && (
                  <span className="absolute -top-1.5 -left-2.5 grid h-4 min-w-4 place-items-center rounded-full bg-rose-600 px-1 text-[9px] font-black text-white">
                    {newOrdersCount > 99 ? "99+" : newOrdersCount}
                  </span>
                )}
              </span>
              {label}
            </Link>
          );
        })}
      </nav>
      <UpgradePlanModal
        isOpen={upgradeOpen}
        onClose={() => setUpgradeOpen(false)}
        userId={user.id}
        storeId={store.id}
        storeName={store.name}
        isRenewal={store.isExpired}
        currentPlanCode={store.planCode}
        currentSubscriptionStatus={store.subscriptionStatus}
        currentSubscriptionExpiresAt={store.subscriptionExpiresAt}
        defaultSenderName={user.fullName}
        defaultSenderPhone={store.whatsapp}
        onGiftRedeemed={() => refreshStore()}
      />
    </main>
  );
}
