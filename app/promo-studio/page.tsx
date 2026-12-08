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
  PROMO_TOTAL_DURATION,
  renderPromoFrame,
  type PromoAspectRatio,
} from "@/lib/promo-video-renderer";
import { schedulePromoSoundtrack } from "@/lib/promo-video-audio";

function pickSupportedRecorderMime(): { mimeType: string; ext: "mp4" | "webm" } {
  if (typeof MediaRecorder === "undefined") {
    return { mimeType: "", ext: "webm" };
  }
  const candidates: Array<{ mime: string; ext: "mp4" | "webm" }> = [
    { mime: "video/mp4;codecs=avc1.42E01E,mp4a.40.2", ext: "mp4" },
    { mime: "video/mp4;codecs=avc1,mp4a", ext: "mp4" },
    { mime: "video/mp4", ext: "mp4" },
    { mime: "video/webm;codecs=vp9,opus", ext: "webm" },
    { mime: "video/webm;codecs=vp8,opus", ext: "webm" },
    { mime: "video/webm", ext: "webm" },
  ];
  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c.mime)) {
      return { mimeType: c.mime, ext: c.ext };
    }
  }
  return { mimeType: "", ext: "webm" };
}

function formatTimestamp(sec: number): string {
  const s = Math.floor(sec);
  return `00:${String(s).padStart(2, "0")}`;
}

