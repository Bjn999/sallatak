import React, { useId } from "react";

interface BrandMarkProps {
  size?: number;
  variant?: "default" | "admin";
  className?: string;
}

/**
 * شعار "سلتك | Sallatak" الأيقوني (سلة تسوق هندسية بابتسامة تجارة سلسة)
 */
export function BrandMark({
  size = 40,
  variant = "default",
  className = "",
}: BrandMarkProps) {
  const uid = useId().replace(/:/g, "");
  const gradId = `sallatak_grad_${uid}`;
  const isAdmin = variant === "admin";

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    >
      <defs>
        {isAdmin ? (
          <linearGradient
            id={gradId}
            x1="4"
            y1="2"
            x2="44"
            y2="46"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#1E293B" />
            <stop offset="100%" stopColor="#0F172A" />
          </linearGradient>
        ) : (
          <linearGradient
            id={gradId}
            x1="4"
            y1="2"
            x2="44"
            y2="46"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#10B981" />
            <stop offset="55%" stopColor="#059669" />
            <stop offset="100%" stopColor="#047857" />
          </linearGradient>
        )}
      </defs>

      {/* الإطار الخارجي المنحني */}
      <rect
        x="1"
        y="1"
        width="46"
        height="46"
        rx="14"
        fill={`url(#${gradId})`}
      />
      <rect
        x="1.75"
        y="1.75"
        width="44.5"
        height="44.5"
        rx="13.25"
        stroke={isAdmin ? "#10B981" : "#FFFFFF"}
        strokeOpacity={isAdmin ? "0.35" : "0.22"}
        strokeWidth="1.5"
      />

      {/* مقبض السلة العلوي */}
      <path
        d="M17.5 19.5V16.2C17.5 12.66 20.41 9.8 24 9.8C27.59 9.8 30.5 12.66 30.5 16.2V19.5"
        stroke={isAdmin ? "#34D399" : "#FFFFFF"}
        strokeWidth="3.2"
        strokeLinecap="round"
      />

      {/* جسم السلة الهندسي */}
      <path
        d="M11.65 20.45C11.4 19.12 12.42 17.9 13.78 17.9H34.22C35.58 17.9 36.6 19.12 36.35 20.45L34.18 32.85C33.75 35.3 31.62 37.1 29.13 37.1H18.87C16.38 37.1 14.25 35.3 13.82 32.85L11.65 20.45Z"
        fill={isAdmin ? "#34D399" : "#FFFFFF"}
      />

      {/* نقاط تثبيت المقبض */}
      <circle
        cx="17.8"
        cy="22.1"
        r="1.45"
        fill={isAdmin ? "#0F172A" : "#059669"}
      />
      <circle
        cx="30.2"
        cy="22.1"
        r="1.45"
        fill={isAdmin ? "#0F172A" : "#059669"}
      />

      {/* قوس الابتسامة / سلاسة التسوق داخل السلة */}
      <path
        d="M18.4 27.1C19.85 29.85 21.85 31.1 24 31.1C26.15 31.1 28.15 29.85 29.6 27.1"
        stroke={isAdmin ? "#0F172A" : "#059669"}
        strokeWidth="2.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

interface BrandLogoProps {
  size?: "sm" | "md" | "lg";
  variant?: "default" | "admin";
  title?: string;
  subtitle?: string;
  showEnglish?: boolean;
  className?: string;
}

const SIZE_MAP = {
  sm: {
    mark: 32,
    title: "text-lg",
    sub: "text-[9px]",
    gap: "gap-2",
  },
  md: {
    mark: 38,
    title: "text-xl",
    sub: "text-[10px]",
    gap: "gap-2.5",
  },
  lg: {
    mark: 44,
    title: "text-2xl",
    sub: "text-[11px]",
    gap: "gap-3",
  },
} as const;

export function BrandLogo({
  size = "md",
  variant = "default",
  title = "سلتك",
  subtitle,
  showEnglish = true,
  className = "",
}: BrandLogoProps) {
  const cfg = SIZE_MAP[size];
  const resolvedSubtitle =
    subtitle !== undefined ? subtitle : showEnglish ? "Sallatak" : "";

  return (
    <span className={`inline-flex items-center ${cfg.gap} ${className}`}>
      <BrandMark
        size={cfg.mark}
        variant={variant}
        className={
          variant === "admin"
            ? "shadow-xs"
            : "shadow-md shadow-emerald-600/20 rounded-[28%]"
        }
      />
      <span className="flex flex-col leading-none">
        <span
          className={`${cfg.title} font-black tracking-tight text-slate-900`}
        >
          {title}
        </span>
        {resolvedSubtitle && (
          <span
            className={`mt-1 ${cfg.sub} font-extrabold tracking-widest uppercase ${
              variant === "admin" ? "text-slate-400" : "text-emerald-600"
            }`}
            dir={subtitle ? "rtl" : "ltr"}
          >
            {resolvedSubtitle}
          </span>
        )}
      </span>
    </span>
  );
}
