"use client";

import { ArrayBufferTarget, Muxer } from "mp4-muxer";
import {
  getDimensionsForAspect,
  type PromoAspectRatio,
} from "@/lib/promo-video-renderer";
import {
  getPromoVideoConfig,
  type PromoVideoId,
} from "@/lib/promo-video-catalog";
import { schedulePromoSoundtrack } from "@/lib/promo-video-audio";

export type PromoExportQuality = "1080p" | "720p";

export interface PromoExportResult {
  blob: Blob;
  ext: "mp4" | "webm";
  audioIncluded: boolean;
  engine: "webcodecs-mp4" | "mediarecorder-fallback";
}

function yieldControl(): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, 0);
  });
}

async function pickSupportedAvcConfig(
  width: number,
  height: number,
  fps: number,
  bitrate: number
): Promise<VideoEncoderConfig | null> {
  if (typeof VideoEncoder === "undefined") return null;

  const codecs = [
    "avc1.64002a", // High Profile L4.2
    "avc1.4d002a", // Main Profile L4.2
    "avc1.42002a", // Baseline Profile L4.2
    "avc1.640028", // High Profile L4.0
    "avc1.42001f", // Baseline Profile L3.1
  ];

  for (const codec of codecs) {
    const cfg: VideoEncoderConfig = {
      codec,
      width,
      height,
      framerate: fps,
      bitrate,
      bitrateMode: "variable",
      avc: { format: "avc" },
    };
    try {
      const support = await VideoEncoder.isConfigSupported(cfg);
      if (support.supported) {
        return cfg;
      }
    } catch {
      // جرّب الكوديك التالي
    }
  }

  return null;
}

async function pickSupportedAacConfig(): Promise<AudioEncoderConfig | null> {
  if (
    typeof AudioEncoder === "undefined" ||
    typeof AudioData === "undefined" ||
    typeof OfflineAudioContext === "undefined"
  ) {
    return null;
  }

  const cfg: AudioEncoderConfig = {
    codec: "mp4a.40.2",
    sampleRate: 48000,
    numberOfChannels: 2,
    bitrate: 128_000,
  };

  try {
    const support = await AudioEncoder.isConfigSupported(cfg);
    return support.supported ? cfg : null;
  } catch {
    return null;
  }
}

/**
 * تصدير فيديو MP4 قياسي حتمي إطاراً بإطار (WebCodecs H.264 + AAC + mp4-muxer)
 * - لا يُسقط أي إطار أبداً (30.000fps ثابت، 32.00 ثانية كاملة)
 * - لا يتوقف ولا يتقطع إذا غادرت التبويب
 * - ينتهي خلال ثوانٍ بجودة Full HD حادة ويعمل على واتساب وريلز وتيك توك وويندوز وآيفون
 */
