"use client";

import { PROMO_SCENES, PROMO_TOTAL_DURATION } from "@/lib/promo-video-renderer";

/**
 * محرك موسيقى خلفية ومؤثرات صوتية ناعمة (Web Audio API)
 * خالٍ تماماً من حقوق الملكية ويعمل متزامناً مع العرض المباشر وتصدير الفيديو
 */
export function schedulePromoSoundtrack(
  ctx: BaseAudioContext,
  destination: AudioNode,
  startOffsetSec: number = 0
): () => void {
  const master = ctx.createGain();
  master.gain.setValueAtTime(0.32, ctx.currentTime);
  master.connect(destination);

  const nodesToStop: OscillatorNode[] = [];
  const baseTime = ctx.currentTime - startOffsetSec;

  const playTone = (
    freq: number,
    atSec: number,
    durationSec: number,
    volume: number,
    type: OscillatorType = "sine"
  ) => {
    if (atSec + durationSec < startOffsetSec) return;
    const realStart = Math.max(ctx.currentTime + 0.01, baseTime + atSec);
    const realEnd = baseTime + atSec + durationSec;
    if (realEnd <= realStart + 0.01) return;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, realStart);

    const attack = Math.min(0.04, (realEnd - realStart) * 0.25);
    gain.gain.setValueAtTime(0.0001, realStart);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), realStart + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, realEnd);

    osc.connect(gain);
    gain.connect(master);
    osc.start(realStart);
    osc.stop(realEnd + 0.03);
    nodesToStop.push(osc);
  };

  // تتابعات وترية ناعمة ومشرقة (C major / A minor / F major / G major)
  const chords = [
    [261.63, 329.63, 392.0, 523.25], // C
    [220.0, 261.63, 329.63, 440.0], // Am
    [174.61, 220.0, 261.63, 349.23], // F
    [196.0, 246.94, 293.66, 392.0], // G
  ];

  // نغمات إيقاعية خفيفة كل 0.5 ثانية تعطي إحساس إعلان تقني عصري
  const beatStep = 0.5;
  for (let t = 0; t < PROMO_TOTAL_DURATION - 0.5; t += beatStep) {
    const barIdx = Math.floor(t / 4) % chords.length;
    const chord = chords[barIdx];
    const stepInBar = Math.round((t % 4) / beatStep);

    // باد ناعم في بداية كل جملة موسيقية (4 ثوانٍ)
    if (stepInBar === 0) {
      playTone(chord[0] / 2, t, 3.8, 0.09, "triangle");
      playTone(chord[1], t, 3.6, 0.045, "sine");
      playTone(chord[2], t, 3.6, 0.045, "sine");
    }

    // أربيجيو ناعم
    const arpNote = chord[stepInBar % chord.length] * (stepInBar % 4 === 3 ? 2 : 1);
    playTone(arpNote, t, 0.36, stepInBar % 2 === 0 ? 0.055 : 0.035, "sine");
  }

  // مؤثر انتقال لطيف عند بداية كل مشهد جديد
  for (const scene of PROMO_SCENES) {
    if (scene.index > 0) {
      playTone(523.25, scene.startSec, 0.18, 0.08, "triangle");
      playTone(659.25, scene.startSec + 0.08, 0.24, 0.09, "sine");
    }
  }

  // نغمة تنبيه الطلب الجديد في المشهد 5 (عند الثانية 22.45)
  playTone(783.99, 22.45, 0.16, 0.14, "sine");
  playTone(1046.5, 22.58, 0.32, 0.16, "sine");

  // نغمة ختامية مشرقة في المشهد 6
  playTone(523.25, 27.1, 0.9, 0.1, "triangle");
  playTone(659.25, 27.22, 0.9, 0.1, "sine");
  playTone(783.99, 27.34, 1.1, 0.11, "sine");
  playTone(1046.5, 27.5, 1.5, 0.12, "sine");

  return () => {
    try {
      master.gain.cancelScheduledValues(ctx.currentTime);
      master.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.03);
    } catch {
      // تجاهل
    }
    for (const osc of nodesToStop) {
      try {
        osc.stop();
      } catch {
        // تجاهل
      }
    }
  };
}
