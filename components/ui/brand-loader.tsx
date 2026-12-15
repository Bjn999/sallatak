import React, { useId } from "react";

export interface BrandLoaderProps {
  size?: number;
  variant?: "default" | "admin" | "light";
  showTrack?: boolean;
  label?: string;
  className?: string;
}

const BASKET_PATH =
  "M17.5 17.9V15.8C17.5 12.2 20.41 9.4 24 9.4C27.59 9.4 30.5 12.2 30.5 15.8V17.9H34.22C35.58 17.9 36.6 19.12 36.35 20.45L34.18 32.85C33.75 35.3 31.62 37.1 29.13 37.1H18.87C16.38 37.1 14.25 35.3 13.82 32.85L11.65 20.45C11.4 19.12 12.42 17.9 13.78 17.9H30.5";

const SMILE_PATH =
  "M18.4 27.1C19.85 29.85 21.85 31.1 24 31.1C26.15 31.1 28.15 29.85 29.6 27.1";

/**
 * مؤشر التحميل المتحرك بشعار "سلتك" (رسم تدريجي مستمر للسلة والعينين والابتسامة ثم مسح سلس)
 */
export function BrandLoader({
  size = 56,
  variant = "default",
  showTrack = true,
  label,
  className = "",
}: BrandLoaderProps) {
  const uid = useId().replace(/:/g, "");
  const gradId = `sallatak_loader_grad_${uid}`;

  const trackColor =
    variant === "light"
      ? "#FFFFFF"
      : variant === "admin"
      ? "#34D399"
      : "#059669";

  return (
    <div
      className={`inline-flex flex-col items-center justify-center gap-2 ${className}`}
      role="status"
      aria-live="polite"
      aria-label={label || "جارٍ التحميل"}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 48 48"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="shrink-0"
        aria-hidden="true"
      >
        <defs>
          {variant === "light" ? (
            <linearGradient
              id={gradId}
              x1="8"
              y1="6"
              x2="40"
              y2="42"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="100%" stopColor="#D1FAE5" />
            </linearGradient>
          ) : variant === "admin" ? (
            <linearGradient
              id={gradId}
              x1="8"
              y1="6"
              x2="40"
              y2="42"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stopColor="#34D399" />
              <stop offset="100%" stopColor="#059669" />
            </linearGradient>
          ) : (
            <linearGradient
              id={gradId}
              x1="8"
              y1="6"
              x2="40"
              y2="42"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stopColor="#10B981" />
              <stop offset="55%" stopColor="#059669" />
              <stop offset="100%" stopColor="#047857" />
            </linearGradient>
          )}
        </defs>

        {showTrack && (
          <>
            <path
              d={BASKET_PATH}
              stroke={trackColor}
              strokeOpacity="0.12"
              strokeWidth="2.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle
              cx="17.8"
              cy="22.1"
              r="1.55"
              fill={trackColor}
              fillOpacity="0.12"
            />
            <circle
              cx="30.2"
              cy="22.1"
              r="1.55"
              fill={trackColor}
              fillOpacity="0.12"
            />
            <path
              d={SMILE_PATH}
              stroke={trackColor}
              strokeOpacity="0.12"
              strokeWidth="2.8"
              strokeLinecap="round"
            />
          </>
        )}

        <path
          d={BASKET_PATH}
          pathLength={100}
          stroke={`url(#${gradId})`}
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="sallatak-loader-basket"
        />

        <circle
          cx="17.8"
          cy="22.1"
          r="1.55"
          fill={`url(#${gradId})`}
          className="sallatak-loader-eye-left"
        />
        <circle
          cx="30.2"
          cy="22.1"
          r="1.55"
          fill={`url(#${gradId})`}
          className="sallatak-loader-eye-right"
        />

        <path
          d={SMILE_PATH}
          pathLength={100}
          stroke={`url(#${gradId})`}
          strokeWidth="2.8"
          strokeLinecap="round"
          className="sallatak-loader-smile"
        />
      </svg>

      {label && (
        <span
          className={`text-xs font-bold ${
            variant === "light" ? "text-white/90" : "text-slate-500"
          }`}
        >
          {label}
        </span>
      )}
    </div>
  );
}

export function BrandLoadingScreen({
  label = "جارٍ التحميل...",
  fullScreen = true,
  variant = "default",
}: {
  label?: string;
  fullScreen?: boolean;
  variant?: "default" | "admin";
}) {
  return (
    <main
      className={`grid place-items-center p-6 ${
        fullScreen ? "min-h-screen" : "min-h-[60vh]"
      } bg-gradient-to-br from-emerald-50/60 via-white to-slate-50`}
      dir="rtl"
    >
      <BrandLoader size={68} variant={variant} label={label} />
    </main>
  );
}