export async function exportPromoVideo({
  videoId = "promo",
  aspect,
  quality = "1080p",
  includeAudio = true,
  onProgress,
  shouldCancel,
}: {
  videoId?: PromoVideoId;
  aspect: PromoAspectRatio;
  quality?: PromoExportQuality;
  includeAudio?: boolean;
  onProgress?: (pct: number, statusText: string) => void;
  shouldCancel?: () => boolean;
}): Promise<PromoExportResult> {
  const video = getPromoVideoConfig(videoId);
  const fps = 30;
  const totalFrames = Math.round(video.durationSec * fps);
  const { width, height } = getDimensionsForAspect(aspect, quality);
  const bitrate = quality === "1080p" ? 10_000_000 : 6_000_000;

  if (typeof document !== "undefined" && "fonts" in document) {
    await document.fonts.ready.catch(() => {});
  }

  const videoConfig = await pickSupportedAvcConfig(width, height, fps, bitrate);

  // المسار الاحترافي الأساسي: WebCodecs H.264 + AAC -> MP4 قياسي
  if (videoConfig && typeof VideoFrame !== "undefined") {
    const audioConfig = includeAudio ? await pickSupportedAacConfig() : null;
    const willEncodeAudio = Boolean(audioConfig);

    const target = new ArrayBufferTarget();
    const muxer = new Muxer({
      target,
      fastStart: "in-memory",
      firstTimestampBehavior: "offset",
      video: {
        codec: "avc",
        width,
        height,
        frameRate: fps,
      },
      ...(willEncodeAudio
        ? {
            audio: {
              codec: "aac",
              numberOfChannels: 2,
              sampleRate: 48000,
            },
          }
        : {}),
    });

    let encoderFatalError: Error | null = null;

    const videoEncoder = new VideoEncoder({
      output: (chunk, meta) => {
        muxer.addVideoChunk(chunk, meta);
      },
      error: (err) => {
        encoderFatalError =
          err instanceof Error ? err : new Error("فشل ترميز إطار الفيديو.");
      },
    });
    videoEncoder.configure(videoConfig);

    // 1. ترميز المسار الصوتي بالكامل في أقل من ثانية (OfflineAudioContext)
    if (willEncodeAudio && audioConfig) {
      onProgress?.(2, "جارٍ تجهيز ودمج الموسيقى والمؤثرات الصوتية...");
      const sampleRate = 48000;
      const totalSamples = Math.round(sampleRate * video.durationSec);
      const offlineCtx = new OfflineAudioContext(2, totalSamples, sampleRate);
      schedulePromoSoundtrack(offlineCtx, offlineCtx.destination, 0, videoId);
      const renderedBuffer = await offlineCtx.startRendering();

      if (shouldCancel?.()) {
        videoEncoder.close();
        throw new Error("CANCELLED");
      }

      const audioEncoder = new AudioEncoder({
        output: (chunk, meta) => {
          muxer.addAudioChunk(chunk, meta);
        },
        error: (err) => {
          encoderFatalError =
            err instanceof Error ? err : new Error("فشل ترميز الصوت.");
        },
      });
      audioEncoder.configure(audioConfig);

      const leftChannel = renderedBuffer.getChannelData(0);
      const rightChannel = renderedBuffer.getChannelData(1);
      const chunkFrames = 4096;

      for (let offset = 0; offset < renderedBuffer.length; offset += chunkFrames) {
        if (shouldCancel?.()) {
          audioEncoder.close();
          videoEncoder.close();
          throw new Error("CANCELLED");
        }
        const count = Math.min(chunkFrames, renderedBuffer.length - offset);
        const planar = new Float32Array(count * 2);
        planar.set(leftChannel.subarray(offset, offset + count), 0);
        planar.set(rightChannel.subarray(offset, offset + count), count);

        const audioData = new AudioData({
          format: "f32-planar",
          sampleRate,
          numberOfFrames: count,
          numberOfChannels: 2,
          timestamp: Math.round((offset / sampleRate) * 1_000_000),
          data: planar,
        });

        audioEncoder.encode(audioData);
        audioData.close();

        if (audioEncoder.encodeQueueSize > 12) {
          await yieldControl();
        }
      }

      await audioEncoder.flush();
      audioEncoder.close();
    }

    // 2. رسم وترميز جميع الإطارات (960 إطاراً دقيقاً بدون إسقاط أي إطار)
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) {
      videoEncoder.close();
      throw new Error("تعذر تهيئة محرك الرسم في المتصفح.");
    }

    const frameDurationUs = Math.round(1_000_000 / fps);

    for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
      if (shouldCancel?.()) {
        videoEncoder.close();
        throw new Error("CANCELLED");
      }
      if (encoderFatalError) {
        videoEncoder.close();
        throw encoderFatalError;
      }

      const timeSec = frameIdx / fps;
      video.renderFrame(ctx, aspect, timeSec, { width, height });

      const timestampUs = Math.round((frameIdx * 1_000_000) / fps);
      const videoFrame = new VideoFrame(canvas, {
        timestamp: timestampUs,
        duration: frameDurationUs,
      });

      const isKeyFrame = frameIdx % (fps * 2) === 0;
      videoEncoder.encode(videoFrame, { keyFrame: isKeyFrame });
      videoFrame.close();

      // منع تراكم الذاكرة والسماح بتحديث شريط التقدم بسلاسة
      while (videoEncoder.encodeQueueSize > 6) {
        await yieldControl();
      }

      if (frameIdx % 8 === 0 || frameIdx === totalFrames - 1) {
        const pct = Math.min(97, Math.round(5 + ((frameIdx + 1) / totalFrames) * 92));
        onProgress?.(
          pct,
          `جارٍ ترميز الفيديو بدقة ${quality === "1080p" ? "Full HD" : "HD"} (${frameIdx + 1} / ${totalFrames} إطار)...`
        );
        await yieldControl();
      }
    }

    onProgress?.(98, "جارٍ تجميع ملف MP4 القياسي...");
    await videoEncoder.flush();
    videoEncoder.close();

    if (encoderFatalError) {
      throw encoderFatalError;
    }

    muxer.finalize();
    const blob = new Blob([target.buffer], { type: "video/mp4" });
    onProgress?.(100, "تم إنشاء ملف MP4 بنجاح!");

    return {
      blob,
      ext: "mp4",
      audioIncluded: willEncodeAudio,
      engine: "webcodecs-mp4",
    };
  }

  // مسار بديل فقط للمتصفحات القديمة جداً التي لا تدعم WebCodecs
  return exportViaMediaRecorderFallback({
    videoId,
    aspect,
    quality,
    includeAudio,
    onProgress,
    shouldCancel,
  });
}

