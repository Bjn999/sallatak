import {
  clamp01,
  drawBackdrop,
  drawBottomProgressLine,
  drawFastCardShadow,
  drawSallatakMark,
  drawStepHeader,
  drawTopBrandBar,
  drawWrappedText,
  easeOutBack,
  easeOutCubic,
  FONT_STACK,
  getDimensionsForAspect,
  getMockupBox,
  roundRect,
  sceneFadeAlpha,
  seg,
  type PromoAspectRatio,
  type PromoSceneMeta,
} from "@/lib/promo-video-renderer";

export const WORKFLOW_TOTAL_DURATION = 48;

export const WORKFLOW_SCENES: PromoSceneMeta[] = [
  {
    index: 0,
    id: "wf-intro",
    startSec: 0,
    endSec: 5,
    title: "رحلة العمل الكاملة داخل منصة سلتك",
    shortLabel: "المقدمة",
    voiceover:
      "كيف تعمل منصة سلتك فعلياً كل يوم؟ شاهد الرحلة الكاملة من إدارة متجرك على الويب وتطبيق الأندرويد حتى طلب العميل وإتمامه بنجاح!",
  },
  {
    index: 1,
    id: "wf-dashboard",
    startSec: 5,
    endSec: 11,
    title: "١. لوحة التحكم وتطبيق الأندرويد المتزامن",
    shortLabel: "١. لوحة التحكم",
    voiceover:
      "من لوحة التحكم أو تطبيق سلتك للأندرويد، تتابع مبيعاتك اليومية والطلبات الجديدة وحالة مخزونك، وتنسخ رابط متجرك لمشاركته بضغطة واحدة.",
  },
  {
    index: 2,
    id: "wf-inventory",
    startSec: 11,
    endSec: 18,
    title: "٢. إدارة المنتجات، الخيارات وسجل المخزون",
    shortLabel: "٢. المنتجات والمخزون",
    voiceover:
      "تضيف منتجاتك بحتى 5 صور سريعة، وتضبط الأقسام وخيارات المقاس واللون والخصومات، مع سجل مخزون تلقائي يوثّق كل حركة صادر ووارد.",
  },
  {
    index: 3,
    id: "wf-storefront",
    startSec: 18,
    endSec: 25,
    title: "٣. تجربة تسوّق سريعة للعميل بدون تسجيل حساب",
    shortLabel: "٣. تصفح العميل",
    voiceover:
      "يدخل عميلك إلى رابط متجرك من جواله فيتصفح الأقسام والعروض، يختار المقاس واللون والكمية ويضيف للسلة بسلاسة دون الحاجة لإنشاء حساب.",
  },
  {
    index: 4,
    id: "wf-invoice",
    startSec: 25,
    endSec: 31,
    title: "٤. إرسال الطلب، الفاتورة الرقمية وواتساب",
    shortLabel: "٤. الفاتورة وواتساب",
    voiceover:
      "يُدخل العميل اسمه ورقمه وعنوانه فقط؛ لتصدر له فاتورة رقمية منظّمة قابلة للحفظ كصورة، مع زر جاهز لإرسال تفاصيل الطلب عبر واتساب.",
  },
  {
    index: 5,
    id: "wf-fulfillment",
    startSec: 31,
    endSec: 38,
    title: "٥. تنبيه فوري للتاجر، تحديث الحالة وخصم المخزون",
    shortLabel: "٥. إدارة الطلب",
    voiceover:
      "في نفس اللحظة يرن جوالك بتنبيه الطلب الجديد! تراجع الطلب وتعدّل الأصناف أو المرتجعات عند الحاجة، وتحدّث حالته ليُخصم المخزون تلقائياً.",
  },
  {
    index: 6,
    id: "wf-tracking-crm",
    startSec: 38,
    endSec: 43,
    title: "٦. تتبع مباشر للعميل وسجل عملاء متكامل",
    shortLabel: "٦. التتبع والعملاء",
    voiceover:
      "يتابع عميلك حالة طلبه لحظة بلحظة عبر رابط التتبع، وتحتفظ سلتك بسجل عملائك وإجمالي مشترياتهم لتبني علاقة دائمة ومبيعات متكررة.",
  },
  {
    index: 7,
    id: "wf-cta",
    startSec: 43,
    endSec: 48,
    title: "أدر متجرك باحترافية… ابدأ مجاناً اليوم",
    shortLabel: "ابدأ الآن",
    voiceover:
      "إدارة أذكى، وقت أقل، ومبيعات أكثر! ابدأ متجرك على سلتك اليوم مجاناً واستفد من التجربة الاحترافية وتطبيق الأندرويد.",
  },
];

export function getWorkflowSceneAtTime(timeSec: number): PromoSceneMeta {
  const clamped = Math.max(
    0,
    Math.min(WORKFLOW_TOTAL_DURATION - 0.001, timeSec)
  );
  return (
    WORKFLOW_SCENES.find((s) => clamped >= s.startSec && clamped < s.endSec) ||
    WORKFLOW_SCENES[WORKFLOW_SCENES.length - 1]
  );
}

