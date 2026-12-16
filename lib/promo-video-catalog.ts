import {
  getSceneAtTime,
  PROMO_SCENES,
  PROMO_TOTAL_DURATION,
  renderPromoFrame,
  type PromoAspectRatio,
  type PromoSceneMeta,
} from "@/lib/promo-video-renderer";
import {
  getWorkflowSceneAtTime,
  renderWorkflowFrame,
  WORKFLOW_SCENES,
  WORKFLOW_TOTAL_DURATION,
} from "@/lib/workflow-video-renderer";

export type PromoVideoId = "promo" | "workflow";

export interface PromoVideoDefinition {
  id: PromoVideoId;
  title: string;
  shortTitle: string;
  badge: string;
  description: string;
  filePrefix: string;
  durationSec: number;
  scenes: PromoSceneMeta[];
  chimeAtSec: number;
  finaleAtSec: number;
  getSceneAtTime: (timeSec: number) => PromoSceneMeta;
  renderFrame: (
    ctx: CanvasRenderingContext2D,
    aspect: PromoAspectRatio,
    timeSec: number,
    outputSize?: { width: number; height: number }
  ) => void;
}

export const PROMO_VIDEO_CATALOG: Record<PromoVideoId, PromoVideoDefinition> = {
  promo: {
    id: "promo",
    title: "الفيديو التعريفي السريع (الصفحة الرئيسية)",
    shortTitle: "ملخص الإنشاء السريع",
    badge: "32 ثانية · 6 مشاهد",
    description:
      "يعرض خطوات إنشاء المتجر وتخصيص الهوية والتوثيق والمنتجات وتطبيق الأندرويد بسرعة جاذبة للتجار الجدد.",
    filePrefix: "sallatak-promo",
    durationSec: PROMO_TOTAL_DURATION,
    scenes: PROMO_SCENES,
    chimeAtSec: 22.45,
    finaleAtSec: 27.1,
    getSceneAtTime,
    renderFrame: renderPromoFrame,
  },
  workflow: {
    id: "workflow",
    title: "الدليل التفصيلي لطريقة عمل المنصة",
    shortTitle: "شرح طريقة العمل بالتفصيل",
    badge: "48 ثانية · 8 مشاهد",
    description:
      "يشرح رحلة العمل كاملة: لوحة التحكم وتطبيق الأندرويد، المنتجات والمخزون، تصفح العميل والسلة، الفاتورة وواتساب، التنبيه الفوري، التتبع وسجل العملاء.",
    filePrefix: "sallatak-workflow-guide",
    durationSec: WORKFLOW_TOTAL_DURATION,
    scenes: WORKFLOW_SCENES,
    chimeAtSec: 31.45,
    finaleAtSec: 43.1,
    getSceneAtTime: getWorkflowSceneAtTime,
    renderFrame: renderWorkflowFrame,
  },
};

export const PROMO_VIDEO_LIST: PromoVideoDefinition[] = [
  PROMO_VIDEO_CATALOG.promo,
  PROMO_VIDEO_CATALOG.workflow,
];

export function getPromoVideoConfig(
  videoId: PromoVideoId = "promo"
): PromoVideoDefinition {
  return PROMO_VIDEO_CATALOG[videoId] || PROMO_VIDEO_CATALOG.promo;
}
