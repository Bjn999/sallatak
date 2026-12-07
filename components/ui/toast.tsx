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
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";

export type ToastVariant = "warning" | "error" | "success" | "info";

export interface ToastMessage {
  id: number;
  text: string;
  variant?: ToastVariant;
  actionLabel?: string;
  onAction?: () => void;
  durationMs?: number;
}

export interface ShowToastOptions {
  variant?: ToastVariant;
  durationMs?: number;
  actionLabel?: string;
  onAction?: () => void;
}

export interface ToastApi {
  show: (text: string, options?: ShowToastOptions) => void;
  success: (text: string, options?: Omit<ShowToastOptions, "variant">) => void;
  error: (text: string, options?: Omit<ShowToastOptions, "variant">) => void;
  warning: (text: string, options?: Omit<ShowToastOptions, "variant">) => void;
  info: (text: string, options?: Omit<ShowToastOptions, "variant">) => void;
  dismiss: (id: number) => void;
}

const VARIANT_STYLES: Record<
  ToastVariant,
  {
    wrap: string;
    Icon: React.ComponentType<{ size?: number; className?: string }>;
    iconWrap: string;
  }
> = {
  warning: {
    wrap: "border-amber-200 border-r-amber-500 bg-white text-slate-800",
    Icon: AlertTriangle,
    iconWrap: "bg-amber-50 text-amber-600",
  },
  error: {
    wrap: "border-rose-200 border-r-rose-500 bg-white text-slate-800",
    Icon: XCircle,
    iconWrap: "bg-rose-50 text-rose-600",
  },
  success: {
    wrap: "border-emerald-200 border-r-emerald-500 bg-white text-slate-800",
    Icon: CheckCircle2,
    iconWrap: "bg-emerald-50 text-emerald-600",
  },
  info: {
    wrap: "border-slate-200 border-r-sky-500 bg-white text-slate-800",
    Icon: Info,
    iconWrap: "bg-sky-50 text-sky-600",
  },
};

function ToastCard({
  toast,
  onClose,
}: {
  toast: ToastMessage;
  onClose: () => void;
}) {
  const variant = toast.variant || "info";
  const { wrap, Icon, iconWrap } = VARIANT_STYLES[variant];

  return (
    <div
      className={`animate-toast-in pointer-events-auto flex items-start gap-3 rounded-2xl border border-r-4 p-3.5 shadow-xl shadow-slate-900/10 ring-1 ring-slate-900/5 ${wrap}`}
      dir="rtl"
      role="alert"
    >
      <span
        className={`mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl ${iconWrap}`}
      >
        <Icon size={18} />
      </span>
      <div className="min-w-0 flex-1 pt-0.5 text-xs font-bold leading-5 sm:text-sm">
        <p className="text-slate-800">{toast.text}</p>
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
        className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition cursor-pointer"
        aria-label="إغلاق الإشعار"
      >
        <X size={15} />
      </button>
    </div>
  );
}

const ToastContext = createContext<ToastApi | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const timersRef = useRef<Map<number, ReturnType<typeof setTimeout>>>(
    new Map()
  );
  const seqRef = useRef(0);

  const dismiss = useCallback((id: number) => {
    const existingTimer = timersRef.current.get(id);
    if (existingTimer) {
      clearTimeout(existingTimer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const show = useCallback(
    (text: string, options?: ShowToastOptions) => {
      const cleanText = text.trim();
      if (!cleanText) return;

      const id = Date.now() + ++seqRef.current;
      const durationMs = options?.durationMs ?? 4200;

      const next: ToastMessage = {
        id,
        text: cleanText,
        variant: options?.variant || "info",
        actionLabel: options?.actionLabel,
        onAction: options?.onAction,
        durationMs,
      };

      setToasts((prev) => [...prev.slice(-3), next]);

      const timer = setTimeout(() => {
        dismiss(id);
      }, durationMs);
      timersRef.current.set(id, timer);
    },
    [dismiss]
  );

  useEffect(() => {
    const map = timersRef.current;
    return () => {
      map.forEach((timer) => clearTimeout(timer));
      map.clear();
    };
  }, []);

  const api = useMemo<ToastApi>(
    () => ({
      show,
      success: (text, opts) => show(text, { ...opts, variant: "success" }),
      error: (text, opts) => show(text, { ...opts, variant: "error" }),
      warning: (text, opts) => show(text, { ...opts, variant: "warning" }),
      info: (text, opts) => show(text, { ...opts, variant: "info" }),
      dismiss,
    }),
    [show, dismiss]
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      {toasts.length > 0 && (
        <div
          className="pointer-events-none fixed top-5 left-4 z-[100] flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2.5 sm:left-5"
          aria-live="polite"
        >
          {toasts.map((item) => (
            <ToastCard
              key={item.id}
              toast={item}
              onClose={() => dismiss(item.id)}
            />
          ))}
        </div>
      )}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast must be used inside ToastProvider");
  }
  return ctx;
}

interface ToastProps {
  toast: ToastMessage | null;
  onClose: () => void;
  durationMs?: number;
}

/**
 * مكوّن التوست المنفرد (للتوافق مع الصفحات التي تدير حالتها محلياً، ويظهر كتوست جانبي مطابق تماماً)
 */
export function Toast({ toast, onClose, durationMs = 4200 }: ToastProps) {
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(onClose, toast.durationMs ?? durationMs);
    return () => clearTimeout(timer);
  }, [toast, onClose, durationMs]);

  if (!toast) return null;

  return (
    <div
      className="pointer-events-none fixed top-5 left-4 z-[100] w-[calc(100%-2rem)] max-w-sm sm:left-5"
      aria-live="polite"
    >
      <ToastCard toast={toast} onClose={onClose} />
    </div>
  );
}