export default function PromoStudioPage() {
  const [exportingAspect, setExportingAspect] =
    useState<PromoAspectRatio | null>(null);
  const [exportProgress, setExportProgress] = useState(0);
  const [includeAudio, setIncludeAudio] = useState(true);
  const [exportStatus, setExportStatus] = useState("");
  const [exportError, setExportError] = useState("");
  const [exportingStills, setExportingStills] =
    useState<PromoAspectRatio | null>(null);
  const [copiedScript, setCopiedScript] = useState(false);

  const cancelExportRef = useRef<(() => void) | null>(null);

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
    if (typeof window === "undefined" || typeof MediaRecorder === "undefined") {
      setExportError(
        "متصفحك الحالي لا يدعم تسجيل الفيديو المباشر. يُنصح باستخدام Chrome أو Edge الحديث."
      );
      return;
    }

    setExportingAspect(aspect);
    setExportProgress(0);
    setExportError("");
    setExportStatus("جارٍ تهيئة مشاهد الفيديو بدقة Full HD...");

    const { width, height } = getDimensionsForAspect(aspect);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");

    if (!ctx) {
      setExportError("تعذر تهيئة محرك الرسم في المتصفح.");
      setExportingAspect(null);
      return;
    }

    let audioCtx: AudioContext | null = null;
    let stopSound: (() => void) | null = null;
    let rafId: number | null = null;
    let cancelled = false;

    try {
      // رسم الإطار الأول قبل بدء التسجيل
      renderPromoFrame(ctx, aspect, 0);

      const videoStream = canvas.captureStream(30);
      const tracks: MediaStreamTrack[] = [...videoStream.getVideoTracks()];

      if (includeAudio) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (AudioCtx) {
          audioCtx = new AudioCtx();
          const dest = audioCtx.createMediaStreamDestination();
          stopSound = schedulePromoSoundtrack(audioCtx, dest, 0);
          tracks.push(...dest.stream.getAudioTracks());
        }
      }

      const combinedStream = new MediaStream(tracks);
      const { mimeType, ext } = pickSupportedRecorderMime();
      const recorder = new MediaRecorder(
        combinedStream,
        mimeType
          ? { mimeType, videoBitsPerSecond: 8_000_000 }
          : { videoBitsPerSecond: 8_000_000 }
      );

      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunks.push(ev.data);
        }
      };

      const recordingDone = new Promise<Blob>((resolve, reject) => {
        recorder.onstop = () => {
          const blob = new Blob(chunks, {
            type: mimeType || (ext === "mp4" ? "video/mp4" : "video/webm"),
          });
          resolve(blob);
        };
        recorder.onerror = () => {
          reject(new Error("حدث خطأ أثناء تسجيل ملف الفيديو."));
        };
      });

      cancelExportRef.current = () => {
        cancelled = true;
        if (rafId !== null) cancelAnimationFrame(rafId);
        if (recorder.state !== "inactive") recorder.stop();
      };

      recorder.start(250);
      setExportStatus(
        aspect === "9:16"
          ? "جارٍ تصدير فيديو الريلز العمودي (1080×1920)..."
          : "جارٍ تصدير الفيديو الأفقي (1920×1080)..."
      );

      const startMs = performance.now();

      await new Promise<void>((resolve) => {
        const step = (nowMs: number) => {
          if (cancelled) {
            resolve();
            return;
          }
          const elapsedSec = (nowMs - startMs) / 1000;
          const t = Math.min(PROMO_TOTAL_DURATION, elapsedSec);
          renderPromoFrame(ctx, aspect, t);
          setExportProgress(
            Math.min(100, Math.round((t / PROMO_TOTAL_DURATION) * 100))
          );

          if (elapsedSec >= PROMO_TOTAL_DURATION) {
            resolve();
            return;
          }
          rafId = requestAnimationFrame(step);
        };
        rafId = requestAnimationFrame(step);
      });

      if (recorder.state !== "inactive") {
        recorder.stop();
      }

      const blob = await recordingDone;

      if (!cancelled && blob.size > 0) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        const suffix = aspect === "9:16" ? "reels-9x16-1080x1920" : "web-16x9-1920x1080";
        a.href = url;
        a.download = `sallatak-promo-${suffix}.${ext}`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 2500);
        setExportStatus(
          `تم تصدير وتحميل الفيديو بنجاح (${ext.toUpperCase()})!`
        );
      }
    } catch (err) {
      setExportError(
        err instanceof Error
          ? err.message
          : "تعذر تصدير الفيديو في هذا المتصفح."
      );
    } finally {
      cancelExportRef.current = null;
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (stopSound) stopSound();
      if (audioCtx) void audioCtx.close().catch(() => {});
      setExportingAspect(null);
    }
  };

  const handleExportSceneStills = async (aspect: PromoAspectRatio) => {
    if (exportingStills || exportingAspect) return;
    setExportingStills(aspect);
    setExportError("");

    try {
      const { width, height } = getDimensionsForAspect(aspect);
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("تعذر إنشاء اللقطات.");

      const suffix = aspect === "9:16" ? "9x16" : "16x9";

      for (const scene of PROMO_SCENES) {
        // التقاط أفضل لحظة مكتملة داخل كل مشهد
        const captureTime = Math.min(
          scene.endSec - 0.65,
          scene.startSec + (scene.endSec - scene.startSec) * 0.72
        );
        renderPromoFrame(ctx, aspect, captureTime);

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
            عاين الفيديو الإعلاني مباشرة وصدّره بجودة Full HD بالمقاسين العمودي
            (9:16 للريلز وتيك توك وحالات واتساب) والأفقي (16:9 ليوتيوب والموقع)
            مع موسيقى خلفية ومؤثرات صوتية مدمجة أو صامتاً لإضافة تعليقك الصوتي.
          </p>
        </div>

        {/* بطاقات التصدير السريع للمقاسين */}
        <div className="grid gap-4 md:grid-cols-2">
          <Card className="p-6">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="grid h-11 w-11 place-items-center rounded-2xl bg-emerald-50 text-emerald-700">
                  <Smartphone size={22} />
                </span>
                <div>
                  <h2 className="font-black text-slate-900">
                    مقاس عمودي 9:16 (ريلز / تيك توك / واتساب)
                  </h2>
                  <p className="text-xs text-slate-500">
                    دقة Full HD · 1080×1920 بكسل · 32 ثانية
                  </p>
                </div>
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
                    تصدير وتحميل فيديو 9:16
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
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="grid h-11 w-11 place-items-center rounded-2xl bg-sky-50 text-sky-700">
                  <Monitor size={22} />
                </span>
                <div>
                  <h2 className="font-black text-slate-900">
                    مقاس أفقي 16:9 (يوتيوب / الموقع / فيسبوك)
                  </h2>
                  <p className="text-xs text-slate-500">
                    دقة Full HD · 1920×1080 بكسل · 32 ثانية
                  </p>
                </div>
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
                    تصدير وتحميل فيديو 16:9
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

        {/* خيار الصوت + شريط حالة التصدير */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-3.5 text-sm">
          <label className="inline-flex cursor-pointer items-center gap-2.5 font-bold text-slate-700">
            <input
              type="checkbox"
              checked={includeAudio}
              onChange={(e) => setIncludeAudio(e.target.checked)}
              disabled={Boolean(exportingAspect)}
              className="h-4 w-4 accent-emerald-600 cursor-pointer"
            />
            {includeAudio ? (
              <Volume2 size={17} className="text-emerald-600" />
            ) : (
              <VolumeX size={17} className="text-slate-400" />
            )}
            <span>
              تضمين الموسيقى الخلفية والمؤثرات الصوتية عند التصدير
            </span>
          </label>

          {exportingAspect && (
            <button
              type="button"
              onClick={() => cancelExportRef.current?.()}
              className="text-xs font-bold text-rose-600 hover:underline cursor-pointer"
            >
              إلغاء التصدير
            </button>
          )}
        </div>

        {exportingAspect && (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
            <div className="flex items-center justify-between text-xs font-black text-emerald-900">
              <span>{exportStatus}</span>
              <span>{exportProgress}%</span>
            </div>
            <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-emerald-200">
              <div
                className="h-full rounded-full bg-emerald-600 transition-[width] duration-150"
                style={{ width: `${exportProgress}%` }}
              />
            </div>
            <p className="mt-2 text-[11px] font-bold text-emerald-700">
              أبقِ هذه الصفحة مفتوحة لمدة 32 ثانية حتى يكتمل التصدير والتحميل تلقائياً.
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
