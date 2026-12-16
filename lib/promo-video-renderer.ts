export type PromoAspectRatio = "16:9" | "9:16";

export interface PromoSceneMeta {
  index: number;
  id: string;
  startSec: number;
  endSec: number;
  title: string;
  shortLabel: string;
  voiceover: string;
}

export const PROMO_TOTAL_DURATION = 32;

export const PROMO_SCENES: PromoSceneMeta[] = [
  {
    index: 0,
    id: "hook",
    startSec: 0,
    endSec: 4.5,
    title: "حوّل تجارتك إلى متجر إلكتروني احترافي",
    shortLabel: "البداية",
    voiceover:
      "هل تبيع عبر الرسائل وتريد ترتيباً ومبيعات أكبر؟ مع منصة سلتك وتطبيقها للأندرويد، أنشئ متجرك الإلكتروني الاحترافي خلال دقائق!",
  },
  {
    index: 1,
    id: "step1-setup",
    startSec: 4.5,
    endSec: 10,
    title: "الخطوة ١: أنشئ متجرك وابدأ بتجربة احترافية مجانية",
    shortLabel: "١. تجهيز المتجر",
    voiceover:
      "الخطوة الأولى: سجّل حسابك واختر اسم متجرك والعملة ورقم الواتساب؛ يجهز رابط متجرك في ثوانٍ مع تجربة احترافية مجانية تلقائياً.",
  },
  {
    index: 2,
    id: "step2-branding",
    startSec: 10,
    endSec: 15.5,
    title: "الخطوة ٢: خصّص هويتك، وثّق متجرك وجدول عروضك",
    shortLabel: "٢. الهوية والتوثيق",
    voiceover:
      "الخطوة الثانية: ارفع شعارك وغلافك واختر لون هويتك، جدول شريط إعلاناتك بعدّاد تنازلي، وتميّز بشارة «متجر موثّق» لزيادة ثقة عملائك.",
  },
  {
    index: 3,
    id: "step3-products",
    startSec: 15.5,
    endSec: 21,
    title: "الخطوة ٣: منتجات بصور سريعة، خيارات، خصومات ومخزون ذكي",
    shortLabel: "٣. المنتجات والمخزون",
    voiceover:
      "الخطوة الثالثة: أضف منتجاتك مع حتى 5 صور فائقة السرعة، أقسام منظّمة، مقاسات وألوان وخصومات، وسجل مخزون يتابع الكميات تلقائياً.",
  },
  {
    index: 4,
    id: "step4-orders",
    startSec: 21,
    endSec: 27,
    title: "الخطوة ٤: فاتورة رقمية، تتبع للعميل وتنبيه فوري على جوالك",
    shortLabel: "٤. الطلبات والتطبيق",
    voiceover:
      "الخطوة الرابعة: شارك رابط متجرك؛ يصدر للعميل فاتورة رقمية قابلة للحفظ مع تتبع مباشر لطلبه، ويصلك تنبيه فوري على تطبيق الأندرويد ولوحة التحكم.",
  },
  {
    index: 5,
    id: "cta",
    startSec: 27,
    endSec: 32,
    title: "ابدأ متجرك مجاناً على الويب وتطبيق الأندرويد",
    shortLabel: "ابدأ الآن",
    voiceover:
      "ابدأ متجرك اليوم مجاناً مع تجربة احترافية، وأدر تجارتك من جوالك عبر تطبيق سلتك للأندرويد. سلتك… متجرك الاحترافي في دقائق!",
  },
];

export function getDimensionsForAspect(
  aspect: PromoAspectRatio,
  quality: "720p" | "1080p" = "1080p"
): {
  width: number;
  height: number;
} {
  if (quality === "720p") {
    return aspect === "9:16"
      ? { width: 720, height: 1280 }
      : { width: 1280, height: 720 };
  }
  return aspect === "9:16"
    ? { width: 1080, height: 1920 }
    : { width: 1920, height: 1080 };
}

export function drawFastCardShadow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  tint: string = "rgba(0,0,0,0.18)"
) {
  ctx.save();
  roundRect(ctx, x - 4, y + 14, w + 8, h + 6, r + 4);
  ctx.fillStyle = "rgba(0,0,0,0.10)";
  ctx.fill();
  roundRect(ctx, x - 1, y + 8, w + 2, h + 3, r + 1);
  ctx.fillStyle = tint;
  ctx.fill();
  ctx.restore();
}

// تخزين مؤقت للخلفية الساكنة والشبكة النقطية لتسريع الرسم 10x بدون حلقات متكررة كل إطار
const staticBgCache: Partial<Record<PromoAspectRatio, HTMLCanvasElement>> = {};

function getCachedStaticBackdrop(
  aspect: PromoAspectRatio,
  w: number,
  h: number
): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  const existing = staticBgCache[aspect];
  if (existing && existing.width === w && existing.height === h) {
    return existing;
  }
  const off = document.createElement("canvas");
  off.width = w;
  off.height = h;
  const octx = off.getContext("2d");
  if (!octx) return null;

  const bg = octx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, "#051410");
  bg.addColorStop(0.55, "#071d18");
  bg.addColorStop(1, "#0b1320");
  octx.fillStyle = bg;
  octx.fillRect(0, 0, w, h);

  octx.fillStyle = "rgba(255, 255, 255, 0.045)";
  const spacing = w > h ? 54 : 46;
  for (let gx = spacing / 2; gx < w; gx += spacing) {
    for (let gy = spacing / 2; gy < h; gy += spacing) {
      octx.fillRect(gx, gy, 2, 2);
    }
  }

  staticBgCache[aspect] = off;
  return off;
}

export function getSceneAtTime(timeSec: number): PromoSceneMeta {
  const clamped = Math.max(0, Math.min(PROMO_TOTAL_DURATION - 0.001, timeSec));
  return (
    PROMO_SCENES.find((s) => clamped >= s.startSec && clamped < s.endSec) ||
    PROMO_SCENES[PROMO_SCENES.length - 1]
  );
}

// ============================================================================
// دوال التسهيل والرياضيات البصرية
// ============================================================================

export function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

export function easeOutCubic(t: number): number {
  const x = clamp01(t);
  return 1 - Math.pow(1 - x, 3);
}

export function easeOutBack(t: number): number {
  const x = clamp01(t);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

export function seg(localT: number, start: number, dur: number): number {
  return clamp01((localT - start) / Math.max(0.001, dur));
}

export function sceneFadeAlpha(localT: number, sceneDur: number): number {
  const fadeIn = easeOutCubic(localT / 0.42);
  const fadeOut =
    localT > sceneDur - 0.35
      ? easeOutCubic((sceneDur - localT) / 0.35)
      : 1;
  return clamp01(Math.min(fadeIn, fadeOut));
}

export const FONT_STACK =
  '"Cairo", "Tajawal", "Segoe UI", Tahoma, Arial, sans-serif';

export function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export function drawWrappedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  align: CanvasTextAlign = "right"
): number {
  ctx.textAlign = align;
  const words = text.split(" ");
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);

  lines.forEach((line, i) => {
    ctx.fillText(line, x, y + i * lineHeight);
  });

  return lines.length * lineHeight;
}

/**
 * رسم أيقونة شعار "سلتك" المتجهي بدقة كاملة على Canvas
 */