// ============================================================================
// المشهد 1: المقدمة التفصيلية (0 - 5 ث)
// ============================================================================
function drawWorkflowIntro(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  isPortrait: boolean,
  localT: number
) {
  const alpha = sceneFadeAlpha(localT, 5);
  ctx.save();
  ctx.globalAlpha = alpha;

  const cx = w / 2;
  const logoPop = easeOutBack(seg(localT, 0.1, 0.65));
  const titlePop = easeOutCubic(seg(localT, 0.45, 0.65));
  const cardsPop = easeOutCubic(seg(localT, 1.15, 0.7));

  const logoSize = isPortrait ? 150 : 134;
  const logoY = isPortrait ? h * 0.18 : h * 0.14;

  ctx.save();
  ctx.translate(cx, logoY + logoSize / 2);
  ctx.scale(logoPop, logoPop);
  drawSallatakMark(ctx, -logoSize / 2, -logoSize / 2, logoSize);
  ctx.restore();

  // شارة الدليل التفصيلي
  const badgeY = logoY + logoSize + (isPortrait ? 48 : 34);
  ctx.save();
  ctx.globalAlpha = alpha * titlePop;
  const badgeW = isPortrait ? 560 : 580;
  const badgeH = 52;
  roundRect(ctx, cx - badgeW / 2, badgeY, badgeW, badgeH, 999);
  ctx.fillStyle = "rgba(56, 189, 248, 0.18)";
  ctx.fill();
  ctx.strokeStyle = "rgba(56, 189, 248, 0.45)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.fillStyle = "#7dd3fc";
  ctx.font = `800 ${isPortrait ? 24 : 23}px ${FONT_STACK}`;
  ctx.fillText(
    "🎬 الدليل التفصيلي لطريقة عمل منصة سلتك",
    cx,
    badgeY + badgeH / 2
  );

  // العنوان الرئيسي
  const headY = badgeY + (isPortrait ? 122 : 104) + (1 - titlePop) * 26;
  ctx.fillStyle = "#ffffff";
  ctx.font = `900 ${isPortrait ? 60 : 66}px ${FONT_STACK}`;
  drawWrappedText(
    ctx,
    "من إدارة المتجر إلى طلب العميل وإتمامه… خطوة بخطوة",
    cx,
    headY,
    isPortrait ? w - 120 : 1320,
    isPortrait ? 84 : 88,
    "center"
  );
  ctx.restore();

  // 3 مراحل بصرية رئيسية للرحلة
  const stages = [
    { icon: "📊", title: "١. إدارة المتجر", sub: "لوحة تحكم + تطبيق أندرويد" },
    { icon: "🛍️", title: "٢. تسوّق العميل", sub: "تصفح + سلة + فاتورة رقمية" },
    { icon: "✅", title: "٣. إتمام الطلب", sub: "تنبيه فوري + تتبع + مخزون" },
  ];

  const cardW = isPortrait ? 285 : 390;
  const cardH = isPortrait ? 180 : 165;
  const gap = isPortrait ? 22 : 32;
  const totalW = stages.length * cardW + (stages.length - 1) * gap;
  const startY = headY + (isPortrait ? 290 : 215);

  stages.forEach((st, idx) => {
    const p = easeOutBack(seg(localT, 1.15 + idx * 0.22, 0.6));
    const cardX = cx + totalW / 2 - cardW - idx * (cardW + gap); // RTL right-to-left
    ctx.save();
    ctx.globalAlpha = alpha * clamp01(p) * cardsPop;
    ctx.translate(cardX + cardW / 2, startY + cardH / 2);
    ctx.scale(0.9 + 0.1 * p, 0.9 + 0.1 * p);
    ctx.translate(-(cardX + cardW / 2), -(startY + cardH / 2));

    roundRect(ctx, cardX, startY, cardW, cardH, 26);
    ctx.fillStyle = "rgba(255, 255, 255, 0.08)";
    ctx.fill();
    ctx.strokeStyle =
      idx === 0
        ? "rgba(52, 211, 153, 0.45)"
        : idx === 1
        ? "rgba(56, 189, 248, 0.45)"
        : "rgba(251, 191, 36, 0.45)";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.font = `900 42px ${FONT_STACK}`;
    ctx.fillText(st.icon, cardX + cardW / 2, startY + 52);

    ctx.fillStyle = "#ffffff";
    ctx.font = `900 ${isPortrait ? 25 : 27}px ${FONT_STACK}`;
    ctx.fillText(st.title, cardX + cardW / 2, startY + 104);

    ctx.fillStyle = "#cbd5e1";
    ctx.font = `700 ${isPortrait ? 18 : 20}px ${FONT_STACK}`;
    ctx.fillText(st.sub, cardX + cardW / 2, startY + 140);
    ctx.restore();
  });

  ctx.restore();
}

