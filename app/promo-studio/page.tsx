"use client";

import React, { useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  Copy,
  Download,
  Film,
  Image as ImageIcon,
  Loader2,
  Mic,
  Monitor,
  Smartphone,
  Sparkles,
  Volume2,
  VolumeX,
} from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PromoExplainerPlayer } from "@/components/landing/PromoExplainerPlayer";
import {
  getDimensionsForAspect,
  PROMO_SCENES,
  renderPromoFrame,
  type PromoAspectRatio,
} from "@/lib/promo-video-renderer";
import {
  exportPromoVideo,
  type PromoExportQuality,
} from "@/lib/promo-video-exporter";

function formatTimestamp(sec: number): string {
  const s = Math.floor(sec);
  return `00:${String(s).padStart(2, "0")}`;
}

export default function PromoStudioPage() {
  const [exportingAspect, setExportingAspect] =
    useState<PromoAspectRatio | null>(null);
  const [exportProgress, setExportProgress] = useState(0);
  const [includeAudio, setIncludeAudio] = useState(true);
  const [quality, setQuality] = useState<PromoExportQuality>("1080p");
  const [exportStatus, setExportStatus] = useState("");
  const [exportError, setExportError] = useState("");
  const [exportingStills, setExportingStills] =
    useState<PromoAspectRatio | null>(null);
  const [copiedScript, setCopiedScript] = useState(false);

  const cancelledRef = useRef(false);

  const fullVoiceoverText = PROMO_SCENES.map(
    (s) =>
      `[${formatTimestamp(s.startSec)} - ${formatTimestamp(s.endSec)}] ${s.title}\n${s.voiceover}`
  ).join("\n\n");

  const handleCopyScript = async () => {
    try {
      await navigator.clipboard.writeText(fullVoiceoverText);
      setCopiedScript(true);
      setTimeout(() => setCopiedScript(false), 2000);
    } catch {
      // تجاهل
    }
  };

  const handleExportVideo = async (aspect: PromoAspectRatio) => {
    if (exportingAspect) return;

    cancelledRef.current = false;
    setExportingAspect(aspect);
    setExportProgress(0);
    setExportError("");
    setExportStatus("جارٍ تهيئة محرّك الترميز عالي الجودة...");

    try {
      const result = await exportPromoVideo({
        aspect,
        quality,
        includeAudio,
        onProgress: (pct, text) => {
          setExportProgress(pct);
          setExportStatus(text);
        },
        shouldCancel: () => cancelledRef.current,
      });

      if (!cancelledRef.current && result.blob.size > 0) {
        const url = URL.createObjectURL(result.blob);
        const a = document.createElement("a");
        const suffix =
          aspect === "9:16"
            ? `reels-9x16-${quality}`
            : `web-16x9-${quality}`;
        a.href = url;
        a.download = `sallatak-promo-${suffix}.${result.ext}`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 3000);

        const sizeMb = (result.blob.size / (1024 * 1024)).toFixed(1);
        setExportStatus(
          `تم تصدير وتحميل الفيديو بنجاح (${result.ext.toUpperCase()} · ${quality} · ${sizeMb} م.ب · 32 ثانية كاملة بدون تقطيع${
            includeAudio && !result.audioIncluded ? " — بدون صوت لعدم دعم AAC في المتصفح" : ""
          })!`
        );
      }
    } catch (err) {
      if (err instanceof Error && err.message === "CANCELLED") {
        setExportStatus("تم إلغاء عملية التصدير.");
      } else {
        setExportError(
          err instanceof Error
            ? err.message
            : "تعذر تصدير الفيديو في هذا المتصفح. جرّب Chrome أو Edge الحديث."
        );
      }
    } finally {
      setExportingAspect(null);
    }
  };

  const handleExportSceneStills = async (aspect: PromoAspectRatio) => {
    if (exportingStills || exportingAspect) return;
    setExportingStills(aspect);
    setExportError("");

    try {
      const size = getDimensionsForAspect(aspect, quality);
      const canvas = document.createElement("canvas");
      canvas.width = size.width;
      canvas.height = size.height;
      const ctx = canvas.getContext("2d", { alpha: false });
      if (!ctx) throw new Error("تعذر إنشاء اللقطات.");

      const suffix = aspect === "9:16" ? "9x16" : "16x9";

      for (const scene of PROMO_SCENES) {
        const captureTime = Math.min(
          scene.endSec - 0.65,
          scene.startSec + (scene.endSec - scene.startSec) * 0.72
        );
        renderPromoFrame(ctx, aspect, captureTime, size);

        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob((b) => resolve(b), "image/png", 1)
        );
        if (!blob) continue;

        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `sallatak-scene-${scene.index + 1}-${suffix}.png`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        await new Promise((r) => setTimeout(r, 220));
        URL.revokeObjectURL(url);
      }

      setExportStatus("تم تحميل جميع لقطات المشاهد (6 صور PNG عالية الدقة) بنجاح!");
    } catch {
      setExportError("تعذر تصدير صور المشاهد.");
    } finally {
      setExportingStills(null);
    }
  };

  const dims9x16 = getDimensionsForAspect("9:16", quality);
  const dims16x9 = getDimensionsForAspect("16:9", quality);

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900" dir="rtl">
      <header className="border-b border-slate-200/80 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4 md:px-8">
          <Link href="/" aria-label="سلتك - الرئيسية">
            <BrandLogo size="sm" />
          </Link>
          <Button variant="outline" size="sm" asChild>
            <Link href="/">
              <ArrowRight size={15} />
              العودة للرئيسية
            </Link>
          </Button>
        </div>
      </header>

      <div className="mx-auto max-w-6xl space-y-8 px-5 py-10 md:px-8">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-black text-emerald-700">
            <Film size={14} />
            استوديو الفيديو التسويقي لمنصة سلتك
          </span>
          <h1 className="mt-3 text-3xl font-black text-slate-900 md:text-4xl">
            الفيديو الإعلاني التوضيحي لإنشاء متجر
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">
            ترميز MP4 قياسي إطاراً بإطار (30 إطار/ثانية ثابتة · 32 ثانية كاملة بدون أي
            تقطيع أو نقصان)، بجودة حادة جاهزة للنشر مباشرة على ريلز، تيك توك، حالات
            واتساب، ويوتيوب.
          </p>
        </div>

        {/* إعدادات الجودة والصوت */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white px-5 py-3.5 text-sm">
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex items-center gap-1.5 text-xs font-black text-slate-700">
              <Sparkles size={15} className="text-emerald-600" />
              دقة التصدير:
            </span>
            <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 text-xs font-bold">
              <button
                type="button"
                disabled={Boolean(exportingAspect)}
                onClick={() => setQuality("1080p")}
                className={`rounded-lg px-3 py-1.5 transition cursor-pointer ${
                  quality === "1080p"
                    ? "bg-white text-emerald-700 shadow-xs"
                    : "text-slate-500 hover:text-slate-800"
                }`}
              >
                Full HD 1080p (أعلى جودة)
              </button>
              <button
                type="button"
                disabled={Boolean(exportingAspect)}
                onClick={() => setQuality("720p")}
                className={`rounded-lg px-3 py-1.5 transition cursor-pointer ${
                  quality === "720p"
                    ? "bg-white text-emerald-700 shadow-xs"
                    : "text-slate-500 hover:text-slate-800"
                }`}
              >
                HD 720p (ملف أخف لواتساب)
              </button>
            </div>
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold text-slate-700">
            <input
              type="checkbox"
              checked={includeAudio}
              onChange={(e) => setIncludeAudio(e.target.checked)}
              disabled={Boolean(exportingAspect)}
              className="h-4 w-4 accent-emerald-600 cursor-pointer"
            />
            {includeAudio ? (
              <Volume2 size={16} className="text-emerald-600" />
            ) : (
              <VolumeX size={16} className="text-slate-400" />
            )}
            <span>تضمين الموسيقى والمؤثرات الصوتية</span>
          </label>
        </div>

        {/* بطاقات التصدير السريع للمقاسين */}
        <div className="grid gap-4 md:grid-cols-2">
          <Card className="p-6">
            <div className="flex items-center gap-3">
              <span className="grid h-11 w-11 place-items-center rounded-2xl bg-emerald-50 text-emerald-700">
                <Smartphone size={22} />
              </span>
              <div>
                <h2 className="font-black text-slate-900">
                  مقاس عمودي 9:16 (ريلز / تيك توك / واتساب)
                </h2>
                <p className="text-xs text-slate-500">
                  MP4 قياسي · {dims9x16.width}×{dims9x16.height} بكسل · 30fps · 32 ثانية
                </p>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2.5">
              <Button
                onClick={() => void handleExportVideo("9:16")}
                disabled={Boolean(exportingAspect)}
                className="flex-1"
              >
                {exportingAspect === "9:16" ? (
                  <>
                    <Loader2 size={16} className="animate-spin" />
                    جارٍ التصدير ({exportProgress}%)
                  </>
                ) : (
                  <>
                    <Download size={16} />
                    تصدير وتحميل MP4 (9:16)
                  </>
                )}
              </Button>
              <Button
                variant="outline"
                onClick={() => void handleExportSceneStills("9:16")}
                disabled={Boolean(exportingAspect || exportingStills)}
                title="تحميل 6 صور PNG للكاروسيل أو حالات واتساب"
              >
                <ImageIcon size={15} />
                6 صور PNG
              </Button>
            </div>
          </Card>

          <Card className="p-6">
            <div className="flex items-center gap-3">
              <span className="grid h-11 w-11 place-items-center rounded-2xl bg-sky-50 text-sky-700">
                <Monitor size={22} />
              </span>
              <div>
                <h2 className="font-black text-slate-900">
                  مقاس أفقي 16:9 (يوتيوب / الموقع / فيسبوك)
                </h2>
                <p className="text-xs text-slate-500">
                  MP4 قياسي · {dims16x9.width}×{dims16x9.height} بكسل · 30fps · 32 ثانية
                </p>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2.5">
              <Button
                onClick={() => void handleExportVideo("16:9")}
                disabled={Boolean(exportingAspect)}
                className="flex-1"
              >
                {exportingAspect === "16:9" ? (
                  <>
                    <Loader2 size={16} className="animate-spin" />
                    جارٍ التصدير ({exportProgress}%)
                  </>
                ) : (
                  <>
                    <Download size={16} />
                    تصدير وتحميل MP4 (16:9)
                  </>
                )}
              </Button>
              <Button
                variant="outline"
                onClick={() => void handleExportSceneStills("16:9")}
                disabled={Boolean(exportingAspect || exportingStills)}
                title="تحميل 6 صور PNG للعرض أو المنشورات"
              >
                <ImageIcon size={15} />
                6 صور PNG
              </Button>
            </div>
          </Card>
        </div>

        {/* شريط حالة التصدير */}
        {exportingAspect && (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
            <div className="flex items-center justify-between gap-2 text-xs font-black text-emerald-900">
              <span>{exportStatus}</span>
              <div className="flex items-center gap-3">
                <span>{exportProgress}%</span>
                <button
                  type="button"
                  onClick={() => {
                    cancelledRef.current = true;
                  }}
                  className="text-rose-600 hover:underline cursor-pointer"
                >
                  إلغاء
                </button>
              </div>
            </div>
            <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-emerald-200">
              <div
                className="h-full rounded-full bg-emerald-600 transition-[width] duration-150"
                style={{ width: `${exportProgress}%` }}
              />
            </div>
            <p className="mt-2 text-[11px] font-bold text-emerald-700">
              يتم ترميز كل إطار بدقة ثابتة (960 إطاراً) وتجميع ملف MP4 القياسي تلقائياً خلال ثوانٍ.
            </p>
          </div>
        )}

        {!exportingAspect && exportStatus && (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-bold text-emerald-800">
            {exportStatus}
          </div>
        )}

        {exportError && (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-700">
            {exportError}
          </div>
        )}

        {/* المعاينة التفاعلية المباشرة */}
        <PromoExplainerPlayer
          defaultAspect="16:9"
          allowAspectToggle
          autoPlayOnView={false}
        />

        {/* نص التعليق الصوتي المتزامن بالثواني */}
        <Card className="p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-amber-50 text-amber-600">
                <Mic size={19} />
              </span>
              <div>
                <h2 className="font-black text-slate-900">
                  نص التعليق الصوتي (Voiceover Script) المتزامن مع المشاهد
                </h2>
                <p className="text-xs text-slate-500">
                  يمكنك استخدامه لتسجيل صوت بشري أو تعليق صوتي بالذكاء الاصطناعي في CapCut.
                </p>
              </div>
            </div>

            <Button variant="outline" size="sm" onClick={handleCopyScript}>
              {copiedScript ? <Check size={14} /> : <Copy size={14} />}
              {copiedScript ? "تم النسخ" : "نسخ النص الكامل"}
            </Button>
          </div>

          <div className="mt-5 grid gap-3 md:grid-cols-2">
            {PROMO_SCENES.map((scene) => (
              <div
                key={scene.id}
                className="rounded-2xl border border-slate-100 bg-slate-50/80 p-4"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-black text-emerald-700">
                    {scene.title}
                  </span>
                  <span
                    dir="ltr"
                    className="rounded-lg bg-white px-2 py-0.5 font-mono text-[11px] font-bold text-slate-500 ring-1 ring-slate-200"
                  >
                    {formatTimestamp(scene.startSec)} – {formatTimestamp(scene.endSec)}
                  </span>
                </div>
                <p className="mt-2 text-xs leading-6 text-slate-600">
                  {scene.voiceover}
                </p>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </main>
  );
}
