"use client";

import React, { useEffect } from "react";
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";

export type ToastVariant = "warning" | "error" | "success" | "info";

export interface ToastMessage {
  id: number;
  text: string;
  variant?: ToastVariant;
  actionLabel?: string;
  onAction?: () => void;
}

interface ToastProps {
  toast: ToastMessage | null;
  onClose: () => void;
  durationMs?: number;
}

const VARIANT_STYLES: Record<
  ToastVariant,
  { wrap: string; Icon: React.ComponentType<{ size?: number; className?: string }>; iconClass: string }
> = {
  warning: {
    wrap: "border-amber-200 bg-amber-50 text-amber-950",
    Icon: AlertTriangle,
    iconClass: "text-amber-600",
  },
  error: {
    wrap: "border-rose-200 bg-rose-50 text-rose-950",
    Icon: XCircle,
    iconClass: "text-rose-600",
  },
  success: {
    wrap: "border-emerald-200 bg-emerald-50 text-emerald-950",
    Icon: CheckCircle2,
    iconClass: "text-emerald-600",
  },
  info: {
    wrap: "border-slate-200 bg-white text-slate-900",
    Icon: Info,
    iconClass: "text-emerald-600",
  },
};

export function Toast({ toast, onClose, durationMs = 4500 }: ToastProps) {
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(onClose, durationMs);
    return () => clearTimeout(timer);
  }, [toast, onClose, durationMs]);

  if (!toast) return null;

  const variant = toast.variant || "info";
  const { wrap, Icon, iconClass } = VARIANT_STYLES[variant];

  return (
    <div
      className="fixed top-5 left-1/2 z-[60] w-[calc(100%-2rem)] max-w-md -translate-x-1/2"
      dir="rtl"
      role="alert"
    >
      <div
        className={`flex items-start gap-3 rounded-2xl border p-4 shadow-xl ${wrap}`}
      >
        <Icon size={20} className={`mt-0.5 shrink-0 ${iconClass}`} />
        <div className="min-w-0 flex-1 text-sm font-bold leading-6">
          <p>{toast.text}</p>
          {toast.actionLabel && toast.onAction && (
            <button
              type="button"
              onClick={() => {
                toast.onAction?.();
                onClose();
              }}
              className="mt-1.5 inline-block text-xs font-black text-emerald-700 underline hover:text-emerald-800 cursor-pointer"
            >
              {toast.actionLabel}
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1 text-slate-400 hover:bg-black/5 hover:text-slate-600 cursor-pointer"
          aria-label="إغلاق الإشعار"
        >
          <X size={16} />
        </button>
      </div>
    </div>
  );
}