export function drawSallatakMark(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number
) {
  ctx.save();
  ctx.translate(x, y);
  const s = size / 48;
  ctx.scale(s, s);

  const grad = ctx.createLinearGradient(4, 2, 44, 46);
  grad.addColorStop(0, "#10B981");
  grad.addColorStop(0.55, "#059669");
  grad.addColorStop(1, "#047857");

  // الإطار المنحني
  roundRect(ctx, 1, 1, 46, 46, 14);
  ctx.fillStyle = grad;
  ctx.fill();

  roundRect(ctx, 1.75, 1.75, 44.5, 44.5, 13.25);
  ctx.strokeStyle = "rgba(255,255,255,0.28)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // مقبض السلة
  ctx.beginPath();
  ctx.moveTo(17.5, 19.5);
  ctx.lineTo(17.5, 16.2);
  ctx.bezierCurveTo(17.5, 12.66, 20.41, 9.8, 24, 9.8);
  ctx.bezierCurveTo(27.59, 9.8, 30.5, 12.66, 30.5, 16.2);
  ctx.lineTo(30.5, 19.5);
  ctx.strokeStyle = "#FFFFFF";
  ctx.lineWidth = 3.2;
  ctx.lineCap = "round";
  ctx.stroke();

  // جسم السلة
  ctx.beginPath();
  ctx.moveTo(13.78, 17.9);
  ctx.lineTo(34.22, 17.9);
  ctx.quadraticCurveTo(36.6, 17.9, 36.35, 20.45);
  ctx.lineTo(34.18, 32.85);
  ctx.quadraticCurveTo(33.75, 37.1, 29.13, 37.1);
  ctx.lineTo(18.87, 37.1);
  ctx.quadraticCurveTo(14.25, 37.1, 13.82, 32.85);
  ctx.lineTo(11.65, 20.45);
  ctx.quadraticCurveTo(11.4, 17.9, 13.78, 17.9);
  ctx.closePath();
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();

  // نقاط تثبيت المقبض
  ctx.fillStyle = "#059669";
  ctx.beginPath();
  ctx.arc(17.8, 22.1, 1.45, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(30.2, 22.1, 1.45, 0, Math.PI * 2);
  ctx.fill();

  // قوس الابتسامة
  ctx.beginPath();
  ctx.moveTo(18.4, 27.1);
  ctx.bezierCurveTo(19.85, 29.85, 21.85, 31.1, 24, 31.1);
  ctx.bezierCurveTo(26.15, 31.1, 28.15, 29.85, 29.6, 27.1);
  ctx.strokeStyle = "#059669";
  ctx.lineWidth = 2.8;
  ctx.lineCap = "round";
  ctx.stroke();

  ctx.restore();
}

export function drawBackdrop(
  ctx: CanvasRenderingContext2D,
  aspect: PromoAspectRatio,
  w: number,
  h: number,
  timeSec: number,
  accentHex: string = "#10b981"
) {
  const cached = getCachedStaticBackdrop(aspect, w, h);
  if (cached) {
    ctx.drawImage(cached, 0, 0, w, h);
  } else {
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, "#051410");
    bg.addColorStop(0.55, "#071d18");
    bg.addColorStop(1, "#0b1320");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
  }

  // هالات ضوئية ناعمة متحركة
  const driftX = Math.sin(timeSec * 0.65) * 65;
  const driftY = Math.cos(timeSec * 0.5) * 45;

  const orb1 = ctx.createRadialGradient(
    w * 0.8 + driftX,
    h * 0.18 + driftY,
    20,
    w * 0.8 + driftX,
    h * 0.18 + driftY,
    Math.max(w, h) * 0.42
  );
  orb1.addColorStop(0, `${accentHex}38`);
  orb1.addColorStop(1, "rgba(16,185,129,0)");
  ctx.fillStyle = orb1;
  ctx.fillRect(0, 0, w, h);

  const orb2 = ctx.createRadialGradient(
    w * 0.18 - driftX * 0.7,
    h * 0.84 - driftY * 0.7,
    20,
    w * 0.18 - driftX * 0.7,
    h * 0.84 - driftY * 0.7,
    Math.max(w, h) * 0.38
  );
  orb2.addColorStop(0, "rgba(20, 184, 166, 0.22)");
  orb2.addColorStop(1, "rgba(20, 184, 166, 0)");
  ctx.fillStyle = orb2;
  ctx.fillRect(0, 0, w, h);
}

export function drawTopBrandBar(
  ctx: CanvasRenderingContext2D,
  w: number,
  isPortrait: boolean,
  sceneIdx: number,
  totalDots: number = 4,
  stepPrefix: string = "خطوة"
) {
  const padX = isPortrait ? 64 : 84;
  const topY = isPortrait ? 90 : 54;
  const markSize = isPortrait ? 52 : 48;

  // شعار سلتك في أعلى اليمين
  drawSallatakMark(ctx, w - padX - markSize, topY, markSize);

  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#ffffff";
  ctx.font = `900 ${isPortrait ? 30 : 28}px ${FONT_STACK}`;
  ctx.fillText("سلتك", w - padX - markSize - 16, topY + markSize * 0.36);

  ctx.fillStyle = "#34d399";
  ctx.font = `800 ${isPortrait ? 15 : 14}px ${FONT_STACK}`;
  ctx.direction = "ltr";
  ctx.textAlign = "right";
  ctx.fillText("SALLATAK", w - padX - markSize - 16, topY + markSize * 0.78);
  ctx.direction = "rtl";

  // مؤشر الخطوات في أعلى اليسار
  if (sceneIdx >= 1 && sceneIdx <= totalDots) {
    const activeStep = sceneIdx;
    const dotStep = totalDots > 5 ? 18 : 24;
    const pillW = Math.max(isPortrait ? 220 : 230, 130 + totalDots * dotStep);
    const pillH = isPortrait ? 48 : 44;
    roundRect(ctx, padX, topY + 2, pillW, pillH, 999);
    ctx.fillStyle = "rgba(255,255,255,0.08)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.16)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const dotsStartX = padX + 24;
    for (let i = 0; i < totalDots; i++) {
      const stepNum = totalDots - i; // RTL order
      const isDone = stepNum < activeStep;
      const isActive = stepNum === activeStep;
      const dotX = dotsStartX + i * dotStep;
      const dotY = topY + 2 + pillH / 2;
      ctx.beginPath();
      ctx.arc(dotX, dotY, isActive ? 6 : 4, 0, Math.PI * 2);
      ctx.fillStyle = isActive
        ? "#34d399"
        : isDone
        ? "#10b981"
        : "rgba(255,255,255,0.25)";
      ctx.fill();
    }

    ctx.textAlign = "right";
    ctx.fillStyle = "#e2e8f0";
    ctx.font = `800 ${isPortrait ? 18 : 17}px ${FONT_STACK}`;
    ctx.fillText(
      `${stepPrefix} ${activeStep} / ${totalDots}`,
      padX + pillW - 20,
      topY + 2 + pillH / 2
    );
  }
}

export function drawBottomProgressLine(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  timeSec: number,
  totalDuration: number = PROMO_TOTAL_DURATION
) {
  const ratio = clamp01(timeSec / Math.max(0.001, totalDuration));
  const barH = 7;
  ctx.fillStyle = "rgba(255,255,255,0.1)";
  ctx.fillRect(0, h - barH, w, barH);

  // RTL progress from right to left
  const filledW = w * ratio;
  const grad = ctx.createLinearGradient(w - filledW, 0, w, 0);
  grad.addColorStop(0, "#34d399");
  grad.addColorStop(1, "#059669");
  ctx.fillStyle = grad;
  ctx.fillRect(w - filledW, h - barH, filledW, barH);
}