// ============================================================================
// المشهد 2: لوحة التحكم وتطبيق الأندرويد (5 - 11 ث)
// ============================================================================
function drawWorkflowDashboard(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  isPortrait: boolean,
  localT: number
) {
  const alpha = sceneFadeAlpha(localT, 6);
  ctx.save();
  ctx.globalAlpha = alpha;

  drawStepHeader(
    ctx,
    w,
    h,
    isPortrait,
    localT,
    "المرحلة ١ من ٦",
    "لوحة تحكم ذكية على الويب وتطبيق الأندرويد",
    "راقب مبيعاتك والطلبات الجديدة والمخزون لحظياً من جهازك أو جوالك، وانسخ رابط متجرك للمشاركة فوراً.",
    [
      "إحصائيات فورية للمبيعات والطلبات والعملاء",
      "تزامن لحظي بين الموقع وتطبيق الأندرويد الرسمي",
      "نسخ ومشاركة رابط متجرك للعملاء بنقرة واحدة",
    ],
    "#34d399"
  );

  const box = getMockupBox(w, h, isPortrait);
  const pop = easeOutBack(seg(localT, 0.2, 0.6));

  ctx.save();
  ctx.translate(box.x + box.w / 2, box.y + box.h / 2);
  ctx.scale(0.94 + 0.06 * pop, 0.94 + 0.06 * pop);
  ctx.translate(-(box.x + box.w / 2), -(box.y + box.h / 2));

  drawFastCardShadow(ctx, box.x, box.y, box.w, box.h, 34);
  roundRect(ctx, box.x, box.y, box.w, box.h, 34);
  ctx.fillStyle = "#f8fafc";
  ctx.fill();

  // شريط علوي للوحة التاجر
  const hdrH = 82;
  roundRect(ctx, box.x, box.y, box.w, hdrH, 34);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.fillStyle = "#e2e8f0";
  ctx.fillRect(box.x, box.y + hdrH - 1, box.w, 1.5);

  drawSallatakMark(ctx, box.x + box.w - 72, box.y + 18, 46);
  ctx.textAlign = "right";
  ctx.fillStyle = "#0f172a";
  ctx.font = `900 24px ${FONT_STACK}`;
  ctx.fillText("متجر النخبة", box.x + box.w - 86, box.y + 34);
  ctx.fillStyle = "#059669";
  ctx.font = `700 16px ${FONT_STACK}`;
  ctx.fillText("لوحة التاجر · متزامن مع الأندرويد", box.x + box.w - 86, box.y + 60);

  // زر نسخ الرابط المتحرك
  const copied = localT > 2.4;
  roundRect(ctx, box.x + 24, box.y + 20, 175, 42, 14);
  ctx.fillStyle = copied ? "#059669" : "#ecfdf5";
  ctx.fill();
  ctx.textAlign = "center";
  ctx.fillStyle = copied ? "#ffffff" : "#047857";
  ctx.font = `800 17px ${FONT_STACK}`;
  ctx.fillText(copied ? "✓ تم نسخ الرابط" : "🔗 نسخ الرابط", box.x + 111, box.y + 42);

  // 3 بطاقات إحصائيات
  const kpis = [
    { label: "مبيعات اليوم", value: "42,500 ر.ي", color: "#059669", bg: "#ecfdf5" },
    { label: "طلبات جديدة", value: "7 طلبات", color: "#e11d48", bg: "#fff1f2" },
    { label: "العملاء", value: "128 عميل", color: "#0284c7", bg: "#f0f9ff" },
  ];
  const pad = 26;
  const kpiGap = 16;
  const kpiW = (box.w - pad * 2 - kpiGap * 2) / 3;
  const kpiY = box.y + hdrH + 24;
  const kpiH = 128;

  kpis.forEach((k, idx) => {
    const p = easeOutCubic(seg(localT, 0.45 + idx * 0.2, 0.5));
    const kx = box.x + box.w - pad - kpiW - idx * (kpiW + kpiGap);
    ctx.save();
    ctx.globalAlpha = alpha * p;
    roundRect(ctx, kx, kpiY, kpiW, kpiH, 22);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    roundRect(ctx, kx + kpiW - 56, kpiY + 16, 40, 10, 999);
    ctx.fillStyle = k.color;
    ctx.fill();

    ctx.textAlign = "right";
    ctx.fillStyle = "#64748b";
    ctx.font = `700 17px ${FONT_STACK}`;
    ctx.fillText(k.label, kx + kpiW - 16, kpiY + 54);

    ctx.fillStyle = "#0f172a";
    ctx.font = `900 ${isPortrait ? 24 : 26}px ${FONT_STACK}`;
    ctx.fillText(k.value, kx + kpiW - 16, kpiY + 94);
    ctx.restore();
  });

  // بطاقة رابط المتجر + تطبيق الأندرويد
  const linkCardY = kpiY + kpiH + 22;
  const linkCardH = 112;
  roundRect(ctx, box.x + pad, linkCardY, box.w - pad * 2, linkCardH, 24);
  ctx.fillStyle = "#0f172a";
  ctx.fill();

  ctx.textAlign = "right";
  ctx.fillStyle = "#34d399";
  ctx.font = `800 17px ${FONT_STACK}`;
  ctx.fillText("🌐 رابط متجرك المباشر للعملاء", box.x + box.w - pad - 22, linkCardY + 36);

  ctx.fillStyle = "#ffffff";
  ctx.font = `800 23px ${FONT_STACK}`;
  ctx.direction = "ltr";
  ctx.textAlign = "right";
  ctx.fillText("sallatak.xyz/store/alnokhba", box.x + box.w - pad - 22, linkCardY + 76);
  ctx.direction = "rtl";

  // شريط تطبيق الأندرويد السفلي
  const appBarY = linkCardY + linkCardH + 20;
  const appBarH = Math.max(96, box.y + box.h - appBarY - 24);
  roundRect(ctx, box.x + pad, appBarY, box.w - pad * 2, appBarH, 24);
  const appGrad = ctx.createLinearGradient(box.x + pad, appBarY, box.x + box.w - pad, appBarY);
  appGrad.addColorStop(0, "#059669");
  appGrad.addColorStop(1, "#0d9488");
  ctx.fillStyle = appGrad;
  ctx.fill();

  ctx.textAlign = "right";
  ctx.fillStyle = "#ffffff";
  ctx.font = `900 23px ${FONT_STACK}`;
  ctx.fillText("📱 تطبيق سلتك للأندرويد جاهز في جيبك", box.x + box.w - pad - 24, appBarY + appBarH * 0.36);

  ctx.fillStyle = "#d1fae5";
  ctx.font = `700 18px ${FONT_STACK}`;
  ctx.fillText("أضف منتجاتك، راجع طلباتك، واستقبل التنبيهات الفورية من أي مكان", box.x + box.w - pad - 24, appBarY + appBarH * 0.7);

  ctx.restore();
  ctx.restore();
}

