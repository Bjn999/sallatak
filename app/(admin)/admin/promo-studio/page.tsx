"use client";

import React, { useRef, useState } from "react";
import {
  Check,
  Clapperboard,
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
import { AdminShell } from "@/components/admin/admin-shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import ConfirmationModal from "@/components/ui/confirmation";
import { PromoExplainerPlayer } from "@/components/landing/PromoExplainerPlayer";
import {
  getDimensionsForAspect,
  type PromoAspectRatio,
} from "@/lib/promo-video-renderer";
import {
  getPromoVideoConfig,
  PROMO_VIDEO_LIST,
  type PromoVideoId,
} from "@/lib/promo-video-catalog";
import {
  exportPromoVideo,
  type PromoExportQuality,
} from "@/lib/promo-video-exporter";
import { createZipBlob, type ZipFileEntry } from "@/lib/zip-builder";

function formatTimestamp(sec: number): string {
  const s = Math.floor(sec);
  return `00:${String(s).padStart(2, "0")}`;
}

export default function AdminPromoStudioPage() {
  const [selectedVideoId, setSelectedVideoId] = useState<PromoVideoId>("promo");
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
  const [pendingConfirm, setPendingConfirm] = useState<{
    kind: "video" | "stills";
    aspect: PromoAspectRatio;
  } | null>(null);

  const cancelledRef = useRef(false);
  const activeVideo = getPromoVideoConfig(selectedVideoId);

  const fullVoiceoverText = activeVideo.scenes
    .map(
      (s) =>
        `[${formatTimestamp(s.startSec)} - ${formatTimestamp(s.endSec)}] ${s.title}\n${s.voiceover}`
    )
    .join("\n\n");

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
        videoId: selectedVideoId,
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
        a.download = `${activeVideo.filePrefix}-${suffix}.${result.ext}`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 3000);

        const sizeMb = (result.blob.size / (1024 * 1024)).toFixed(1);
        setExportStatus(
          `تم تصدير وتحميل الفيديو بنجاح (${result.ext.toUpperCase()} · ${quality} · ${sizeMb} م.ب · ${activeVideo.durationSec} ثانية كاملة${
            includeAudio && !result.audioIncluded
              ? " — بدون صوت لعدم دعم AAC في المتصفح"
              : ""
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
    setExportStatus("جارٍ تجهيز وضغط لقطات المشاهد في ملف ZIP واحد...");

    try {
      const size = getDimensionsForAspect(aspect, quality);
      const canvas = document.createElement("canvas");
      canvas.width = size.width;
      canvas.height = size.height;
      const ctx = canvas.getContext("2d", { alpha: false });
      if (!ctx) throw new Error("تعذر إنشاء اللقطات.");

      if (typeof document !== "undefined" && "fonts" in document) {
        await document.fonts.ready.catch(() => {});
      }

      const suffix = aspect === "9:16" ? "9x16" : "16x9";
      const entries: ZipFileEntry[] = [];

      for (const scene of activeVideo.scenes) {
        const captureTime = Math.min(
          scene.endSec - 0.65,
          scene.startSec + (scene.endSec - scene.startSec) * 0.72
        );
        activeVideo.renderFrame(ctx, aspect, captureTime, size);

        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob((b) => resolve(b), "image/png", 1)
        );
        if (!blob) continue;

        const buffer = await blob.arrayBuffer();
        const paddedIndex = String(scene.index + 1).padStart(2, "0");
        entries.push({
          name: `scene-${paddedIndex}-${suffix}.png`,
          data: new Uint8Array(buffer),
        });
      }

      if (entries.length === 0) {
        throw new Error("تعذر توليد صور المشاهد.");
      }

      const zipBlob = createZipBlob(entries);
      const url = URL.createObjectURL(zipBlob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${activeVideo.filePrefix}-scenes-${suffix}-${quality}.zip`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 3000);

      const sizeMb = (zipBlob.size / (1024 * 1024)).toFixed(1);
      setExportStatus(
        `تم تحميل ملف مضغوط واحد بنجاح يحتوي على ${entries.length} صور PNG عالية الدقة (${sizeMb} م.ب)!`
      );
    } catch {
      setExportError("تعذر تجهيز وتصدير ملف الصور المضغوط.");
    } finally {
      setExportingStills(null);
    }
  };

  const dims9x16 = getDimensionsForAspect("9:16", quality);
  const dims16x9 = getDimensionsForAspect("16:9", quality);

  return (
    <AdminShell active="/admin/promo-studio">
      <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-8">
        {/* الترويسة */}
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-black text-emerald-700">
            <Film size={14} />
            استوديو الفيديو التسويقي — لوحة الإدارة
          </span>
          <h1 className="mt-2.5 text-2xl font-black text-slate-900 md:text-3xl">
            استوديو تصدير الفيديوهات التعريفية والشرح التفصيلي
          </h1>
          <p className="mt-1.5 max-w-2xl text-xs leading-6 text-slate-500 md:text-sm">
            اختر الفيديو المطلوب وصدّره بصيغة MP4 قياسية إطاراً بإطار (30 إطار/ثانية
            بجودة Full HD) للنشر على ريلز، تيك توك، حالات واتساب، ويوتيوب.
          </p>
        </div>

        {/* اختيار الفيديو (التعريفي السريع / الدليل التفصيلي) */}
        <div className="grid gap-4 md:grid-cols-2">
          {PROMO_VIDEO_LIST.map((item) => {
            const isSelected = item.id === selectedVideoId;
            return (
              <button
                key={item.id}
                type="button"
                disabled={Boolean(exportingAspect || exportingStills)}
                onClick={() => {
                  setSelectedVideoId(item.id);
                  setExportStatus("");
                  setExportError("");
                }}
                className={`flex flex-col items-start rounded-2xl border p-5 text-right transition cursor-pointer disabled:opacity-60 ${
                  isSelected
                    ? "border-emerald-500 bg-emerald-50/50 ring-2 ring-emerald-500/20"
                    : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60"
                }`}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span
                    className={`grid h-10 w-10 place-items-center rounded-xl ${
                      isSelected
                        ? "bg-emerald-600 text-white"
                        : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {item.id === "promo" ? (
                      <Sparkles size={19} />
                    ) : (
                      <Clapperboard size={19} />
                    )}
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-1 text-[11px] font-black ${
                      isSelected
                        ? "bg-emerald-600 text-white"
                        : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {item.badge}
                  </span>
                </div>
                <h2 className="mt-3 text-sm font-black text-slate-900 md:text-base">
                  {item.title}
                </h2>
                <p className="mt-1 text-xs leading-5 text-slate-500">
                  {item.description}
                </p>
              </button>
            );
          })}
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
                  MP4 قياسي · {dims9x16.width}×{dims9x16.height} بكسل · 30fps ·{" "}
                  {activeVideo.durationSec} ثانية
                </p>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2.5">
              <Button
                onClick={() =>
                  setPendingConfirm({ kind: "video", aspect: "9:16" })
                }
                disabled={Boolean(exportingAspect || exportingStills)}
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
                onClick={() =>
                  setPendingConfirm({ kind: "stills", aspect: "9:16" })
                }
                disabled={Boolean(exportingAspect || exportingStills)}
                title={`تحميل ${activeVideo.scenes.length} صور PNG في ملف ZIP واحد`}
              >
                {exportingStills === "9:16" ? (
                  <Loader2 size={15} className="animate-spin" />
                ) : (
                  <ImageIcon size={15} />
                )}
                ملف ZIP ({activeVideo.scenes.length} صور)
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
                  مقاس أفقي 16:9 (يوتيوب / الصفحة الرئيسية / فيسبوك)
                </h2>
                <p className="text-xs text-slate-500">
                  MP4 قياسي · {dims16x9.width}×{dims16x9.height} بكسل · 30fps ·{" "}
                  {activeVideo.durationSec} ثانية
                </p>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2.5">
              <Button
                onClick={() =>
                  setPendingConfirm({ kind: "video", aspect: "16:9" })
                }
                disabled={Boolean(exportingAspect || exportingStills)}
                className="flex-1 bg-slate-900 hover:bg-slate-800"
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
                onClick={() =>
                  setPendingConfirm({ kind: "stills", aspect: "16:9" })
                }
                disabled={Boolean(exportingAspect || exportingStills)}
                title={`تحميل ${activeVideo.scenes.length} صور PNG في ملف ZIP واحد`}
              >
                {exportingStills === "16:9" ? (
                  <Loader2 size={15} className="animate-spin" />
                ) : (
                  <ImageIcon size={15} />
                )}
                ملف ZIP ({activeVideo.scenes.length} صور)
              </Button>
            </div>
          </Card>
        </div>

        {/* شريط حالة التصدير */}
        {(exportingAspect || exportStatus || exportError) && (
          <div
            className={`rounded-2xl border p-4 text-xs font-bold ${
              exportError
                ? "border-rose-200 bg-rose-50 text-rose-700"
                : "border-emerald-200 bg-emerald-50 text-emerald-800"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>{exportError || exportStatus}</span>
              {exportingAspect && (
                <button
                  type="button"
                  onClick={() => {
                    cancelledRef.current = true;
                  }}
                  className="rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-black text-rose-600 hover:bg-rose-50 cursor-pointer"
                >
                  إلغاء التصدير
                </button>
              )}
            </div>
            {exportingAspect && (
              <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-emerald-200/70">
                <div
                  className="h-full rounded-full bg-emerald-600 transition-all duration-150"
                  style={{ width: `${exportProgress}%` }}
                />
              </div>
            )}
          </div>
        )}

        {/* مشغل المعاينة الحية */}
        <PromoExplainerPlayer
          key={selectedVideoId}
          videoId={selectedVideoId}
          defaultAspect="16:9"
          allowAspectToggle
          autoPlayOnView={false}
        />

        {/* نص التعليق الصوتي المقترح */}
        <Card className="p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-2.5">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-amber-50 text-amber-600">
                <Mic size={18} />
              </span>
              <div>
                <h2 className="text-base font-black text-slate-900">
                  نص التعليق الصوتي — {activeVideo.shortTitle}
                </h2>
                <p className="text-xs text-slate-500">
                  متزامن زمنياً مع مشاهد الفيديو ({activeVideo.durationSec} ثانية ·{" "}
                  {activeVideo.scenes.length} مشاهد) للتسجيل الصوتي المباشر.
                </p>
              </div>
            </div>

            <Button variant="outline" size="sm" onClick={handleCopyScript}>
              {copiedScript ? (
                <>
                  <Check size={14} className="text-emerald-600" />
                  تم النسخ
                </>
              ) : (
                <>
                  <Copy size={14} />
                  نسخ النص الكامل
                </>
              )}
            </Button>
          </div>

          <div className="mt-4 grid gap-3 md:grid-cols-2">
            {activeVideo.scenes.map((scene) => (
              <div
                key={scene.id}
                className="rounded-2xl border border-slate-100 bg-slate-50/70 p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black text-slate-900">
                    {scene.title}
                  </span>
                  <span
                    dir="ltr"
                    className="shrink-0 rounded-full bg-white px-2.5 py-0.5 font-mono text-[10px] font-bold text-emerald-700 ring-1 ring-slate-200"
                  >
                    {formatTimestamp(scene.startSec)} –{" "}
                    {formatTimestamp(scene.endSec)}
                  </span>
                </div>
                <p className="mt-2 text-xs leading-6 text-slate-600">
                  «{scene.voiceover}»
                </p>
              </div>
            ))}
          </div>
        </Card>
      </div>
      <ConfirmationModal
        isOpen={pendingConfirm !== null}
        onClose={() => setPendingConfirm(null)}
        onConfirm={() => {
          const action = pendingConfirm;
          setPendingConfirm(null);
          if (!action) return;
          if (action.kind === "video") {
            void handleExportVideo(action.aspect);
          } else {
            void handleExportSceneStills(action.aspect);
          }
        }}
        variant="info"
        title={
          pendingConfirm?.kind === "stills"
            ? "تأكيد تحميل صور المشاهد (ZIP)"
            : "تأكيد تصدير الفيديو (MP4)"
        }
        description={
          pendingConfirm?.kind === "stills"
            ? `سيتم تجهيز وتحميل ملف ZIP مضغوط واحد يحتوي على ${activeVideo.scenes.length} صور PNG عالية الدقة لـ «${activeVideo.shortTitle}» بمقاس ${pendingConfirm.aspect} (${quality}).`
            : `سيتم بدء ترميز وتصدير فيديو «${activeVideo.shortTitle}» بصيغة MP4 بمقاس ${pendingConfirm?.aspect ?? "16:9"} بدقة ${quality} (${activeVideo.durationSec} ثانية${includeAudio ? " مع الموسيقى والمؤثرات" : " بدون صوت"}).`
        }
        confirmText={
          pendingConfirm?.kind === "stills"
            ? "تأكيد وتحميل ZIP"
            : "تأكيد وبدء التصدير"
        }
      />
    </AdminShell>
  );
}