// ============================================================================
// المشهد 1: الافتتاحية (0 - 4.5 ث)
// ============================================================================
function drawScene1Hook(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  isPortrait: boolean,
  localT: number
) {
  const alpha = sceneFadeAlpha(localT, 4.5);
  ctx.save();
  ctx.globalAlpha = alpha;

  const cx = w / 2;
  const logoPop = easeOutBack(seg(localT, 0.12, 0.7));
  const titlePop = easeOutCubic(seg(localT, 0.55, 0.7));
  const subPop = easeOutCubic(seg(localT, 1.05, 0.65));
  const pillsPop = easeOutCubic(seg(localT, 1.55, 0.65));

  const logoSize = isPortrait ? 164 : 148;
  const logoY = isPortrait ? h * 0.27 : h * 0.23;

  // حلقة نبض خلف الشعار
  const ringScale = 1 + Math.sin(localT * 3) * 0.04;
  ctx.save();
  ctx.translate(cx, logoY + logoSize / 2);
  ctx.scale(logoPop * ringScale, logoPop * ringScale);
  ctx.beginPath();
  ctx.arc(0, 0, logoSize * 0.85, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(16, 185, 129, 0.14)";
  ctx.fill();
  ctx.strokeStyle = "rgba(52, 211, 153, 0.35)";
  ctx.lineWidth = 2;
  ctx.stroke();
  drawSallatakMark(ctx, -logoSize / 2, -logoSize / 2, logoSize);
  ctx.restore();

  // شارة افتتاحية
  const badgeY = logoY + logoSize + (isPortrait ? 58 : 44);
  ctx.save();
  ctx.globalAlpha = alpha * titlePop;
  const badgeW = isPortrait ? 470 : 500;
  const badgeH = 54;
  roundRect(ctx, cx - badgeW / 2, badgeY, badgeW, badgeH, 999);
  ctx.fillStyle = "rgba(16, 185, 129, 0.18)";
  ctx.fill();
  ctx.strokeStyle = "rgba(52, 211, 153, 0.45)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.fillStyle = "#6ee7b7";
  ctx.font = `800 ${isPortrait ? 24 : 23}px ${FONT_STACK}`;
  ctx.fillText(
    "✨ منصة سلتك — على الويب وتطبيق الأندرويد",
    cx,
    badgeY + badgeH / 2
  );
  ctx.restore();

  // العنوان الرئيسي
  const headY = badgeY + (isPortrait ? 128 : 112) + (1 - titlePop) * 32;
  ctx.save();
  ctx.globalAlpha = alpha * titlePop;
  ctx.fillStyle = "#ffffff";
  ctx.font = `900 ${isPortrait ? 66 : 74}px ${FONT_STACK}`;
  drawWrappedText(
    ctx,
    "حوّل تجارتك إلى متجر إلكتروني احترافي… في دقائق!",
    cx,
    headY,
    isPortrait ? w - 120 : 1280,
    isPortrait ? 92 : 98,
    "center"
  );
  ctx.restore();

  // النص الفرعي
  const subY = headY + (isPortrait ? 240 : 175) + (1 - subPop) * 24;
  ctx.save();
  ctx.globalAlpha = alpha * subPop;
  ctx.fillStyle = "#cbd5e1";
  ctx.font = `600 ${isPortrait ? 31 : 30}px ${FONT_STACK}`;
  drawWrappedText(
    ctx,
    "شاهد كيف تنشئ متجرك الخاص وتبدأ باستقبال طلباتك بـ 4 خطوات بسيطة",
    cx,
    subY,
    isPortrait ? w - 150 : 1080,
    46,
    "center"
  );
  ctx.restore();

  // 3 مزايا سريعة في الأسفل
  const chips = ["تجربة احترافية مجانية", "تطبيق أندرويد رسمي", "بدون برمجة"];
  const chipsY = subY + (isPortrait ? 135 : 96) + (1 - pillsPop) * 20;
  ctx.save();
  ctx.globalAlpha = alpha * pillsPop;
  const chipW = isPortrait ? 295 : 290;
  const chipGap = 24;
  const totalW = chips.length * chipW + (chips.length - 1) * chipGap;
  let startX = cx - totalW / 2;

  for (const label of chips) {
    roundRect(ctx, startX, chipsY, chipW, 56, 18);
    ctx.fillStyle = "rgba(255,255,255,0.08)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.16)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.fillStyle = "#ecfdf5";
    ctx.font = `800 ${isPortrait ? 22 : 21}px ${FONT_STACK}`;
    ctx.fillText(`✓  ${label}`, startX + chipW / 2, chipsY + 28);
    startX += chipW + chipGap;
  }
  ctx.restore();

  ctx.restore();
}

// ============================================================================
// تخطيط موحّد للمشاهد 2 - 5 (عمود نص + بطاقة واجهة متحركة)
// ============================================================================
export function drawStepHeader(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  isPortrait: boolean,
  localT: number,
  stepBadge: string,
  headline: string,
  subtitle: string,
  bullets: string[],
  accentHex: string = "#34d399"
) {
  const textEnter = easeOutCubic(seg(localT, 0.1, 0.6));
  const bulletsEnter = easeOutCubic(seg(localT, 0.55, 0.65));

  ctx.save();
  if (isPortrait) {
    const cx = w / 2;
    const topY = 215;

    // شارة الخطوة
    const bW = 240;
    const bH = 48;
    roundRect(ctx, cx - bW / 2, topY + (1 - textEnter) * 18, bW, bH, 999);
    ctx.fillStyle = `${accentHex}26`;
    ctx.fill();
    ctx.strokeStyle = `${accentHex}80`;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.fillStyle = accentHex;
    ctx.font = `800 22px ${FONT_STACK}`;
    ctx.fillText(stepBadge, cx, topY + bH / 2 + (1 - textEnter) * 18);

    // العنوان
    ctx.fillStyle = "#ffffff";
    ctx.font = `900 56px ${FONT_STACK}`;
    const usedH = drawWrappedText(
      ctx,
      headline,
      cx,
      topY + 112 + (1 - textEnter) * 22,
      w - 110,
      74,
      "center"
    );

    // الوصف
    ctx.fillStyle = "#cbd5e1";
    ctx.font = `600 28px ${FONT_STACK}`;
    drawWrappedText(
      ctx,
      subtitle,
      cx,
      topY + 126 + usedH + (1 - textEnter) * 18,
      w - 130,
      44,
      "center"
    );

    // نقاط سريعة أسفل البطاقة في الوضع العمودي
    ctx.globalAlpha *= bulletsEnter;
    const footY = h - 220;
    const gap = 16;
    const pillW = (w - 128 - gap) / 2;
    bullets.slice(0, 2).forEach((b, idx) => {
      const bx = 64 + idx * (pillW + gap);
      roundRect(ctx, bx, footY, pillW, 64, 18);
      ctx.fillStyle = "rgba(255,255,255,0.08)";
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.14)";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.textAlign = "center";
      ctx.fillStyle = "#f1f5f9";
      ctx.font = `800 22px ${FONT_STACK}`;
      ctx.fillText(`✓  ${b}`, bx + pillW / 2, footY + 32);
    });
  } else {
    // 16:9 أفقي — العمود الأيمن للنص
    const rightX = w - 96;
    const topY = 225;
    const maxW = 730;

    // شارة الخطوة
    const bW = 230;
    const bH = 48;
    roundRect(ctx, rightX - bW, topY + (1 - textEnter) * 18, bW, bH, 999);
    ctx.fillStyle = `${accentHex}26`;
    ctx.fill();
    ctx.strokeStyle = `${accentHex}80`;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.fillStyle = accentHex;
    ctx.font = `800 21px ${FONT_STACK}`;
    ctx.fillText(
      stepBadge,
      rightX - bW / 2,
      topY + bH / 2 + (1 - textEnter) * 18
    );

    // العنوان
    ctx.fillStyle = "#ffffff";
    ctx.font = `900 58px ${FONT_STACK}`;
    const usedH = drawWrappedText(
      ctx,
      headline,
      rightX,
      topY + 114 + (1 - textEnter) * 24,
      maxW,
      78,
      "right"
    );

    // الوصف
    ctx.fillStyle = "#cbd5e1";
    ctx.font = `600 26px ${FONT_STACK}`;
    const subUsedH = drawWrappedText(
      ctx,
      subtitle,
      rightX,
      topY + 132 + usedH + (1 - textEnter) * 18,
      maxW,
      42,
      "right"
    );

    // قائمة المزايا
    ctx.globalAlpha *= bulletsEnter;
    const listY = topY + 185 + usedH + subUsedH;
    bullets.forEach((b, i) => {
      const y = listY + i * 62 + (1 - bulletsEnter) * 16;
      // دائرة صح
      ctx.beginPath();
      ctx.arc(rightX - 18, y, 16, 0, Math.PI * 2);
      ctx.fillStyle = `${accentHex}30`;
      ctx.fill();
      ctx.textAlign = "center";
      ctx.fillStyle = accentHex;
      ctx.font = `900 18px ${FONT_STACK}`;
      ctx.fillText("✓", rightX - 18, y + 1);

      ctx.textAlign = "right";
      ctx.fillStyle = "#f1f5f9";
      ctx.font = `700 24px ${FONT_STACK}`;
      ctx.fillText(b, rightX - 48, y);
    });
  }
  ctx.restore();
}

export function getMockupBox(w: number, h: number, isPortrait: boolean) {
  if (isPortrait) {
    return {
      x: 78,
      y: 575,
      w: w - 156,
      h: 1030,
    };
  }
  return {
    x: 92,
    y: 175,
    w: 930,
    h: 760,
  };
}