// ============================================================================
// المشهد 3: إدارة المنتجات، الخيارات وسجل المخزون (11 - 18 ث)
// ============================================================================
function drawWorkflowInventory(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  isPortrait: boolean,
  localT: number
) {
  const alpha = sceneFadeAlpha(localT, 7);
  ctx.save();
  ctx.globalAlpha = alpha;

  drawStepHeader(
    ctx,
    w,
    h,
    isPortrait,
    localT,
    "المرحلة ٢ من ٦",
    "إدارة منتجات مرنة ومخزون ذكي بالتفصيل",
    "أضف حتى 5 صور فائقة السرعة للمنتج، وحدّد المقاسات والألوان والخصم، ودع النظام يوثّق حركة مخزونك تلقائياً.",
    [
      "حتى 5 صور سريعة التحميل عبر Cloudflare CDN",
      "خيارات متعددة (المقاس / اللون / الحجم) + سعر قبل وبعد الخصم",
      "سجل حركة مخزون (وارد / صادر) وتنبيه انخفاض الكمية",
    ],
    "#f59e0b"
  );

  const box = getMockupBox(w, h, isPortrait);
  drawFastCardShadow(ctx, box.x, box.y, box.w, box.h, 34);
  roundRect(ctx, box.x, box.y, box.w, box.h, 34);
  ctx.fillStyle = "#ffffff";
  ctx.fill();

  const pad = 28;
  // بطاقة منتج احترافية
  const prodY = box.y + pad;
  const prodH = isPortrait ? 290 : 250;
  roundRect(ctx, box.x + pad, prodY, box.w - pad * 2, prodH, 26);
  ctx.fillStyle = "#f8fafc";
  ctx.fill();
  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // صورة المنتج المصغرة + شارة 5 صور
  const imgSize = isPortrait ? 185 : 170;
  const imgX = box.x + box.w - pad - imgSize - 20;
  const imgY = prodY + 24;
  roundRect(ctx, imgX, imgY, imgSize, imgSize, 22);
  const imgGrad = ctx.createLinearGradient(imgX, imgY, imgX + imgSize, imgY + imgSize);
  imgGrad.addColorStop(0, "#fef3c7");
  imgGrad.addColorStop(1, "#fde68a");
  ctx.fillStyle = imgGrad;
  ctx.fill();

  ctx.textAlign = "center";
  ctx.font = `900 64px ${FONT_STACK}`;
  ctx.fillText("🧥", imgX + imgSize / 2, imgY + imgSize / 2 - 6);

  // شارة الخصم
  roundRect(ctx, imgX + 10, imgY + 10, 74, 30, 999);
  ctx.fillStyle = "#e11d48";
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.font = `900 16px ${FONT_STACK}`;
  ctx.fillText("-21%", imgX + 47, imgY + 26);

  // مؤشر 5 صور
  ctx.fillStyle = "#78350f";
  ctx.font = `800 15px ${FONT_STACK}`;
  ctx.fillText("📷 5 صور عالية السرعة", imgX + imgSize / 2, imgY + imgSize - 18);

  // تفاصيل المنتج (يسار الصورة)
  const infoRightX = imgX - 24;
  ctx.textAlign = "right";
  ctx.fillStyle = "#059669";
  ctx.font = `800 16px ${FONT_STACK}`;
  ctx.fillText("قسم: أزياء رجالية · كود #P-104", infoRightX, prodY + 42);

  ctx.fillStyle = "#0f172a";
  ctx.font = `900 28px ${FONT_STACK}`;
  ctx.fillText("جاكيت شتوي فاخر", infoRightX, prodY + 82);

  // السعر قبل وبعد الخصم
  ctx.fillStyle = "#059669";
  ctx.font = `900 27px ${FONT_STACK}`;
  ctx.fillText("9,500 ر.ي", infoRightX, prodY + 126);

  ctx.fillStyle = "#94a3b8";
  ctx.font = `700 19px ${FONT_STACK}`;
  ctx.fillText("بدلاً من 12,000 ر.ي", infoRightX - 145, prodY + 126);

  // خيارات المقاسات والألوان
  const sizes = ["XL", "L", "M", "S"];
  const activeSizeIdx = Math.floor(localT / 1.5) % sizes.length;
  let sx = infoRightX;
  for (let i = 0; i < sizes.length; i++) {
    const sw = 58;
    sx -= sw;
    roundRect(ctx, sx, prodY + 158, sw, 40, 12);
    const active = i === activeSizeIdx;
    ctx.fillStyle = active ? "#0f172a" : "#ffffff";
    ctx.fill();
    ctx.strokeStyle = active ? "#0f172a" : "#cbd5e1";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.fillStyle = active ? "#ffffff" : "#334155";
    ctx.font = `800 17px ${FONT_STACK}`;
    ctx.fillText(sizes[i], sx + sw / 2, prodY + 178);
    sx -= 10;
  }

  // سجل حركة المخزون التلقائي
  const logY = prodY + prodH + 22;
  const logH = Math.max(150, box.y + box.h - logY - pad);
  roundRect(ctx, box.x + pad, logY, box.w - pad * 2, logH, 24);
  ctx.fillStyle = "#0f172a";
  ctx.fill();

  ctx.textAlign = "right";
  ctx.fillStyle = "#fbbf24";
  ctx.font = `900 20px ${FONT_STACK}`;
  ctx.fillText("📦 سجل حركة المخزون التلقائي", box.x + box.w - pad - 22, logY + 34);

  const logs = [
    { text: "وارد مخزني جديد (توريد بضاعة)", delta: "+20", color: "#34d399" },
    { text: "صادر تلقائي — طلب مكتمل #K8M4P2", delta: "-2", color: "#fb7185" },
    { text: "الرصيد المتاح حالياً في المتجر", delta: "18 قطعة", color: "#38bdf8" },
  ];

  logs.forEach((row, i) => {
    const rp = easeOutCubic(seg(localT, 0.8 + i * 0.45, 0.5));
    const ry = logY + 72 + i * 38;
    ctx.save();
    ctx.globalAlpha = alpha * rp;
    ctx.textAlign = "right";
    ctx.fillStyle = "#e2e8f0";
    ctx.font = `700 18px ${FONT_STACK}`;
    ctx.fillText(`• ${row.text}`, box.x + box.w - pad - 24, ry);

    ctx.textAlign = "left";
    ctx.fillStyle = row.color;
    ctx.font = `900 19px ${FONT_STACK}`;
    ctx.fillText(row.delta, box.x + pad + 24, ry);
    ctx.restore();
  });

  ctx.restore();
}

