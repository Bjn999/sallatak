"use client";

import { useEffect } from "react";
import { AlertTriangle, Home, RefreshCw } from "lucide-react";
import "./globals.css";

export default function GlobalErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Global error:", error);
  }, [error]);

  return (
    <html lang="ar" dir="rtl">
      <body className="bg-slate-50 text-slate-900">
        <main className="flex min-h-screen flex-col items-center justify-center px-4 py-10 text-center">
          <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-8 shadow-xl">
            <span className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-rose-50 text-rose-600 ring-1 ring-rose-100">
              <AlertTriangle size={32} />
            </span>

            <span
              dir="ltr"
              className="mt-4 inline-flex rounded-full border border-rose-200 bg-rose-50 px-3 py-0.5 font-mono text-xs font-black text-rose-700"
            >
              ERROR 500
            </span>

            <h1 className="mt-3 text-2xl font-black text-slate-900">
              تعذر تحميل الصفحة
            </h1>
            <p className="mt-2.5 text-sm leading-6 text-slate-500">
              حدث خلل فني مفاجئ أثناء تشغيل التطبيق. جرّب تحديث الصفحة أو العودة
              للرئيسية.
            </p>

            {error.digest && (
              <p
                dir="ltr"
                className="mt-3 inline-block rounded-lg bg-slate-50 px-2.5 py-1 font-mono text-[11px] text-slate-400"
              >
                Ref: {error.digest}
              </p>
            )}

            <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
              <button
                type="button"
                onClick={reset}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 text-sm font-bold text-white hover:bg-emerald-700 transition cursor-pointer"
              >
                <RefreshCw size={16} />
                إعادة المحاولة
              </button>
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
              <a
                href="/"
                className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-5 text-sm font-bold text-slate-700 hover:bg-slate-50 transition"
              >
                <Home size={16} />
                الصفحة الرئيسية
              </a>
            </div>
          </div>
        </main>
      </body>
    </html>
  );
}