// ============================================================================
// المشهد 2: الخطوة 1 — إنشاء الحساب وتجهيز المتجر (4.5 - 10 ث)
// ============================================================================
function drawScene2Setup(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  isPortrait: boolean,
  localT: number
) {
  const alpha = sceneFadeAlpha(localT, 5.5);
  ctx.save();
  ctx.globalAlpha = alpha;

  drawStepHeader(
    ctx,
    w,
    h,
    isPortrait,
    localT,
    "الخطوة ١ من ٤",
    "أنشئ متجرك وابدأ بتجربة احترافية مجانية",
    "أدخل اسم المتجر، مجاله، العملة، ورقم الواتساب… ليجهز متجرك ورابطه تلقائياً في ثوانٍ.",
    [
      "تجربة احترافية مجانية تلقائية عند التسجيل",
      "رابط متجر مباشر وجاهز للمشاركة فوراً",
      "دعم تعدد العملات (ر.ي / ر.س / دولار)",
    ],
    "#34d399"
  );

  const box = getMockupBox(w, h, isPortrait);
  const cardPop = easeOutBack(seg(localT, 0.25, 0.65));

  ctx.save();
  ctx.translate(box.x + box.w / 2, box.y + box.h / 2);
  ctx.scale(0.92 + 0.08 * cardPop, 0.92 + 0.08 * cardPop);
  ctx.translate(-(box.x + box.w / 2), -(box.y + box.h / 2));

  // بطاقة النموذج البيضاء
  drawFastCardShadow(ctx, box.x, box.y, box.w, box.h, 36);
  roundRect(ctx, box.x, box.y, box.w, box.h, 36);
  ctx.fillStyle = "#ffffff";
  ctx.fill();

  const pad = isPortrait ? 52 : 54;
  const rx = box.x + box.w - pad;
  const lx = box.x + pad;
  const iw = box.w - pad * 2;
  let cy = box.y + pad;

  // عنوان النموذج
  drawSallatakMark(ctx, rx - 56, cy, 56);
  ctx.textAlign = "right";
  ctx.fillStyle = "#0f172a";
  ctx.font = `900 ${isPortrait ? 34 : 32}px ${FONT_STACK}`;
  ctx.fillText("تجهيز متجرك الجديد", rx - 74, cy + 20);
  ctx.fillStyle = "#64748b";
  ctx.font = `600 ${isPortrait ? 21 : 19}px ${FONT_STACK}`;
  ctx.fillText("أكمل البيانات التالية للانطلاق فوراً", rx - 74, cy + 50);

  cy += isPortrait ? 118 : 102;

  // حقل اسم المتجر مع تأثير الكتابة التدريجية
  const fullStoreName = "متجر الأناقة";
  const typedLen = Math.floor(
    seg(localT, 0.55, 1.15) * fullStoreName.length
  );
  const visibleName = fullStoreName.slice(0, typedLen);

  ctx.fillStyle = "#334155";
  ctx.font = `800 22px ${FONT_STACK}`;
  ctx.fillText("اسم المتجر", rx, cy);
  cy += 22;

  const fieldH = isPortrait ? 78 : 68;
  roundRect(ctx, lx, cy, iw, fieldH, 18);
  ctx.fillStyle = "#f8fafc";
  ctx.fill();
  ctx.strokeStyle = typedLen > 0 ? "#10b981" : "#e2e8f0";
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.fillStyle = "#0f172a";
  ctx.font = `800 26px ${FONT_STACK}`;
  const cursor =
    typedLen < fullStoreName.length && Math.floor(localT * 6) % 2 === 0
      ? " |"
      : "";
  ctx.fillText(visibleName + cursor, rx - 24, cy + fieldH / 2);

  cy += fieldH + (isPortrait ? 44 : 34);

  // حقلان: المجال + العملة
  const catPop = easeOutCubic(seg(localT, 1.65, 0.5));
  const halfW = (iw - 22) / 2;

  // المجال (يمين)
  ctx.fillStyle = "#334155";
  ctx.font = `800 22px ${FONT_STACK}`;
  ctx.fillText("مجال المتجر", rx, cy);
  ctx.fillText("عملة المتجر", lx + halfW, cy);
  cy += 22;

  roundRect(ctx, rx - halfW, cy, halfW, fieldH, 18);
  ctx.fillStyle = catPop > 0.5 ? "#ecfdf5" : "#f8fafc";
  ctx.fill();
  ctx.strokeStyle = catPop > 0.5 ? "#10b981" : "#e2e8f0";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = "#065f46";
  ctx.font = `800 23px ${FONT_STACK}`;
  ctx.fillText("أزياء وملابس", rx - 22, cy + fieldH / 2);

  // العملة (يسار)
  roundRect(ctx, lx, cy, halfW, fieldH, 18);
  ctx.fillStyle = catPop > 0.5 ? "#ecfdf5" : "#f8fafc";
  ctx.fill();
  ctx.strokeStyle = catPop > 0.5 ? "#10b981" : "#e2e8f0";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = "#065f46";
  ctx.font = `800 23px ${FONT_STACK}`;
  ctx.fillText("ريال يمني / متعدد", lx + halfW - 22, cy + fieldH / 2);

  cy += fieldH + (isPortrait ? 48 : 36);

  // حقل رقم واتساب المتجر (بدلاً من إدخال رابط يدوي — الرابط يتولّد تلقائياً)
  const phonePop = easeOutCubic(seg(localT, 2.05, 0.55));
  ctx.save();
  ctx.globalAlpha *= clamp01(phonePop);
  ctx.textAlign = "right";
  ctx.fillStyle = "#334155";
  ctx.font = `800 22px ${FONT_STACK}`;
  ctx.fillText("رقم واتساب المتجر", rx, cy);
  cy += 22;

  const phoneFieldH = isPortrait ? 78 : 66;
  roundRect(ctx, lx, cy, iw, phoneFieldH, 18);
  ctx.fillStyle = "#f8fafc";
  ctx.fill();
  ctx.strokeStyle = "#10b981";
  ctx.lineWidth = 2;
  ctx.stroke();

  // شارة مفتاح الدولة
  const dialW = 112;
  roundRect(ctx, lx + 12, cy + 10, dialW, phoneFieldH - 20, 12);
  ctx.fillStyle = "#ecfdf5";
  ctx.fill();
  ctx.direction = "ltr";
  ctx.textAlign = "center";
  ctx.fillStyle = "#047857";
  ctx.font = `900 22px ${FONT_STACK}`;
  ctx.fillText("+967", lx + 12 + dialW / 2, cy + phoneFieldH / 2);

  // رقم الهاتف بتأثير كتابة خفيف
  const demoPhone = "777 123 456";
  const phoneLen = Math.floor(seg(localT, 2.15, 0.75) * demoPhone.length);
  ctx.textAlign = "left";
  ctx.fillStyle = "#0f172a";
  ctx.font = `800 ${isPortrait ? 26 : 24}px ${FONT_STACK}`;
  ctx.fillText(
    demoPhone.slice(0, phoneLen),
    lx + 12 + dialW + 20,
    cy + phoneFieldH / 2
  );
  ctx.direction = "rtl";
  ctx.restore();

  // بطاقة رابط المتجر المولّد تلقائياً (أرقام وحروف عشوائية) تنبثق فور الإنشاء
  const autoLinkPop = easeOutBack(seg(localT, 3.25, 0.6));
  const linkCardY = cy + phoneFieldH + (isPortrait ? 32 : 20);
  const linkCardH = isPortrait ? 124 : 98;
  ctx.save();
  ctx.globalAlpha *= clamp01(autoLinkPop);
  ctx.translate(box.x + box.w / 2, linkCardY + linkCardH / 2);
  ctx.scale(0.92 + 0.08 * autoLinkPop, 0.92 + 0.08 * autoLinkPop);
  ctx.translate(-(box.x + box.w / 2), -(linkCardY + linkCardH / 2));

  roundRect(ctx, lx, linkCardY, iw, linkCardH, 20);
  ctx.fillStyle = "#ecfdf5";
  ctx.fill();
  ctx.strokeStyle = "#10b981";
  ctx.lineWidth = 2.2;
  ctx.stroke();

  ctx.textAlign = "right";
  ctx.fillStyle = "#047857";
  ctx.font = `800 ${isPortrait ? 21 : 19}px ${FONT_STACK}`;
  ctx.fillText(
    "🔗 رابط متجرك الخاص (تولّد تلقائياً):",
    rx - 22,
    linkCardY + (isPortrait ? 36 : 30)
  );

  // شارة نسخ الرابط
  const copyW = isPortrait ? 156 : 146;
  const copyH = isPortrait ? 44 : 38;
  roundRect(
    ctx,
    rx - 22 - copyW,
    linkCardY + linkCardH - copyH - (isPortrait ? 18 : 14),
    copyW,
    copyH,
    12
  );
  ctx.fillStyle = "#059669";
  ctx.fill();
  ctx.textAlign = "center";
  ctx.fillStyle = "#ffffff";
  ctx.font = `800 ${isPortrait ? 19 : 17}px ${FONT_STACK}`;
  ctx.fillText(
    "نسخ الرابط ✓",
    rx - 22 - copyW / 2,
    linkCardY + linkCardH - copyH / 2 - (isPortrait ? 18 : 14)
  );

  // الرابط العشوائي المولّد تلقائياً (10 حروف وأرقام)
  ctx.direction = "ltr";
  ctx.textAlign = "left";
  ctx.fillStyle = "#064e3b";
  ctx.font = `900 ${isPortrait ? 27 : 25}px monospace`;
  ctx.fillText(
    "/store/k8m2p9x4q7",
    lx + 24,
    linkCardY + linkCardH - copyH / 2 - (isPortrait ? 18 : 14)
  );
  ctx.direction = "rtl";
  ctx.restore();

  // زر الإنشاء في الأسفل
  const btnY = box.y + box.h - pad - (isPortrait ? 86 : 74);
  const btnH = isPortrait ? 86 : 74;
  const btnGlow = seg(localT, 3.05, 0.4);
  roundRect(ctx, lx, btnY, iw, btnH, 22);
  ctx.fillStyle = btnGlow > 0.5 ? "#047857" : "#059669";
  ctx.fill();

  ctx.textAlign = "center";
  ctx.fillStyle = "#ffffff";
  ctx.font = `900 28px ${FONT_STACK}`;
  ctx.fillText(
    btnGlow > 0.5 ? "✓  تم تجهيز المتجر بنجاح!" : "إنشاء المتجر الآن",
    box.x + box.w / 2,
    btnY + btnH / 2
  );

  ctx.restore();
  ctx.restore();
}

// ============================================================================
// المشهد 3: الخطوة 2 — تخصيص هوية المتجر (10 - 15.5 ث)
// ============================================================================
const BRAND_PALETTES = [
  { name: "زمردي", primary: "#059669", dark: "#064e3b", soft: "#ecfdf5" },
  { name: "كحلي", primary: "#1e40af", dark: "#172554", soft: "#eff6ff" },
  { name: "عنابي", primary: "#9f1239", dark: "#4c0519", soft: "#fff1f2" },
  { name: "ذهبي", primary: "#d97706", dark: "#451a03", soft: "#fffbeb" },
];

