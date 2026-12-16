"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Monitor,
  Pause,
  Play,
  RotateCcw,
  Smartphone,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  getDimensionsForAspect,
  type PromoAspectRatio,
} from "@/lib/promo-video-renderer";
import {
  getPromoVideoConfig,
  PROMO_VIDEO_LIST,
  type PromoVideoId,
} from "@/lib/promo-video-catalog";
import { schedulePromoSoundtrack } from "@/lib/promo-video-audio";

interface PromoExplainerPlayerProps {
  videoId?: PromoVideoId;
  allowVideoSwitch?: boolean;
  defaultAspect?: PromoAspectRatio;
  allowAspectToggle?: boolean;
  autoPlayOnView?: boolean;
  className?: string;
}

function formatSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

export function PromoExplainerPlayer({
  videoId = "promo",
  allowVideoSwitch = false,
  defaultAspect = "16:9",
  allowAspectToggle = true,
  autoPlayOnView = true,
  className = "",
}: PromoExplainerPlayerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [internalVideoId, setInternalVideoId] = useState<PromoVideoId>(videoId);
  const activeVideoId: PromoVideoId = allowVideoSwitch ? internalVideoId : videoId;
  const video = getPromoVideoConfig(activeVideoId);

  const [aspect, setAspect] = useState<PromoAspectRatio>(defaultAspect);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);

  const timeRef = useRef(0);
  const isPlayingRef = useRef(false);
  const isMutedRef = useRef(true);
  const aspectRef = useRef<PromoAspectRatio>(defaultAspect);
  const videoIdRef = useRef<PromoVideoId>(activeVideoId);
  const rafRef = useRef<number | null>(null);
  const lastFrameMsRef = useRef<number | null>(null);
  const userPausedRef = useRef(false);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const stopAudioRef = useRef<(() => void) | null>(null);

  const stopAudio = useCallback(() => {
    if (stopAudioRef.current) {
      stopAudioRef.current();
      stopAudioRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
  }, []);

  const startAudioFrom = useCallback(
    (offsetSec: number) => {
      stopAudio();
      if (isMutedRef.current || typeof window === "undefined") return;
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        audioCtxRef.current = ctx;
        stopAudioRef.current = schedulePromoSoundtrack(
          ctx,
          ctx.destination,
          offsetSec,
          videoIdRef.current
        );
      } catch {
        // تجاهل قيود التشغيل التلقائي للصوت
      }
    },
    [stopAudio]
  );

  const paintFrame = useCallback(
    (t: number, currentAspect: PromoAspectRatio, targetVideoId?: PromoVideoId) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const cfg = getPromoVideoConfig(targetVideoId || videoIdRef.current);
      // استخدام 720p في المعاينة الحية يضمن 60 إطار/ثانية بسلاسة فائقة على كل الأجهزة والهواتف
      const size = getDimensionsForAspect(currentAspect, "720p");
      if (canvas.width !== size.width || canvas.height !== size.height) {
        canvas.width = size.width;
        canvas.height = size.height;
      }
      const ctx = canvas.getContext("2d", { alpha: false });
      if (!ctx) return;
      cfg.renderFrame(ctx, currentAspect, t, size);
    },
    []
  );

  useEffect(() => {
    videoIdRef.current = activeVideoId;
    timeRef.current = 0;
    paintFrame(0, aspectRef.current, activeVideoId);
    if (isPlayingRef.current && !isMutedRef.current) {
      startAudioFrom(0);
    }
  }, [activeVideoId, paintFrame, startAudioFrom]);

  useEffect(() => {
    aspectRef.current = aspect;
    paintFrame(timeRef.current, aspect);
  }, [aspect, paintFrame]);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
    if (!isPlaying) {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      lastFrameMsRef.current = null;
      stopAudio();
      return;
    }

    if (!isMutedRef.current) {
      startAudioFrom(timeRef.current);
    }

    let lastUiSync = 0;

    const handleVisibilityChange = () => {
      lastFrameMsRef.current = null;
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);

    const tick = (nowMs: number) => {
      if (!isPlayingRef.current) return;
      if (lastFrameMsRef.current === null) {
        lastFrameMsRef.current = nowMs;
      }
      const dt = Math.min(0.05, Math.max(0, (nowMs - lastFrameMsRef.current) / 1000));
      lastFrameMsRef.current = nowMs;

      const currentDuration = getPromoVideoConfig(videoIdRef.current).durationSec;
      let nextT = timeRef.current + dt;
      if (nextT >= currentDuration) {
        nextT = 0;
        if (!isMutedRef.current) {
          startAudioFrom(0);
        }
      }
      timeRef.current = nextT;
      paintFrame(nextT, aspectRef.current);

      if (nowMs - lastUiSync > 120) {
        lastUiSync = nowMs;
        setCurrentTime(nextT);
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      stopAudio();
    };
  }, [isPlaying, paintFrame, startAudioFrom, stopAudio]);

  // تشغيل تلقائي صامت عند ظهور الفيديو في الشاشة واستئناف سلس عند العودة إليه
  useEffect(() => {
    paintFrame(timeRef.current, aspectRef.current);
    if (typeof document !== "undefined" && "fonts" in document) {
      document.fonts.ready.then(() => {
        paintFrame(timeRef.current, aspectRef.current);
      });
    }
    if (!autoPlayOnView || typeof IntersectionObserver === "undefined") return;
    const el = containerRef.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        if (entry.isIntersecting) {
          if (!userPausedRef.current) {
            setIsPlaying(true);
          }
        } else if (isPlayingRef.current) {
          setIsPlaying(false);
        }
      },
      { threshold: 0.25 }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [autoPlayOnView, paintFrame]);

  const handleTogglePlay = () => {
    setIsPlaying((prev) => {
      userPausedRef.current = prev;
      return !prev;
    });
  };

  const handleReplay = () => {
    userPausedRef.current = false;
    timeRef.current = 0;
    setCurrentTime(0);
    paintFrame(0, aspectRef.current);
    if (isPlayingRef.current) {
      startAudioFrom(0);
    } else {
      setIsPlaying(true);
    }
  };

  const handleToggleMute = () => {
    const nextMuted = !isMuted;
    isMutedRef.current = nextMuted;
    setIsMuted(nextMuted);
    if (nextMuted) {
      stopAudio();
    } else if (isPlayingRef.current) {
      startAudioFrom(timeRef.current);
    }
  };

  const handleSeek = (targetSec: number) => {
    const clamped = Math.max(0, Math.min(video.durationSec - 0.05, targetSec));
    timeRef.current = clamped;
    setCurrentTime(clamped);
    paintFrame(clamped, aspectRef.current);
    if (isPlayingRef.current && !isMutedRef.current) {
      startAudioFrom(clamped);
    }
  };

  const activeScene = video.getSceneAtTime(currentTime);
  const progressPct = Math.min(100, (currentTime / video.durationSec) * 100);

  return (
    <div
      ref={containerRef}
      className={`overflow-hidden rounded-3xl border border-slate-200/90 bg-slate-950 shadow-2xl shadow-slate-900/15 ${className}`}
      dir="rtl"
    >
      {/* شريط اختيار الفيديو (عند تفعيله) */}
      {allowVideoSwitch && (
        <div className="flex flex-wrap items-center justify-center gap-2 border-b border-white/10 bg-slate-950 px-4 py-2.5">
          {PROMO_VIDEO_LIST.map((item) => {
            const active = item.id === activeVideoId;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setInternalVideoId(item.id);
                  setCurrentTime(0);
                }}
                className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-1.5 text-xs font-black transition cursor-pointer ${
                  active
                    ? "bg-emerald-500 text-slate-950 shadow-xs"
                    : "bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white"
                }`}
              >
                <span>{item.shortTitle}</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    active
                      ? "bg-slate-950/15 text-slate-950"
                      : "bg-white/10 text-slate-400"
                  }`}
                >
                  {item.durationSec} ث
                </span>
              </button>
            );
          })}
        </div>
      )}
      {/* شريط علوي للتحكم بالمقاس والمشهد الحالي */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-slate-900/90 px-4 py-3 text-xs text-slate-300 sm:px-5">
        <div className="flex items-center gap-2 min-w-0">
          <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400 animate-pulse" />
          <span className="truncate font-bold text-white">
            {activeScene.title}
          </span>
        </div>

        {allowAspectToggle && (
          <div className="flex items-center gap-1 rounded-xl bg-white/10 p-1">
            <button
              type="button"
              onClick={() => setAspect("16:9")}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
                aspect === "16:9"
                  ? "bg-emerald-500 text-slate-950"
                  : "text-slate-300 hover:text-white"
              }`}
            >
              <Monitor size={13} />
              <span>16:9 أفقي</span>
            </button>
            <button
              type="button"
              onClick={() => setAspect("9:16")}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
                aspect === "9:16"
                  ? "bg-emerald-500 text-slate-950"
                  : "text-slate-300 hover:text-white"
              }`}
            >
              <Smartphone size={13} />
              <span>9:16 ريلز</span>
            </button>
          </div>
        )}
      </div>

      {/* مساحة عرض الفيديو */}
      <div className="relative flex items-center justify-center bg-[#04100d] p-2 sm:p-4">
        <div
          onClick={handleTogglePlay}
          className={`relative cursor-pointer overflow-hidden rounded-2xl ring-1 ring-white/10 transition-all duration-300 ${
            aspect === "9:16"
              ? "aspect-[9/16] w-full max-w-[300px] sm:max-w-[330px]"
              : "aspect-video w-full"
          }`}
        >
          <canvas
            ref={canvasRef}
            className="block h-full w-full"
            aria-label="فيديو توضيحي لخطوات إنشاء متجر على منصة سلتك"
          />

          {!isPlaying && (
            <div className="absolute inset-0 flex items-center justify-center bg-slate-950/35 backdrop-blur-[1px] transition">
              <span className="grid h-16 w-16 place-items-center rounded-full bg-emerald-500 text-slate-950 shadow-xl shadow-emerald-500/35 transition hover:scale-105 sm:h-20 sm:w-20">
                <Play size={30} className="fill-current -mr-1" />
              </span>
            </div>
          )}
        </div>
      </div>

      {/* شريط التحكم والفصول */}
      <div className="space-y-3 border-t border-white/10 bg-slate-900/95 px-4 py-3.5 sm:px-5">
        {/* شريط التقدم القابل للسحب */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleTogglePlay}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-emerald-500 text-slate-950 hover:bg-emerald-400 transition cursor-pointer"
            aria-label={isPlaying ? "إيقاف مؤقت" : "تشغيل"}
          >
            {isPlaying ? <Pause size={16} /> : <Play size={16} className="fill-current" />}
          </button>

          <button
            type="button"
            onClick={handleReplay}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/10 text-slate-200 hover:bg-white/20 transition cursor-pointer"
            title="إعادة من البداية"
            aria-label="إعادة من البداية"
          >
            <RotateCcw size={15} />
          </button>

          <div
            className="relative h-2 flex-1 cursor-pointer overflow-hidden rounded-full bg-white/15"
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              // RTL: اليمين هو البداية 0% واليسار 100%
              const pctFromRight = Math.max(
                0,
                Math.min(1, (rect.right - e.clientX) / rect.width)
              );
              handleSeek(pctFromRight * video.durationSec);
            }}
          >
            <div
              className="absolute right-0 top-0 h-full rounded-full bg-emerald-400 transition-[width] duration-75"
              style={{ width: `${progressPct}%` }}
            />
          </div>

          <span dir="ltr" className="shrink-0 font-mono text-[11px] font-bold text-slate-400">
            {formatSec(currentTime)} / {formatSec(video.durationSec)}
          </span>

          <button
            type="button"
            onClick={handleToggleMute}
            className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl transition cursor-pointer ${
              isMuted
                ? "bg-white/10 text-slate-300 hover:bg-white/20"
                : "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/40"
            }`}
            title={isMuted ? "تشغيل الموسيقى والمؤثرات" : "كتم الصوت"}
            aria-label={isMuted ? "تشغيل الصوت" : "كتم الصوت"}
          >
            {isMuted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
        </div>

        {/* أزرار التنقل السريع بين المشاهد */}
        <div className="flex flex-wrap items-center gap-1.5">
          {video.scenes.map((scene) => {
            const isActive = scene.index === activeScene.index;
            return (
              <button
                key={scene.id}
                type="button"
                onClick={() => handleSeek(scene.startSec + 0.05)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
                  isActive
                    ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/40"
                    : "bg-white/5 text-slate-400 hover:bg-white/10 hover:text-slate-200"
                }`}
              >
                {scene.shortLabel}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
