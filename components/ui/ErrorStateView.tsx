"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  Home,
  RefreshCw,
  SearchX,
  ShieldAlert,
} from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";

export type ErrorVariant = "not_found" | "server_error" | "forbidden";

interface ErrorStateViewProps {
  variant: ErrorVariant;
  code: string;
  title: string;
  description: string;
  primaryHref?: string;
  primaryLabel?: string;
  onRetry?: () => void;
  showBackButton?: boolean;
  digest?: string;
}

const VARIANT_STYLES: Record<
  ErrorVariant,
  {
    iconBg: string;
    codeBadge: string;
    Icon: typeof SearchX;
  }
> = {
  not_found: {
    iconBg: "bg-emerald-50 text-emerald-600 ring-1 ring-emerald-100",
    codeBadge: "bg-emerald-50 text-emerald-700 border-emerald-200",
    Icon: SearchX,
  },
  server_error: {
    iconBg: "bg-rose-50 text-rose-600 ring-1 ring-rose-100",
    codeBadge: "bg-rose-50 text-rose-700 border-rose-200",
    Icon: AlertTriangle,
  },
  forbidden: {
    iconBg: "bg-amber-50 text-amber-600 ring-1 ring-amber-100",
    codeBadge: "bg-amber-50 text-amber-700 border-amber-200",
    Icon: ShieldAlert,
  },
};

export function ErrorStateView({
  variant,
  code,
  title,
  description,
  primaryHref = "/",
  primaryLabel = "العودة للصفحة الرئيسية",
  onRetry,
  showBackButton = true,
  digest,
}: ErrorStateViewProps) {
  const router = useRouter();
  const { iconBg, codeBadge, Icon } = VARIANT_STYLES[variant];

  return (
    <main
      className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-slate-50 px-4 py-10 text-center"
      dir="rtl"
    >
      {/* خلفية زخرفية ناعمة */}
      <div className="pointer-events-none absolute -top-28 -left-28 h-80 w-80 rounded-full bg-emerald-200/30 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-28 -right-28 h-80 w-80 rounded-full bg-teal-200/25 blur-3xl" />

      <div className="relative z-10 w-full max-w-md rounded-3xl border border-slate-200/80 bg-white p-7 shadow-xl shadow-slate-900/5 sm:p-9">
        <div className="flex justify-center">
          <Link href="/" aria-label="سلتك - الرئيسية">
            <BrandLogo size="sm" />
          </Link>
        </div>

        <div className="mt-7 flex flex-col items-center">
          <span
            className={`grid h-16 w-16 place-items-center rounded-2xl ${iconBg}`}
          >
            <Icon size={32} />
          </span>

          <span
            dir="ltr"
            className={`mt-4 inline-flex items-center rounded-full border px-3 py-0.5 font-mono text-xs font-black tracking-wider ${codeBadge}`}
          >
            {code}
          </span>

          <h1 className="mt-3 text-2xl font-black text-slate-900 sm:text-3xl">
            {title}
          </h1>

          <p className="mt-2.5 text-sm leading-6 text-slate-500">
            {description}
          </p>

          {digest && (
            <p
              dir="ltr"
              className="mt-3 rounded-lg bg-slate-50 px-2.5 py-1 font-mono text-[11px] text-slate-400"
            >
              Ref: {digest}
            </p>
          )}
        </div>

        <div className="mt-7 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
          {onRetry && (
            <Button type="button" onClick={onRetry} className="w-full sm:w-auto">
              <RefreshCw size={16} />
              إعادة المحاولة
            </Button>
          )}

          <Button
            asChild
            variant={onRetry ? "outline" : "default"}
            className="w-full sm:w-auto"
          >
            <Link href={primaryHref}>
              <Home size={16} />
              {primaryLabel}
            </Link>
          </Button>

          {showBackButton && (
            <Button
              type="button"
              variant="outline"
              onClick={() => router.back()}
              className="w-full sm:w-auto"
            >
              <ArrowRight size={16} />
              الصفحة السابقة
            </Button>
          )}
        </div>
      </div>

      <p className="relative z-10 mt-6 text-xs text-slate-400">
        هل تحتاج مساعدة؟{" "}
        <Link
          href="/#contact"
          className="font-bold text-emerald-700 hover:underline"
        >
          تواصل مع فريق سلتك
        </Link>
      </p>
    </main>
  );
}