// ============================================================================
// المشهد 4: تجربة العميل داخل المتجر (18 - 25 ث)
// ============================================================================
function drawWorkflowStorefront(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  isPortrait: boolean,
  localT: number
) {
  const alpha = sceneFadeAlpha(localT, 7);
  ctx.save();
  ctx.globalAlpha = alpha;

  drawStepHeader(
    ctx,
    w,
    h,
    isPortrait,
    localT,
    "المرحلة ٣ من ٦",
    "تجربة تسوّق سريعة للعميل بدون تسجيل حساب",
    "يفتح عميلك رابط متجرك مباشرة على الجوال، يتصفح الأقسام ويختار المقاس واللون ويضيف للسلة بثوانٍ.",
    [
      "واجهة جوال سريعة بهوية متجرك وشريط عروضك",
      "اختيار الخيارات والكمية وإضافة فورية للسلة",
      "بدون تحميل تطبيق أو إنشاء حساب للعميل",
    ],
    "#38bdf8"
  );

  const box = getMockupBox(w, h, isPortrait);
  drawFastCardShadow(ctx, box.x, box.y, box.w, box.h, 36);
  roundRect(ctx, box.x, box.y, box.w, box.h, 36);
  ctx.fillStyle = "#ffffff";
  ctx.fill();

  // شريط إعلان مجدول أعلى المتجر
  const annH = 48;
  roundRect(ctx, box.x, box.y, box.w, annH, 36);
  ctx.fillStyle = "#059669";
  ctx.fill();
  ctx.fillRect(box.x, box.y + 24, box.w, 24);
  ctx.textAlign = "center";
  ctx.fillStyle = "#ffffff";
  ctx.font = `800 18px ${FONT_STACK}`;
  ctx.fillText("🔥 توصيل مجاني اليوم · ينتهي خلال 04:12:35", box.x + box.w / 2, box.y + 25);

  // هيدر المتجر + شارة موثّق
  const stHdrY = box.y + annH + 18;
  ctx.textAlign = "right";
  ctx.fillStyle = "#0f172a";
  ctx.font = `900 26px ${FONT_STACK}`;
  ctx.fillText("متجر النخبة  ✓", box.x + box.w - 30, stHdrY + 18);

  roundRect(ctx, box.x + 28, stHdrY, 146, 36, 999);
  ctx.fillStyle = "#f0f9ff";
  ctx.fill();
  ctx.textAlign = "center";
  ctx.fillStyle = "#0284c7";
  ctx.font = `800 16px ${FONT_STACK}`;
  ctx.fillText("✓ متجر موثّق", box.x + 101, stHdrY + 18);

  // نافذة اختيار المنتج من العميل
  const cardY = stHdrY + 56;
  const cardH = isPortrait ? 255 : 230;
  roundRect(ctx, box.x + 26, cardY, box.w - 52, cardH, 26);
  ctx.fillStyle = "#f8fafc";
  ctx.fill();
  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.textAlign = "right";
  ctx.fillStyle = "#0f172a";
  ctx.font = `900 24px ${FONT_STACK}`;
  ctx.fillText("جاكيت شتوي فاخر · 9,500 ر.ي", box.x + box.w - 50, cardY + 42);

  ctx.fillStyle = "#475569";
  ctx.font = `700 18px ${FONT_STACK}`;
  ctx.fillText("الخيارات المختارة:  المقاس M  •  اللون زيتي  •  الكمية ×2", box.x + box.w - 50, cardY + 86);

  // زر الإضافة للسلة يتفاعل عند الثانية 2.2
  const added = localT > 2.2;
  const addScale = added ? 1 + Math.sin(seg(localT, 2.2, 0.5) * Math.PI) * 0.04 : 1;
  ctx.save();
  ctx.translate(box.x + box.w / 2, cardY + 165);
  ctx.scale(addScale, addScale);
  roundRect(ctx, -(box.w - 110) / 2, -32, box.w - 110, 64, 18);
  ctx.fillStyle = added ? "#059669" : "#0f172a";
  ctx.fill();
  ctx.textAlign = "center";
  ctx.fillStyle = "#ffffff";
  ctx.font = `900 22px ${FONT_STACK}`;
  ctx.fillText(
    added ? "✓ تمت الإضافة إلى السلة بنجاح!" : "🛒 أضف إلى السلة (19,000 ر.ي)",
    0,
    2
  );
  ctx.restore();

  // شريط السلة السفلي ينبض بعد الإضافة
  const cartPop = easeOutBack(seg(localT, 2.35, 0.6));
  const cartY = box.y + box.h - 102;
  ctx.save();
  ctx.globalAlpha = alpha * (0.35 + 0.65 * clamp01(cartPop));
  roundRect(ctx, box.x + 26, cartY, box.w - 52, 76, 22);
  ctx.fillStyle = "#064e3b";
  ctx.fill();

  ctx.textAlign = "right";
  ctx.fillStyle = "#ffffff";
  ctx.font = `900 21px ${FONT_STACK}`;
  ctx.fillText("🛒 سلة المشتريات (2 منتجات) · 19,000 ر.ي", box.x + box.w - 50, cartY + 39);

  roundRect(ctx, box.x + 42, cartY + 16, 155, 44, 14);
  ctx.fillStyle = "#10b981";
  ctx.fill();
  ctx.textAlign = "center";
  ctx.fillStyle = "#ffffff";
  ctx.font = `900 18px ${FONT_STACK}`;
  ctx.fillText("إتمام الطلب ←", box.x + 119, cartY + 39);
  ctx.restore();

  ctx.restore();
}