async function exportViaMediaRecorderFallback({
  videoId,
  aspect,
  quality,
  includeAudio,
  onProgress,
  shouldCancel,
}: {
  videoId: PromoVideoId;
  aspect: PromoAspectRatio;
  quality: PromoExportQuality;
  includeAudio: boolean;
  onProgress?: (pct: number, statusText: string) => void;
  shouldCancel?: () => boolean;
}): Promise<PromoExportResult> {
  if (typeof MediaRecorder === "undefined") {
    throw new Error(
      "متصفحك الحالي لا يدعم تصدير الفيديو. يرجى استخدام Chrome أو Edge الحديث."
    );
  }

  const video = getPromoVideoConfig(videoId);
  const fps = 30;
  const { width, height } = getDimensionsForAspect(aspect, quality);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("تعذر تهيئة محرك الرسم.");

  video.renderFrame(ctx, aspect, 0, { width, height });

  const stream = canvas.captureStream(0);
  const videoTrack = stream.getVideoTracks()[0] as MediaStreamTrack & {
    requestFrame?: () => void;
  };
  const tracks: MediaStreamTrack[] = [videoTrack];

  let audioCtx: AudioContext | null = null;
  let stopSound: (() => void) | null = null;

  if (includeAudio) {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (AudioCtx) {
      audioCtx = new AudioCtx();
      const dest = audioCtx.createMediaStreamDestination();
      stopSound = schedulePromoSoundtrack(audioCtx, dest, 0, videoId);
      tracks.push(...dest.stream.getAudioTracks());
    }
  }

  const combined = new MediaStream(tracks);
  const mimeCandidates = [
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
  ];
  const mimeType =
    mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || "";

  const recorder = new MediaRecorder(
    combined,
    mimeType
      ? { mimeType, videoBitsPerSecond: 10_000_000 }
      : { videoBitsPerSecond: 10_000_000 }
  );

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const donePromise = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () =>
      resolve(new Blob(chunks, { type: mimeType || "video/webm" }));
    recorder.onerror = () => reject(new Error("تعذر تسجيل الفيديو."));
  });

  recorder.start(250);
  const totalFrames = Math.round(video.durationSec * fps);
  const frameIntervalMs = 1000 / fps;

  try {
    for (let i = 0; i < totalFrames; i++) {
      if (shouldCancel?.()) {
        if (recorder.state !== "inactive") recorder.stop();
        throw new Error("CANCELLED");
      }
      video.renderFrame(ctx, aspect, i / fps, { width, height });
      videoTrack.requestFrame?.();
      if (i % 10 === 0) {
        onProgress?.(
          Math.min(98, Math.round(((i + 1) / totalFrames) * 100)),
          `جارٍ تسجيل الفيديو (${Math.round(((i + 1) / totalFrames) * 100)}%)...`
        );
      }
      await new Promise((r) => window.setTimeout(r, frameIntervalMs));
    }
    if (recorder.state !== "inactive") recorder.stop();
    const blob = await donePromise;
    return {
      blob,
      ext: "webm",
      audioIncluded: Boolean(audioCtx),
      engine: "mediarecorder-fallback",
    };
  } finally {
    if (stopSound) stopSound();
    if (audioCtx) void audioCtx.close().catch(() => {});
  }
}
