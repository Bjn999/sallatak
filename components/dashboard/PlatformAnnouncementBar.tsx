"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Clock,
  ExternalLink,
  Gift,
  Megaphone,
  Sparkles,
  X,
} from "lucide-react";
import { useMerchantStore } from "@/components/dashboard/store-context";
import {
  ANNOUNCEMENT_STYLE_META,
  isExternalHttpUrl,
  sanitizeActionUrl,
  type PlatformAnnouncementStyle,
} from "@/lib/broadcasts";
import {
  formatAnnouncementCountdown,
  getAnnouncementState,
} from "@/lib/store-utils";

function renderStyleIcon(style: PlatformAnnouncementStyle) {
  switch (style) {
    case "offer":
      return <Gift size={15} className="shrink-0" />;
    case "feature":
      return <Sparkles size={15} className="shrink-0" />;
    case "warning":
      return <AlertTriangle size={15} className="shrink-0" />;
    default:
      return <Megaphone size={15} className="shrink-0" />;
  }
}

export function PlatformAnnouncementBar() {
  const { store, activeAnnouncement, dismissPlatformAnnouncement } =
    useMerchantStore();
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [dismissing, setDismissing] = useState(false);

  const hasTimer = Boolean(
    activeAnnouncement &&
      (activeAnnouncement.show_countdown || activeAnnouncement.ends_at)
  );

  useEffect(() => {
    if (!hasTimer) return;
    const intervalMs = activeAnnouncement?.show_countdown ? 1000 : 30000;
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [hasTimer, activeAnnouncement?.show_countdown]);

  // لا نزاحم الشاشة إذا كان المتجر موقوفاً/غير نشط (التنبيه الحرج له الأولوية)
  if (store.status !== "active" || !activeAnnouncement) {
    return null;
  }

  const scheduleState = getAnnouncementState(
    {
      enabled: true,
      text: activeAnnouncement.message,
      startsAt: activeAnnouncement.starts_at,
      endsAt: activeAnnouncement.ends_at,
    },
    nowMs
  );

  if (!scheduleState.isVisible) {
    return null;
  }

  const styleMeta =
    ANNOUNCEMENT_STYLE_META[activeAnnouncement.style] ||
    ANNOUNCEMENT_STYLE_META.offer;
  const safeUrl = sanitizeActionUrl(activeAnnouncement.cta_url);
  const hasCta = Boolean(activeAnnouncement.cta_label.trim() && safeUrl);
  const external = hasCta && isExternalHttpUrl(safeUrl);

  const handleDismiss = async () => {
    if (dismissing) return;
    setDismissing(true);
    try {
      await dismissPlatformAnnouncement(activeAnnouncement.id);
    } finally {
      setDismissing(false);
    }
  };

  return (
    <div
      className={`relative px-4 py-2.5 text-xs font-bold md:px-9 ${
        activeAnnouncement.is_dismissible ? "pl-10 md:pl-12" : ""
      } ${styleMeta.barClass}`}
      role="region"
      aria-label="إعلان من إدارة سلتك"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 leading-5">
          <span className="inline-flex items-center gap-1.5 shrink-0">
            {renderStyleIcon(activeAnnouncement.style)}
            {activeAnnouncement.title ? (
              <span
                className={`rounded-md px-2 py-0.5 text-[10px] font-black ${styleMeta.badgeClass}`}
              >
                {activeAnnouncement.title}
              </span>
            ) : null}
          </span>

          <span className="min-w-0 break-words leading-5">
            {activeAnnouncement.message}
          </span>

          {activeAnnouncement.show_countdown &&
            scheduleState.remainingMs !== null &&
            scheduleState.remainingMs > 0 && (
              <span
                className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-black tabular-nums ${styleMeta.countdownClass}`}
              >
                <Clock size={11} />
                <span>
                  ينتهي خلال{" "}
                  {formatAnnouncementCountdown(scheduleState.remainingMs)}
                </span>
              </span>
            )}
        </div>

        {hasCta &&
          (external ? (
            <a
              href={safeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-3 py-1 text-[11px] font-black transition ${styleMeta.ctaClass}`}
            >
              <span>{activeAnnouncement.cta_label}</span>
              <ExternalLink size={12} />
            </a>
          ) : (
            <Link
              href={safeUrl}
              className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-3 py-1 text-[11px] font-black transition ${styleMeta.ctaClass}`}
            >
              <span>{activeAnnouncement.cta_label}</span>
            </Link>
          ))}
      </div>

      {activeAnnouncement.is_dismissible && (
        <button
          type="button"
          onClick={() => void handleDismiss()}
          disabled={dismissing}
          className={`absolute left-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 transition cursor-pointer disabled:opacity-50 ${styleMeta.closeClass}`}
          title="إخفاء الإعلان نهائياً"
          aria-label="إخفاء الإعلان"
        >
          <X size={15} />
        </button>
      )}
    </div>
  );
}