// ============================================================================
// المشهد 5: إرسال الطلب والفاتورة الرقمية + واتساب (25 - 31 ث)
// ============================================================================
function drawWorkflowInvoice(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  isPortrait: boolean,
  localT: number
) {
  const alpha = sceneFadeAlpha(localT, 6);
  ctx.save();
  ctx.globalAlpha = alpha;

  drawStepHeader(
    ctx,
    w,
    h,
    isPortrait,
    localT,
    "المرحلة ٤ من ٦",
    "إصدار فاتورة رقمية أنيقة وإرسال عبر واتساب",
    "يدخل العميل بياناته السريعة ويؤكد الطلب؛ لتصدر له فاتورة رقمية قابلة للحفظ مع ملخص جاهز لواتساب.",
    [
      "نموذج طلب سريع (الاسم + الجوال + العنوان فقط)",
      "فاتورة رقمية منظّمة برقم طلب وحفظ مباشر كصورة PNG",
      "إرسال ملخص الطلب عبر واتساب لمتجرك بضغطة زر",
    ],
    "#34d399"
  );

  const box = getMockupBox(w, h, isPortrait);
  const invPop = easeOutBack(seg(localT, 0.25, 0.65));

  ctx.save();
  ctx.translate(box.x + box.w / 2, box.y + box.h / 2);
  ctx.scale(0.93 + 0.07 * invPop, 0.93 + 0.07 * invPop);
  ctx.translate(-(box.x + box.w / 2), -(box.y + box.h / 2));

  drawFastCardShadow(ctx, box.x, box.y, box.w, box.h, 34);
  roundRect(ctx, box.x, box.y, box.w, box.h, 34);
  ctx.fillStyle = "#ffffff";
  ctx.fill();

  // ترويسة الفاتورة
  const hdrH = 110;
  roundRect(ctx, box.x, box.y, box.w, hdrH, 34);
  const hdrGrad = ctx.createLinearGradient(box.x, box.y, box.x + box.w, box.y + hdrH);
  hdrGrad.addColorStop(0, "#059669");
  hdrGrad.addColorStop(1, "#047857");
  ctx.fillStyle = hdrGrad;
  ctx.fill();
  ctx.fillRect(box.x, box.y + hdrH - 24, box.w, 24);

  ctx.textAlign = "right";
  ctx.fillStyle = "#ffffff";
  ctx.font = `900 28px ${FONT_STACK}`;
  ctx.fillText("✅ تم تأكيد طلبك بنجاح!", box.x + box.w - 32, box.y + 42);

  ctx.fillStyle = "#d1fae5";
  ctx.font = `800 19px ${FONT_STACK}`;
  ctx.fillText("فاتورة رقمية #K8M4P2 · العميل: سارة أحمد", box.x + box.w - 32, box.y + 80);

  // سطور الفاتورة
  const pad = 30;
  let y = box.y + hdrH + 34;
  const rows = [
    ["جاكيت شتوي فاخر (M · زيتي) ×2", "19,000 ر.ي"],
    ["العنوان: المكلا — شارع الستين", "توصيل محلي"],
    ["الإجمالي المطلوب", "19,000 ر.ي"],
  ];

  rows.forEach(([label, val], idx) => {
    const isTotal = idx === rows.length - 1;
    if (isTotal) {
      ctx.fillStyle = "#e2e8f0";
      ctx.fillRect(box.x + pad, y - 24, box.w - pad * 2, 1.5);
      y += 14;
    }
    ctx.textAlign = "right";
    ctx.fillStyle = isTotal ? "#0f172a" : "#334155";
    ctx.font = `${isTotal ? 900 : 700} ${isTotal ? 24 : 20}px ${FONT_STACK}`;
    ctx.fillText(label, box.x + box.w - pad, y);

    ctx.textAlign = "left";
    ctx.fillStyle = isTotal ? "#059669" : "#0f172a";
    ctx.font = `900 ${isTotal ? 26 : 20}px ${FONT_STACK}`;
    ctx.fillText(val, box.x + pad, y);
    y += 58;
  });

  // زرا الفاتورة وواتساب
  const btnsY = box.y + box.h - 102;
  const btnGap = 16;
  const btnW = (box.w - pad * 2 - btnGap) / 2;

  roundRect(ctx, box.x + box.w - pad - btnW, btnsY, btnW, 68, 18);
  ctx.fillStyle = "#25D366";
  ctx.fill();
  ctx.textAlign = "center";
  ctx.fillStyle = "#ffffff";
  ctx.font = `900 20px ${FONT_STACK}`;
  ctx.fillText("💬 إرسال عبر واتساب", box.x + box.w - pad - btnW / 2, btnsY + 35);

  roundRect(ctx, box.x + pad, btnsY, btnW, 68, 18);
  ctx.fillStyle = "#0f172a";
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.font = `900 20px ${FONT_STACK}`;
  ctx.fillText("📥 حفظ الفاتورة PNG", box.x + pad + btnW / 2, btnsY + 35);

  ctx.restore();
  ctx.restore();
}