function drawScene3Branding(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  isPortrait: boolean,
  localT: number
) {
  const alpha = sceneFadeAlpha(localT, 5.5);
  const paletteIdx = Math.min(
    BRAND_PALETTES.length - 1,
    Math.floor(localT / 1.25)
  );
  const pal = BRAND_PALETTES[paletteIdx];

  ctx.save();
  ctx.globalAlpha = alpha;

  drawStepHeader(
    ctx,
    w,
    h,
    isPortrait,
    localT,
    "الخطوة ٢ من ٤",
    "خصّص هويتك، وثّق متجرك وجدول عروضك",
    "ارفع شعارك وصورة الغلاف واختر لونك، وتميّز بشارة التوثيق وشريط عروض مجدول بعدّاد تنازلي.",
    [
      "شعار خاص وغلاف عريض + ألوان هوية متناسقة",
      "شريط إعلان مؤقت ومجدول بعدّاد تنازلي حي",
      "توثيق المتجر بشارة «متجر موثّق ✓» لزيادة الثقة",
    ],
    "#38bdf8"
  );

  const box = getMockupBox(w, h, isPortrait);
  const cardPop = easeOutBack(seg(localT, 0.2, 0.6));

  ctx.save();
  ctx.translate(box.x + box.w / 2, box.y + box.h / 2);
  ctx.scale(0.93 + 0.07 * cardPop, 0.93 + 0.07 * cardPop);
  ctx.translate(-(box.x + box.w / 2), -(box.y + box.h / 2));

  // إطار المعاينة الحية للمتجر
  drawFastCardShadow(ctx, box.x, box.y, box.w, box.h, 36);
  roundRect(ctx, box.x, box.y, box.w, box.h, 36);
  ctx.fillStyle = "#ffffff";
  ctx.fill();

  ctx.save();
  roundRect(ctx, box.x, box.y, box.w, box.h, 36);
  ctx.clip();

  // شريط الإعلان العلوي المجدول مع عدّاد تنازلي حي
  const annH = 60;
  ctx.fillStyle = pal.dark;
  ctx.fillRect(box.x, box.y, box.w, annH);

  // شارة العدّاد التنازلي يساراً
  const countdownSec = Math.max(0, 55 - Math.floor(localT));
  const countdownText = `04:18:${String(countdownSec).padStart(2, "0")}`;
  const pillW = 196;
  const pillH = 34;
  roundRect(ctx, box.x + 22, box.y + (annH - pillH) / 2, pillW, pillH, 999);
  ctx.fillStyle = "rgba(255,255,255,0.18)";
  ctx.fill();
  ctx.direction = "ltr";
  ctx.textAlign = "center";
  ctx.fillStyle = "#ffffff";
  ctx.font = `900 17px monospace`;
  ctx.fillText(`⏱ ${countdownText}`, box.x + 22 + pillW / 2, box.y + annH / 2 + 1);
  ctx.direction = "rtl";

  ctx.textAlign = "right";
  ctx.fillStyle = "#ffffff";
  ctx.font = `800 20px ${FONT_STACK}`;
  ctx.fillText(
    "📣  عرض اليوم: خصم 20% والتوصيل مجاني!",
    box.x + box.w - 28,
    box.y + annH / 2
  );

  // صورة غلاف المتجر المتدرجة
  const heroY = box.y + annH;
  const heroH = isPortrait ? 370 : 285;
  const hGrad = ctx.createLinearGradient(
    box.x,
    heroY,
    box.x + box.w,
    heroY + heroH
  );
  hGrad.addColorStop(0, pal.dark);
  hGrad.addColorStop(1, pal.primary);
  ctx.fillStyle = hGrad;
  ctx.fillRect(box.x, heroY, box.w, heroH);

  // زخارف ضوئية على الغلاف
  ctx.fillStyle = "rgba(255,255,255,0.12)";
  ctx.beginPath();
  ctx.arc(box.x + 120, heroY + 60, 130, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(box.x + box.w - 90, heroY + heroH - 20, 110, 0, Math.PI * 2);
  ctx.fill();

  // شعار المتجر داخل الغلاف
  const pad = 48;
  const logoS = isPortrait ? 110 : 96;
  const logoX = box.x + box.w - pad - logoS;
  const logoY = heroY + heroH / 2 - logoS / 2;

  roundRect(ctx, logoX, logoY, logoS, logoS, 28);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.textAlign = "center";
  ctx.fillStyle = pal.primary;
  ctx.font = `900 ${isPortrait ? 52 : 46}px ${FONT_STACK}`;
  ctx.fillText("أ", logoX + logoS / 2, logoY + logoS / 2 + 2);

  // اسم المتجر + شارة موثّق
  const textRight = logoX - 28;
  ctx.textAlign = "right";
  ctx.fillStyle = "#ffffff";
  ctx.font = `900 ${isPortrait ? 44 : 40}px ${FONT_STACK}`;
  ctx.fillText("متجر الأناقة", textRight, logoY + 34);

  ctx.fillStyle = "rgba(255,255,255,0.85)";
  ctx.font = `700 ${isPortrait ? 24 : 22}px ${FONT_STACK}`;
  ctx.fillText("أزياء وملابس · متجر موثّق ✓", textRight, logoY + 76);

  // زر تسوق الآن في يسار الغلاف
  const ctaW = 190;
  const ctaH = 56;
  roundRect(ctx, box.x + pad, heroY + heroH / 2 - ctaH / 2, ctaW, ctaH, 18);
  ctx.fillStyle = "rgba(255,255,255,0.22)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.4)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.textAlign = "center";
  ctx.fillStyle = "#ffffff";
  ctx.font = `800 22px ${FONT_STACK}`;
  ctx.fillText("تسوّق الآن", box.x + pad + ctaW / 2, heroY + heroH / 2);

  // قسم اختيار الألوان في الأسفل
  let sy = heroY + heroH + (isPortrait ? 56 : 42);
  ctx.textAlign = "right";
  ctx.fillStyle = "#0f172a";
  ctx.font = `900 26px ${FONT_STACK}`;
  ctx.fillText("اختر اللون الرئيسي لهوية متجرك:", box.x + box.w - pad, sy);

  sy += 46;
  const swGap = 20;
  const swW = (box.w - pad * 2 - swGap * 3) / 4;
  const swH = isPortrait ? 150 : 124;

  BRAND_PALETTES.forEach((p, idx) => {
    const sx = box.x + box.w - pad - swW - idx * (swW + swGap);
    const active = idx === paletteIdx;

    roundRect(ctx, sx, sy, swW, swH, 24);
    ctx.fillStyle = active ? p.soft : "#f8fafc";
    ctx.fill();
    ctx.strokeStyle = active ? p.primary : "#e2e8f0";
    ctx.lineWidth = active ? 3.5 : 1.5;
    ctx.stroke();

    // دائرة اللون
    const circleY = sy + swH * 0.4;
    ctx.beginPath();
    ctx.arc(sx + swW / 2, circleY, active ? 28 : 24, 0, Math.PI * 2);
    ctx.fillStyle = p.primary;
    ctx.fill();

    if (active) {
      ctx.textAlign = "center";
      ctx.fillStyle = "#ffffff";
      ctx.font = `900 24px ${FONT_STACK}`;
      ctx.fillText("✓", sx + swW / 2, circleY + 1);
    }

    ctx.textAlign = "center";
    ctx.fillStyle = active ? p.dark : "#475569";
    ctx.font = `800 22px ${FONT_STACK}`;
    ctx.fillText(p.name, sx + swW / 2, sy + swH * 0.78);
  });

  // معاينة زر الإضافة المتغيّر باللون
  const previewBtnY = sy + swH + (isPortrait ? 52 : 36);
  const previewH = isPortrait ? 130 : 106;
  roundRect(ctx, box.x + pad, previewBtnY, box.w - pad * 2, previewH, 24);
  ctx.fillStyle = "#f8fafc";
  ctx.fill();
  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.textAlign = "right";
  ctx.fillStyle = "#0f172a";
  ctx.font = `900 25px ${FONT_STACK}`;
  ctx.fillText("معاينة عناصر المتجر باللون المختار", box.x + box.w - pad - 26, previewBtnY + 38);
  ctx.fillStyle = pal.primary;
  ctx.font = `900 24px ${FONT_STACK}`;
  ctx.fillText(`لون الهوية النشط: ${pal.name}`, box.x + box.w - pad - 26, previewBtnY + previewH - 32);

  roundRect(
    ctx,
    box.x + pad + 24,
    previewBtnY + previewH / 2 - 28,
    185,
    56,
    16
  );
  ctx.fillStyle = pal.primary;
  ctx.fill();
  ctx.textAlign = "center";
  ctx.fillStyle = "#ffffff";
  ctx.font = `900 22px ${FONT_STACK}`;
  ctx.fillText("+ أضف للسلة", box.x + pad + 24 + 92.5, previewBtnY + previewH / 2);

  ctx.restore();
  ctx.restore();
  ctx.restore();
}

// ============================================================================
// المشهد 4: الخطوة 3 — الأقسام، الخيارات، الخصومات وإدارة المخزون (15.5 - 21 ث)
// ============================================================================
const DEMO_STORE_CATEGORIES = [
  { label: "الكل", kind: "default" },
  { label: "🏷️ العروض", kind: "deals" },
  { label: "🔥 الأكثر مبيعاً", kind: "best" },
  { label: "عبايات", kind: "default" },
  { label: "عطور", kind: "default" },
] as const;

const DEMO_PRODUCTS = [
  {
    code: "P-1001",
    name: "عباية حرير فاخرة",
    price: "16,000 ر.ي",
    oldPrice: "20,000",
    tag: "خصم 20%",
    tagBg: "#e11d48",
    bg: "#ecfdf5",
    emoji: "🧥",
    photos: 4,
    options: ["52", "54", "56", "58"],
    activeOpt: 1,
    stockText: "",
  },
  {
    code: "P-1002",
    name: "عطر عود ملكي",
    price: "14,500 ر.ي",
    oldPrice: "",
    tag: "🔥 الأكثر مبيعاً",
    tagBg: "#ea580c",
    bg: "#fdf2f8",
    emoji: "✨",
    photos: 3,
    options: ["50 مل", "100 مل"],
    activeOpt: 1,
    stockText: "",
  },
  {
    code: "P-1003",
    name: "حقيبة جلد أنيقة",
    price: "11,900 ر.ي",
    oldPrice: "14,000",
    tag: "خصم 15%",
    tagBg: "#e11d48",
    bg: "#eff6ff",
    emoji: "👜",
    photos: 5,
    options: ["أسود", "بيج", "كحلي"],
    activeOpt: 0,
    stockText: "",
  },
  {
    code: "P-1004",
    name: "ساعة كلاسيك فخمة",
    price: "18,000 ر.ي",
    oldPrice: "",
    tag: "جديد",
    tagBg: "#059669",
    bg: "#fffbeb",
    emoji: "⌚",
    photos: 2,
    options: [] as string[],
    activeOpt: -1,
    stockText: "متوفر · 12 قطعة",
  },
];

function drawScene4Products(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  isPortrait: boolean,
  localT: number
) {
  const alpha = sceneFadeAlpha(localT, 5.5);
  ctx.save();
  ctx.globalAlpha = alpha;

  drawStepHeader(
    ctx,
    w,
    h,
    isPortrait,
    localT,
    "الخطوة ٣ من ٤",
    "منتجات بصور سريعة، خيارات، خصومات ومخزون",
    "أضف حتى 5 صور فائقة السرعة لكل منتج، مع أقسام وخيارات (مقاس/لون) وخصومات وسجل مخزون ذكي.",
    [
      "حتى 5 صور سريعة التحميل لكل منتج (CDN)",
      "خيارات المقاسات والألوان + أسعار قبل وبعد الخصم",
      "ترقيم تلقائي وسجل مخزون (صادر / وارد)",
    ],
    "#f59e0b"
  );

  const box = getMockupBox(w, h, isPortrait);

  // 1) شريط الأقسام الأفقي الأنيق في أعلى المعاينة
  const catBarH = isPortrait ? 58 : 52;
  const catBarY = box.y;
  const catPop = easeOutCubic(seg(localT, 0.1, 0.45));
  const activeCatIdx =
    localT < 1.8 ? 0 : localT < 3.4 ? 1 : 3;

  ctx.save();
  ctx.globalAlpha = alpha * catPop;
  roundRect(ctx, box.x, catBarY, box.w, catBarH, 999);
  ctx.fillStyle = "rgba(255, 255, 255, 0.10)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.18)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  let pillRightX = box.x + box.w - 12;
  const pillH = isPortrait ? 40 : 36;
  const pillY = catBarY + (catBarH - pillH) / 2;
  ctx.font = `800 ${isPortrait ? 19 : 18}px ${FONT_STACK}`;

  DEMO_STORE_CATEGORIES.forEach((cat, idx) => {
    const textW = ctx.measureText(cat.label).width;
    const pw = Math.ceil(textW) + 34;
    const px = pillRightX - pw;
    if (px < box.x + 10) return;

    const isActive = idx === activeCatIdx;
    roundRect(ctx, px, pillY, pw, pillH, 999);
    if (isActive) {
      ctx.fillStyle = cat.kind === "deals" ? "#e11d48" : "#10b981";
    } else if (cat.kind === "deals") {
      ctx.fillStyle = "rgba(244, 63, 94, 0.20)";
    } else if (cat.kind === "best") {
      ctx.fillStyle = "rgba(249, 115, 22, 0.20)";
    } else {
      ctx.fillStyle = "rgba(255, 255, 255, 0.08)";
    }
    ctx.fill();

    ctx.textAlign = "center";
    ctx.fillStyle = isActive ? "#ffffff" : "#e2e8f0";
    ctx.fillText(cat.label, px + pw / 2, pillY + pillH / 2 + 1);

    pillRightX = px - 10;
  });
  ctx.restore();

  // 2) شبكة 4 منتجات تعرض الخيارات (مقاسات / أحجام / ألوان) والخصومات ورقم المنتج
  const cardsStartY = catBarY + catBarH + (isPortrait ? 18 : 14);
  const pad = 22;
  const cols = 2;
  const gap = isPortrait ? 22 : 18;
  const cardW = (box.w - gap) / cols;
  const cardH = isPortrait ? 388 : 292;

  DEMO_PRODUCTS.forEach((prod, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const delay = 0.22 + idx * 0.28;
    const pop = easeOutBack(seg(localT, delay, 0.52));
    if (pop <= 0.01) return;

    // RTL order: col 0 on right, col 1 on left
    const cx = box.x + (1 - col) * (cardW + gap);
    const cy = cardsStartY + row * (cardH + gap);

    ctx.save();
    ctx.globalAlpha = alpha * clamp01(pop);
    ctx.translate(cx + cardW / 2, cy + cardH / 2);
    ctx.scale(0.88 + 0.12 * pop, 0.88 + 0.12 * pop);
    ctx.translate(-(cx + cardW / 2), -(cy + cardH / 2));

    drawFastCardShadow(ctx, cx, cy, cardW, cardH, 26, "rgba(0,0,0,0.16)");
    roundRect(ctx, cx, cy, cardW, cardH, 26);
    ctx.fillStyle = "#ffffff";
    ctx.fill();

    // منطقة صورة المنتج
    const imgH = isPortrait ? 172 : 120;
    ctx.save();
    roundRect(ctx, cx, cy, cardW, cardH, 26);
    ctx.clip();
    ctx.fillStyle = prod.bg;
    ctx.fillRect(cx, cy, cardW, imgH);

    // أيقونة رمزية في الوسط
    ctx.textAlign = "center";
    ctx.font = `${isPortrait ? 68 : 54}px ${FONT_STACK}`;
    ctx.fillText(prod.emoji, cx + cardW / 2, cy + imgH / 2 + 4);

    // شارة أعلى اليمين (خصم / الأكثر مبيعاً / جديد)
    ctx.font = `800 15px ${FONT_STACK}`;
    const tagW = Math.max(92, Math.ceil(ctx.measureText(prod.tag).width) + 26);
    roundRect(ctx, cx + cardW - tagW - 14, cy + 14, tagW, 30, 999);
    ctx.fillStyle = prod.tagBg;
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.fillText(prod.tag, cx + cardW - 14 - tagW / 2, cy + 29);

    // رقم المنتج الثابت أعلى اليسار
    const codeW = 84;
    roundRect(ctx, cx + 14, cy + 14, codeW, 28, 9);
    ctx.fillStyle = "rgba(15,23,42,0.72)";
    ctx.fill();
    ctx.direction = "ltr";
    ctx.fillStyle = "#ffffff";
    ctx.font = `800 14px monospace`;
    ctx.fillText(prod.code, cx + 14 + codeW / 2, cy + 28);
    ctx.direction = "rtl";

    // شارة تعدد الصور أسفل اليسار
    roundRect(ctx, cx + 14, cy + imgH - 36, 86, 26, 999);
    ctx.fillStyle = "rgba(15,23,42,0.65)";
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = `700 13px ${FONT_STACK}`;
    ctx.fillText(`📷 ${prod.photos} صور`, cx + 57, cy + imgH - 23);
    ctx.restore();

    // اسم المنتج
    ctx.textAlign = "right";
    ctx.fillStyle = "#0f172a";
    ctx.font = `900 ${isPortrait ? 25 : 22}px ${FONT_STACK}`;
    ctx.fillText(prod.name, cx + cardW - pad, cy + imgH + (isPortrait ? 32 : 26));

    // صف شرائح الخيارات (المقاسات / الأحجام / الألوان) أو حالة المخزون
    const optRowY = cy + imgH + (isPortrait ? 58 : 48);
    if (prod.options.length > 0) {
      let ox = cx + cardW - pad;
      const chipH = isPortrait ? 32 : 26;
      ctx.font = `800 ${isPortrait ? 16 : 14}px ${FONT_STACK}`;

      prod.options.forEach((optLabel, oIdx) => {
        const ow = Math.max(42, Math.ceil(ctx.measureText(optLabel).width) + 20);
        const chipX = ox - ow;
        if (chipX < cx + pad) return;

        const isSel = oIdx === prod.activeOpt;
        roundRect(ctx, chipX, optRowY, ow, chipH, 9);
        ctx.fillStyle = isSel ? "#059669" : "#f1f5f9";
        ctx.fill();
        if (!isSel) {
          ctx.strokeStyle = "#e2e8f0";
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }
        ctx.textAlign = "center";
        ctx.fillStyle = isSel ? "#ffffff" : "#475569";
        ctx.fillText(optLabel, chipX + ow / 2, optRowY + chipH / 2 + 1);
        ox = chipX - 8;
      });
    } else {
      ctx.textAlign = "right";
      ctx.fillStyle = "#059669";
      ctx.font = `800 ${isPortrait ? 19 : 17}px ${FONT_STACK}`;
      ctx.fillText(prod.stockText, cx + cardW - pad, optRowY + 14);
    }

    // صف السعر (+ السعر القديم مشطوباً) + زر الإجراء
    const footerCenterY = cy + cardH - (isPortrait ? 44 : 34);
    ctx.textAlign = "right";
    ctx.fillStyle = "#047857";
    ctx.font = `900 ${isPortrait ? 23 : 20}px ${FONT_STACK}`;
    ctx.fillText(prod.price, cx + cardW - pad, footerCenterY - (prod.oldPrice ? 10 : 0));

    if (prod.oldPrice) {
      ctx.fillStyle = "#94a3b8";
      ctx.font = `700 ${isPortrait ? 17 : 15}px ${FONT_STACK}`;
      const oldY = footerCenterY + (isPortrait ? 14 : 11);
      ctx.fillText(prod.oldPrice, cx + cardW - pad, oldY);
      const oldW = ctx.measureText(prod.oldPrice).width;
      ctx.beginPath();
      ctx.moveTo(cx + cardW - pad, oldY);
      ctx.lineTo(cx + cardW - pad - oldW, oldY);
      ctx.strokeStyle = "#94a3b8";
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    // زر الإجراء (اختر الخيارات / + أضف)
    const hasOpts = prod.options.length > 0;
    const btnW = hasOpts ? (isPortrait ? 142 : 130) : 96;
    const btnH = isPortrait ? 42 : 36;
    roundRect(ctx, cx + pad, footerCenterY - btnH / 2, btnW, btnH, 11);
    ctx.fillStyle = "#059669";
    ctx.fill();
    ctx.textAlign = "center";
    ctx.fillStyle = "#ffffff";
    ctx.font = `800 ${isPortrait ? 17 : 15}px ${FONT_STACK}`;
    ctx.fillText(
      hasOpts ? "اختر الخيارات" : "+ أضف",
      cx + pad + btnW / 2,
      footerCenterY + 1
    );

    ctx.restore();
  });

  // 3) شريط سجل حركة المخزون الذكي برقم المنتج أسفل البطاقات
  const barPop = easeOutCubic(seg(localT, 2.0, 0.6));
  const barY = cardsStartY + cardH * 2 + gap + (isPortrait ? 20 : 14);
  const barH = isPortrait ? 92 : 74;
  ctx.save();
  ctx.globalAlpha = alpha * barPop;
  roundRect(ctx, box.x, barY + (1 - barPop) * 18, box.w, barH, 22);
  ctx.fillStyle = "rgba(16, 185, 129, 0.16)";
  ctx.fill();
  ctx.strokeStyle = "rgba(52, 211, 153, 0.5)";
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.fillStyle = "#ecfdf5";
  ctx.font = `800 ${isPortrait ? 24 : 22}px ${FONT_STACK}`;
  ctx.fillText(
    "📦 سجل مخزون برقم المنتج (P-1001): خصم تلقائي وتنبيه نفاد فوري",
    box.x + box.w / 2,
    barY + barH / 2 + (1 - barPop) * 18
  );
  ctx.restore();

  ctx.restore();
}

// ============================================================================
// المشهد 5: الخطوة 4 — فاتورة رقمية للعميل + تنبيه فوري للتاجر (21 - 27 ث)
// ============================================================================
function drawScene5Orders(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  isPortrait: boolean,
  localT: number
) {
  const alpha = sceneFadeAlpha(localT, 6.0);
  ctx.save();
  ctx.globalAlpha = alpha;

  drawStepHeader(
    ctx,
    w,
    h,
    isPortrait,
    localT,
    "الخطوة ٤ من ٤",
    "فاتورة رقمية وتنبيه فوري على تطبيق جوالك",
    "يحصل العميل على فاتورة أنيقة وتتبع مباشر لطلبه، ويصلك إشعار فوري على تطبيق الأندرويد والويب.",
    [
      "إشعار لحظي على تطبيق الأندرويد ولوحة التحكم",
      "فاتورة رقمية قابلة للحفظ + إرسال عبر واتساب",
      "رابط تتبع مباشر لحالة الطلب لعملائك",
    ],
    "#34d399"
  );

  const box = getMockupBox(w, h, isPortrait);

  // إشعار فوري للتاجر ينزلق من الأعلى
  const alertPop = easeOutBack(seg(localT, 1.45, 0.65));
  const alertH = isPortrait ? 120 : 104;
  const alertY = box.y;

  ctx.save();
  ctx.globalAlpha = alpha * clamp01(alertPop);
  const slideY = (1 - alertPop) * -45;
  drawFastCardShadow(
    ctx,
    box.x,
    alertY + slideY,
    box.w,
    alertH,
    26,
    "rgba(16, 185, 129, 0.25)"
  );
  roundRect(ctx, box.x, alertY + slideY, box.w, alertH, 26);
  ctx.fillStyle = "#064e3b";
  ctx.fill();
  ctx.strokeStyle = "#34d399";
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // جرس نابض
  ctx.beginPath();
  ctx.arc(box.x + box.w - 58, alertY + slideY + alertH / 2, 28, 0, Math.PI * 2);
  ctx.fillStyle = "#10b981";
  ctx.fill();
  ctx.textAlign = "center";
  ctx.fillStyle = "#ffffff";
  ctx.font = `900 28px ${FONT_STACK}`;
  ctx.fillText("🔔", box.x + box.w - 58, alertY + slideY + alertH / 2 + 2);

  ctx.textAlign = "right";
  ctx.fillStyle = "#6ee7b7";
  ctx.font = `800 19px ${FONT_STACK}`;
  ctx.fillText("تنبيه فوري على تطبيق الأندرويد والويب", box.x + box.w - 104, alertY + slideY + 34);

  ctx.fillStyle = "#ffffff";
  ctx.font = `900 ${isPortrait ? 27 : 25}px ${FONT_STACK}`;
  ctx.fillText(
    "وصل طلب جديد #A4F9C2 من عبدالله محمد الآن!",
    box.x + box.w - 104,
    alertY + slideY + 72
  );
  ctx.restore();

  // بطاقة الفاتورة الرقمية للعميل
  const recPop = easeOutBack(seg(localT, 0.25, 0.65));
  const recY = box.y + alertH + 28;
  const recH = box.h - alertH - 28;

  ctx.save();
  ctx.globalAlpha = alpha * clamp01(recPop);
  ctx.translate(box.x + box.w / 2, recY + recH / 2);
  ctx.scale(0.92 + 0.08 * recPop, 0.92 + 0.08 * recPop);
  ctx.translate(-(box.x + box.w / 2), -(recY + recH / 2));

  drawFastCardShadow(ctx, box.x, recY, box.w, recH, 34);
  roundRect(ctx, box.x, recY, box.w, recH, 34);
  ctx.fillStyle = "#ffffff";
  ctx.fill();

  ctx.save();
  roundRect(ctx, box.x, recY, box.w, recH, 34);
  ctx.clip();

  // رأس الفاتورة
  const hdrH = isPortrait ? 195 : 152;
  const hdrGrad = ctx.createLinearGradient(box.x, recY, box.x + box.w, recY + hdrH);
  hdrGrad.addColorStop(0, "#064e3b");
  hdrGrad.addColorStop(1, "#059669");
  ctx.fillStyle = hdrGrad;
  ctx.fillRect(box.x, recY, box.w, hdrH);

  const pad = 44;
  ctx.textAlign = "right";
  ctx.fillStyle = "#ffffff";
  ctx.font = `900 ${isPortrait ? 38 : 34}px ${FONT_STACK}`;
  ctx.fillText("✓  تم استلام طلبك بنجاح!", box.x + box.w - pad, recY + 58);

  ctx.fillStyle = "rgba(255,255,255,0.86)";
  ctx.font = `700 ${isPortrait ? 23 : 21}px ${FONT_STACK}`;
  ctx.fillText("فاتورة طلب إلكترونية · متجر الأناقة", box.x + box.w - pad, recY + 104);

  // رقم الطلب
  roundRect(ctx, box.x + pad, recY + hdrH / 2 - 34, 195, 68, 18);
  ctx.fillStyle = "rgba(255,255,255,0.18)";
  ctx.fill();
  ctx.textAlign = "center";
  ctx.fillStyle = "rgba(255,255,255,0.85)";
  ctx.font = `700 15px ${FONT_STACK}`;
  ctx.fillText("رقم الطلب", box.x + pad + 97.5, recY + hdrH / 2 - 12);
  ctx.direction = "ltr";
  ctx.fillStyle = "#ffffff";
  ctx.font = `900 24px ${FONT_STACK}`;
  ctx.fillText("#A4F9C2", box.x + pad + 97.5, recY + hdrH / 2 + 15);
  ctx.direction = "rtl";

  // صفوف الفاتورة (توضح الخيارات المختارة ورقم المنتج)
  const items = [
    ["عباية حرير فاخرة", "المقاس: 54 · P-1001", "× 1"],
    ["عطر عود ملكي", "حجم العبوة: 100 مل · P-1002", "× 1"],
  ];
  let iy = recY + hdrH + (isPortrait ? 48 : 34);
  const rowH = isPortrait ? 92 : 76;
  items.forEach(([name, metaText, qty]) => {
    roundRect(ctx, box.x + pad, iy, box.w - pad * 2, rowH, 18);
    ctx.fillStyle = "#f8fafc";
    ctx.fill();
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.textAlign = "right";
    ctx.fillStyle = "#0f172a";
    ctx.font = `800 ${isPortrait ? 24 : 22}px ${FONT_STACK}`;
    ctx.fillText(name, box.x + box.w - pad - 22, iy + (isPortrait ? 32 : 26));

    ctx.fillStyle = "#64748b";
    ctx.font = `700 ${isPortrait ? 18 : 16}px ${FONT_STACK}`;
    ctx.fillText(metaText, box.x + box.w - pad - 22, iy + (isPortrait ? 64 : 53));

    ctx.textAlign = "left";
    ctx.fillStyle = "#059669";
    ctx.font = `900 24px ${FONT_STACK}`;
    ctx.fillText(qty, box.x + pad + 24, iy + rowH / 2);

    iy += rowH + (isPortrait ? 18 : 14);
  });

  // أزرار الفاتورة (حفظ صورة + تتبع الطلب)
  const actY = recY + recH - pad - (isPortrait ? 82 : 70);
  const actH = isPortrait ? 82 : 70;
  const half = (box.w - pad * 2 - 20) / 2;

  // زر حفظ الفاتورة كصورة
  const dlPulse = seg(localT, 2.7, 0.5);
  roundRect(ctx, box.x + box.w - pad - half, actY, half, actH, 20);
  ctx.fillStyle = dlPulse > 0.5 ? "#047857" : "#059669";
  ctx.fill();
  ctx.textAlign = "center";
  ctx.fillStyle = "#ffffff";
  ctx.font = `900 ${isPortrait ? 23 : 22}px ${FONT_STACK}`;
  ctx.fillText(
    "⬇  حفظ الفاتورة كصورة",
    box.x + box.w - pad - half / 2,
    actY + actH / 2
  );

  // زر تتبع الطلب
  roundRect(ctx, box.x + pad, actY, half, actH, 20);
  ctx.fillStyle = "#ecfdf5";
  ctx.fill();
  ctx.strokeStyle = "#10b981";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = "#065f46";
  ctx.font = `900 ${isPortrait ? 23 : 22}px ${FONT_STACK}`;
  ctx.fillText("🔍  تتبع حالة الطلب", box.x + pad + half / 2, actY + actH / 2);

  ctx.restore();
  ctx.restore();
  ctx.restore();
}

// ============================================================================
// المشهد 6: الخاتمة والدعوة لاتخاذ إجراء (27 - 32 ث)
// ============================================================================
function drawScene6CTA(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  isPortrait: boolean,
  localT: number
) {
  const alpha = easeOutCubic(localT / 0.45);
  ctx.save();
  ctx.globalAlpha = alpha;

  const cx = w / 2;
  const logoPop = easeOutBack(seg(localT, 0.1, 0.65));
  const titlePop = easeOutCubic(seg(localT, 0.45, 0.6));
  const btnPop = easeOutBack(seg(localT, 1.0, 0.65));

  const logoSize = isPortrait ? 176 : 156;
  const logoY = isPortrait ? h * 0.22 : h * 0.18;

  ctx.save();
  ctx.translate(cx, logoY + logoSize / 2);
  ctx.scale(logoPop, logoPop);
  drawSallatakMark(ctx, -logoSize / 2, -logoSize / 2, logoSize);
  ctx.restore();

  // اسم العلامة
  ctx.save();
  ctx.globalAlpha = alpha * titlePop;
  ctx.textAlign = "center";
  ctx.fillStyle = "#ffffff";
  ctx.font = `900 ${isPortrait ? 72 : 66}px ${FONT_STACK}`;
  ctx.fillText("سلتك", cx, logoY + logoSize + (isPortrait ? 84 : 74));

  ctx.fillStyle = "#34d399";
  ctx.font = `800 ${isPortrait ? 26 : 24}px ${FONT_STACK}`;
  ctx.direction = "ltr";
  ctx.fillText("S A L L A T A K", cx, logoY + logoSize + (isPortrait ? 136 : 120));
  ctx.direction = "rtl";

  // العنوان الرئيسي للخاتمة
  const headY = logoY + logoSize + (isPortrait ? 245 : 210);
  ctx.fillStyle = "#ffffff";
  ctx.font = `900 ${isPortrait ? 60 : 62}px ${FONT_STACK}`;
  drawWrappedText(
    ctx,
    "ابدأ متجرك الإلكتروني مجاناً اليوم",
    cx,
    headY,
    isPortrait ? w - 120 : 1240,
    80,
    "center"
  );

  // توضيح الباقة المجانية + تطبيق الأندرويد
  const subY = headY + (isPortrait ? 165 : 104);
  ctx.fillStyle = "#cbd5e1";
  ctx.font = `700 ${isPortrait ? 31 : 29}px ${FONT_STACK}`;
  drawWrappedText(
    ctx,
    "تجربة احترافية مجانية + تطبيق أندرويد متكامل… وطوّر متجرك كلما نمت تجارتك",
    cx,
    subY,
    isPortrait ? w - 140 : 1160,
    48,
    "center"
  );
  ctx.restore();

  // زر الدعوة لاتخاذ إجراء (CTA)
  const btnY = subY + (isPortrait ? 155 : 112);
  const btnW = isPortrait ? 520 : 460;
  const btnH = isPortrait ? 104 : 92;
  const pulse = 1 + Math.sin(localT * 4) * 0.025;

  ctx.save();
  ctx.globalAlpha = alpha * clamp01(btnPop);
  ctx.translate(cx, btnY + btnH / 2);
  ctx.scale(btnPop * pulse, btnPop * pulse);

  roundRect(ctx, -btnW / 2 - 4, -btnH / 2 + 8, btnW + 8, btnH + 4, 30);
  ctx.fillStyle = "rgba(16, 185, 129, 0.28)";
  ctx.fill();
  roundRect(ctx, -btnW / 2, -btnH / 2, btnW, btnH, 28);
  const ctaGrad = ctx.createLinearGradient(-btnW / 2, 0, btnW / 2, 0);
  ctaGrad.addColorStop(0, "#10b981");
  ctaGrad.addColorStop(1, "#059669");
  ctx.fillStyle = ctaGrad;
  ctx.fill();

  ctx.textAlign = "center";
  ctx.fillStyle = "#ffffff";
  ctx.font = `900 ${isPortrait ? 36 : 34}px ${FONT_STACK}`;
  ctx.fillText("أنشئ متجرك الآن  ←", 0, 2);
  ctx.restore();

  ctx.restore();
}

// ============================================================================
// الدالة الرئيسية لرسم أي إطار زمني بدقة كاملة
// ============================================================================
export function renderPromoFrame(
  ctx: CanvasRenderingContext2D,
  aspect: PromoAspectRatio,
  timeSec: number,
  outputSize?: { width: number; height: number }
) {
  const { width: w, height: h } = getDimensionsForAspect(aspect, "1080p");
  const isPortrait = aspect === "9:16";
  const t = Math.max(0, Math.min(PROMO_TOTAL_DURATION, timeSec));
  const scene = getSceneAtTime(t);
  const localT = t - scene.startSec;

  ctx.save();
  if (outputSize && (outputSize.width !== w || outputSize.height !== h)) {
    ctx.scale(outputSize.width / w, outputSize.height / h);
  }
  ctx.direction = "rtl";
  ctx.textBaseline = "middle";

  const accentByScene = [
    "#10b981",
    "#10b981",
    "#38bdf8",
    "#f59e0b",
    "#10b981",
    "#10b981",
  ];
  drawBackdrop(ctx, aspect, w, h, t, accentByScene[scene.index] || "#10b981");

  if (scene.index > 0 && scene.index < 5) {
    drawTopBrandBar(ctx, w, isPortrait, scene.index);
  }

  switch (scene.index) {
    case 0:
      drawScene1Hook(ctx, w, h, isPortrait, localT);
      break;
    case 1:
      drawScene2Setup(ctx, w, h, isPortrait, localT);
      break;
    case 2:
      drawScene3Branding(ctx, w, h, isPortrait, localT);
      break;
    case 3:
      drawScene4Products(ctx, w, h, isPortrait, localT);
      break;
    case 4:
      drawScene5Orders(ctx, w, h, isPortrait, localT);
      break;
    default:
      drawScene6CTA(ctx, w, h, isPortrait, localT);
      break;
  }

  drawBottomProgressLine(ctx, w, h, t);
  ctx.restore();
}