// ============================================================================
// المشهد 6: التنبيه الفوري وإدارة الطلب والمخزون (31 - 38 ث)
// ============================================================================
function drawWorkflowFulfillment(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  isPortrait: boolean,
  localT: number
) {
  const alpha = sceneFadeAlpha(localT, 7);
  ctx.save();
  ctx.globalAlpha = alpha;

  drawStepHeader(
    ctx,
    w,
    h,
    isPortrait,
    localT,
    "المرحلة ٥ من ٦",
    "تنبيه فوري للتاجر وإدارة كاملة للطلب",
    "يرن جوالك فور وصول الطلب! تراجعه، تعدّل الأصناف أو المرتجعات بمرونة، وتحدّث حالته ليُخصم المخزون تلقائياً.",
    [
      "تنبيه فوري Push على تطبيق الأندرويد ولوحة الويب",
      "تغيير حالة الطلب (جديد ← تجهيز ← مكتمل) بنقرة",
      "دعم تعديل أصناف الطلب والمرتجعات وخصم المخزون آلياً",
    ],
    "#10b981"
  );

  const box = getMockupBox(w, h, isPortrait);

  // شريط التنبيه الفوري ينزلق من الأعلى
  const alertPop = easeOutBack(seg(localT, 0.35, 0.65));
  const alertH = 104;
  ctx.save();
  ctx.globalAlpha = alpha * clamp01(alertPop);
  const slideY = (1 - alertPop) * -36;
  roundRect(ctx, box.x, box.y + slideY, box.w, alertH, 24);
  ctx.fillStyle = "#064e3b";
  ctx.fill();
  ctx.strokeStyle = "#34d399";
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.textAlign = "right";
  ctx.fillStyle = "#6ee7b7";
  ctx.font = `800 18px ${FONT_STACK}`;
  ctx.fillText("🔔 تنبيه فوري — تطبيق الأندرويد والويب", box.x + box.w - 28, box.y + slideY + 34);
  ctx.fillStyle = "#ffffff";
  ctx.font = `900 24px ${FONT_STACK}`;
  ctx.fillText("طلب جديد #K8M4P2 من سارة أحمد · 19,000 ر.ي", box.x + box.w - 28, box.y + slideY + 72);
  ctx.restore();

  // بطاقة إدارة الطلب وتغيير الحالة
  const cardY = box.y + alertH + 22;
  const cardH = box.h - alertH - 22;
  drawFastCardShadow(ctx, box.x, cardY, box.w, cardH, 32);
  roundRect(ctx, box.x, cardY, box.w, cardH, 32);
  ctx.fillStyle = "#ffffff";
  ctx.fill();

  const pad = 28;
  ctx.textAlign = "right";
  ctx.fillStyle = "#0f172a";
  ctx.font = `900 24px ${FONT_STACK}`;
  ctx.fillText("تحديث حالة الطلب #K8M4P2", box.x + box.w - pad, cardY + 46);

  // مراحل الحالة تتقدم حياً مع الزمن
  const activeStage = localT < 2.2 ? 0 : localT < 4.2 ? 1 : 2;
  const stages = [
    { label: "طلب جديد", color: "#f59e0b" },
    { label: "قيد التجهيز", color: "#0284c7" },
    { label: "تم التسليم ✓", color: "#059669" },
  ];

  const stGap = 14;
  const stW = (box.w - pad * 2 - stGap * 2) / 3;
  const stY = cardY + 86;

  stages.forEach((st, idx) => {
    const sx = box.x + box.w - pad - stW - idx * (stW + stGap);
    const active = idx <= activeStage;
    roundRect(ctx, sx, stY, stW, 74, 18);
    ctx.fillStyle = active ? st.color : "#f1f5f9";
    ctx.fill();

    ctx.textAlign = "center";
    ctx.fillStyle = active ? "#ffffff" : "#64748b";
    ctx.font = `900 20px ${FONT_STACK}`;
    ctx.fillText(st.label, sx + stW / 2, stY + 38);
  });

  // تأكيد خصم المخزون التلقائي
  const stockPop = easeOutCubic(seg(localT, 3.6, 0.55));
  const stockY = stY + 104;
  ctx.save();
  ctx.globalAlpha = alpha * (0.25 + 0.75 * stockPop);
  roundRect(ctx, box.x + pad, stockY, box.w - pad * 2, 76, 20);
  ctx.fillStyle = "#ecfdf5";
  ctx.fill();
  ctx.strokeStyle = "#a7f3d0";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.textAlign = "right";
  ctx.fillStyle = "#047857";
  ctx.font = `900 20px ${FONT_STACK}`;
  ctx.fillText(
    "✓ تم خصم 2 قطعة من مخزون «جاكيت شتوي» تلقائياً",
    box.x + box.w - pad - 20,
    stockY + 39
  );
  ctx.restore();

  // شارة تعديل الأصناف والمرتجعات
  const footY = stockY + 96;
  ctx.textAlign = "right";
  ctx.fillStyle = "#64748b";
  ctx.font = `700 18px ${FONT_STACK}`;
  ctx.fillText(
    "⚙️ يدعم تعديل الكميات أو تسجيل مرتجع مع إعادة الكمية للمخزون تلقائياً",
    box.x + box.w - pad,
    footY + 18
  );

  ctx.restore();
}

// ============================================================================
// المشهد 7: تتبع العميل وقاعدة العملاء CRM (38 - 43 ث)
// ============================================================================
function drawWorkflowTrackingAndCRM(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  isPortrait: boolean,
  localT: number
) {
  const alpha = sceneFadeAlpha(localT, 5);
  ctx.save();
  ctx.globalAlpha = alpha;

  drawStepHeader(
    ctx,
    w,
    h,
    isPortrait,
    localT,
    "المرحلة ٦ من ٦",
    "تتبع مباشر للعميل وسجل عملاء متكامل",
    "يطمئن عميلك بمتابعة حالة طلبه مباشرة، وتحتفظ سلتك بسجل عملائك ومشترياتهم لبناء ولاء دائم.",
    [
      "صفحة تتبع حالة الطلب للعميل برقم الطلب أو الجوال",
      "قاعدة عملاء تلقائية (عدد الطلبات + إجمالي المشتريات)",
      "تواصل مباشر عبر واتساب وتأكيد تسليم سريع",
    ],
    "#a78bfa"
  );

  const box = getMockupBox(w, h, isPortrait);
  const pad = 24;

  // البطاقة العلوية: شاشة تتبع العميل
  const topH = Math.round(box.h * 0.47);
  drawFastCardShadow(ctx, box.x, box.y, box.w, topH, 30);
  roundRect(ctx, box.x, box.y, box.w, topH, 30);
  ctx.fillStyle = "#ffffff";
  ctx.fill();

  ctx.textAlign = "right";
  ctx.fillStyle = "#7c3aed";
  ctx.font = `800 18px ${FONT_STACK}`;
  ctx.fillText("📍 صفحة تتبع الطلب لدى العميل", box.x + box.w - pad, box.y + 38);

  ctx.fillStyle = "#0f172a";
  ctx.font = `900 24px ${FONT_STACK}`;
  ctx.fillText("الطلب #K8M4P2 — مكتمل وتم التسليم 🎉", box.x + box.w - pad, box.y + 78);

  // خط تقدم التتبع
  const trackY = box.y + topH - 64;
  const trackW = box.w - pad * 2;
  const fillRatio = easeOutCubic(seg(localT, 0.3, 1.4));
  roundRect(ctx, box.x + pad, trackY, trackW, 14, 999);
  ctx.fillStyle = "#e2e8f0";
  ctx.fill();
  roundRect(ctx, box.x + pad + trackW * (1 - fillRatio), trackY, trackW * fillRatio, 14, 999);
  ctx.fillStyle = "#10b981";
  ctx.fill();

  ctx.fillStyle = "#475569";
  ctx.font = `700 16px ${FONT_STACK}`;
  ctx.textAlign = "right";
  ctx.fillText("استلام الطلب ✓", box.x + box.w - pad, trackY + 34);
  ctx.textAlign = "center";
  ctx.fillText("التجهيز ✓", box.x + box.w / 2, trackY + 34);
  ctx.textAlign = "left";
  ctx.fillStyle = "#059669";
  ctx.fillText("تم التسليم ✓", box.x + pad, trackY + 34);

  // البطاقة السفلية: بطاقة العميل في سجل العملاء CRM
  const botY = box.y + topH + 22;
  const botH = box.h - topH - 22;
  drawFastCardShadow(ctx, box.x, botY, box.w, botH, 30);
  roundRect(ctx, box.x, botY, box.w, botH, 30);
  ctx.fillStyle = "#0f172a";
  ctx.fill();

  ctx.textAlign = "right";
  ctx.fillStyle = "#a78bfa";
  ctx.font = `800 18px ${FONT_STACK}`;
  ctx.fillText("👥 سجل عملاء متجرك (CRM تلقائي)", box.x + box.w - pad, botY + 38);

  ctx.fillStyle = "#ffffff";
  ctx.font = `900 26px ${FONT_STACK}`;
  ctx.fillText("سارة أحمد — عميلة متكررة ⭐", box.x + box.w - pad, botY + 82);

  ctx.fillStyle = "#cbd5e1";
  ctx.font = `700 20px ${FONT_STACK}`;
  ctx.fillText("4 طلبات مكتملة  •  إجمالي المشتريات: 64,000 ر.ي", box.x + box.w - pad, botY + 124);

  roundRect(ctx, box.x + pad, botY + botH - 72, 230, 48, 14);
  ctx.fillStyle = "#10b981";
  ctx.fill();
  ctx.textAlign = "center";
  ctx.fillStyle = "#ffffff";
  ctx.font = `900 18px ${FONT_STACK}`;
  ctx.fillText("💬 تواصل واتساب سريع", box.x + pad + 115, botY + botH - 48);

  ctx.restore();
}

// ============================================================================
// المشهد 8: الخاتمة (43 - 48 ث)
// ============================================================================
function drawWorkflowCTA(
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

  const logoSize = isPortrait ? 172 : 152;
  const logoY = isPortrait ? h * 0.21 : h * 0.17;

  ctx.save();
  ctx.translate(cx, logoY + logoSize / 2);
  ctx.scale(logoPop, logoPop);
  drawSallatakMark(ctx, -logoSize / 2, -logoSize / 2, logoSize);
  ctx.restore();

  ctx.save();
  ctx.globalAlpha = alpha * titlePop;
  ctx.textAlign = "center";
  ctx.fillStyle = "#ffffff";
  ctx.font = `900 ${isPortrait ? 68 : 62}px ${FONT_STACK}`;
  ctx.fillText("سلتك", cx, logoY + logoSize + (isPortrait ? 80 : 70));

  const headY = logoY + logoSize + (isPortrait ? 190 : 165);
  ctx.fillStyle = "#ffffff";
  ctx.font = `900 ${isPortrait ? 56 : 58}px ${FONT_STACK}`;
  drawWrappedText(
    ctx,
    "إدارة أذكى، مبيعات أكثر، وتجربة عميل لا تُنسى",
    cx,
    headY,
    isPortrait ? w - 120 : 1280,
    78,
    "center"
  );

  const subY = headY + (isPortrait ? 185 : 108);
  ctx.fillStyle = "#cbd5e1";
  ctx.font = `700 ${isPortrait ? 30 : 28}px ${FONT_STACK}`;
  drawWrappedText(
    ctx,
    "ابدأ متجرك مجاناً اليوم مع تجربة احترافية وتطبيق الأندرويد الرسمي",
    cx,
    subY,
    isPortrait ? w - 140 : 1140,
    46,
    "center"
  );
  ctx.restore();

  const btnY = subY + (isPortrait ? 140 : 105);
  const btnW = isPortrait ? 530 : 470;
  const btnH = isPortrait ? 102 : 90;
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
  ctx.font = `900 ${isPortrait ? 35 : 33}px ${FONT_STACK}`;
  ctx.fillText("أنشئ متجرك مجاناً الآن  ←", 0, 2);
  ctx.restore();

  ctx.restore();
}

export function renderWorkflowFrame(
  ctx: CanvasRenderingContext2D,
  aspect: PromoAspectRatio,
  timeSec: number,
  outputSize?: { width: number; height: number }
) {
  const { width: w, height: h } = getDimensionsForAspect(aspect, "1080p");
  const isPortrait = aspect === "9:16";
  const t = Math.max(0, Math.min(WORKFLOW_TOTAL_DURATION, timeSec));
  const scene = getWorkflowSceneAtTime(t);
  const localT = t - scene.startSec;

  ctx.save();
  if (outputSize && (outputSize.width !== w || outputSize.height !== h)) {
    ctx.scale(outputSize.width / w, outputSize.height / h);
  }
  ctx.direction = "rtl";
  ctx.textBaseline = "middle";

  const accentByScene = [
    "#38bdf8",
    "#10b981",
    "#f59e0b",
    "#38bdf8",
    "#10b981",
    "#10b981",
    "#a78bfa",
    "#10b981",
  ];
  drawBackdrop(ctx, aspect, w, h, t, accentByScene[scene.index] || "#10b981");

  if (scene.index >= 1 && scene.index <= 6) {
    drawTopBrandBar(ctx, w, isPortrait, scene.index, 6, "مرحلة");
  }

  switch (scene.index) {
    case 0:
      drawWorkflowIntro(ctx, w, h, isPortrait, localT);
      break;
    case 1:
      drawWorkflowDashboard(ctx, w, h, isPortrait, localT);
      break;
    case 2:
      drawWorkflowInventory(ctx, w, h, isPortrait, localT);
      break;
    case 3:
      drawWorkflowStorefront(ctx, w, h, isPortrait, localT);
      break;
    case 4:
      drawWorkflowInvoice(ctx, w, h, isPortrait, localT);
      break;
    case 5:
      drawWorkflowFulfillment(ctx, w, h, isPortrait, localT);
      break;
    case 6:
      drawWorkflowTrackingAndCRM(ctx, w, h, isPortrait, localT);
      break;
    default:
      drawWorkflowCTA(ctx, w, h, isPortrait, localT);
      break;
  }

  drawBottomProgressLine(ctx, w, h, t, WORKFLOW_TOTAL_DURATION);
  ctx.restore();
}
