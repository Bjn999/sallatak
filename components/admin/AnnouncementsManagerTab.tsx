"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CalendarClock,
  Check,
  Clock,
  Edit3,
  ExternalLink,
  EyeOff,
  Gift,
  Globe,
  Layers,
  Megaphone,
  Plus,
  Power,
  RotateCcw,
  Search,
  Sparkles,
  Store,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import ConfirmationModal from "@/components/ui/confirmation";
import { useToast } from "@/components/ui/toast";
import { createClient } from "@/lib/supabase/client";
import {
  ANNOUNCEMENT_STYLE_META,
  PLAN_SEGMENT_OPTIONS,
  QUICK_MERCHANT_LINKS,
  isExternalHttpUrl,
  sanitizeActionUrl,
  type AdminPlatformAnnouncementRow,
  type BroadcastStoreOption,
  type PlatformAnnouncementStyle,
  type PlatformAnnouncementTargetType,
} from "@/lib/broadcasts";
import {
  formatAnnouncementCountdown,
  fromDateTimeLocalInput,
  getAnnouncementState,
  toDateTimeLocalInput,
} from "@/lib/store-utils";
import { getErrorMessage } from "@/lib/utils";

export interface SimpleCountryOption {
  code: string;
  name_ar: string;
}

function renderStyleIcon(style: PlatformAnnouncementStyle, size = 15) {
  switch (style) {
    case "offer":
      return <Gift size={size} className="shrink-0" />;
    case "feature":
      return <Sparkles size={size} className="shrink-0" />;
    case "warning":
      return <AlertTriangle size={size} className="shrink-0" />;
    default:
      return <Megaphone size={size} className="shrink-0" />;
  }
}

function formatDateTimeAr(iso?: string | null): string {
  if (!iso) return "—";
  try {
    return new Intl.DateTimeFormat("ar-YE", {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function summarizeTarget(
  ann: AdminPlatformAnnouncementRow,
  countriesMap: Map<string, string>,
  storesMap: Map<string, string>
): string {
  if (ann.target_type === "all") return "جميع المتاجر";
  if (ann.target_type === "stores") {
    const names = ann.target_store_ids
      .slice(0, 2)
      .map((id) => storesMap.get(id) || "متجر");
    const extra = ann.target_store_ids.length - names.length;
    if (extra > 0) return `${names.join("، ")} (+${extra})`;
    return names.join("، ") || "متاجر محددة";
  }

  const parts: string[] = [];
  if (ann.target_plan_codes.length > 0) {
    const planLabels = ann.target_plan_codes.map(
      (c) => PLAN_SEGMENT_OPTIONS.find((p) => p.code === c)?.label || c
    );
    parts.push(planLabels.join(" + "));
  }
  if (ann.target_country_codes.length > 0) {
    const countryLabels = ann.target_country_codes.map(
      (c) => countriesMap.get(c) || c
    );
    parts.push(`الدول: ${countryLabels.join("، ")}`);
  }
  return parts.length > 0 ? parts.join(" · ") : "شريحة مخصصة (الكل)";
}

interface AnnouncementFormState {
  id: string | null;
  title: string;
  message: string;
  style: PlatformAnnouncementStyle;
  ctaLabel: string;
  ctaUrl: string;
  targetType: PlatformAnnouncementTargetType;
  targetPlanCodes: string[];
  targetCountryCodes: string[];
  targetStoreIds: string[];
  scheduleMode: "permanent" | "scheduled";
  startsAt: string;
  endsAt: string;
  showCountdown: boolean;
  isActive: boolean;
  isDismissible: boolean;
  priority: number;
}

function createEmptyForm(): AnnouncementFormState {
  return {
    id: null,
    title: "",
    message: "",
    style: "offer",
    ctaLabel: "",
    ctaUrl: "",
    targetType: "all",
    targetPlanCodes: [],
    targetCountryCodes: [],
    targetStoreIds: [],
    scheduleMode: "permanent",
    startsAt: "",
    endsAt: "",
    showCountdown: false,
    isActive: true,
    isDismissible: true,
    priority: 0,
  };
}

function rowToForm(row: AdminPlatformAnnouncementRow): AnnouncementFormState {
  const isScheduled = Boolean(row.starts_at || row.ends_at);
  return {
    id: row.id,
    title: row.title || "",
    message: row.message || "",
    style: row.style || "offer",
    ctaLabel: row.cta_label || "",
    ctaUrl: row.cta_url || "",
    targetType: row.target_type || "all",
    targetPlanCodes: row.target_plan_codes || [],
    targetCountryCodes: row.target_country_codes || [],
    targetStoreIds: row.target_store_ids || [],
    scheduleMode: isScheduled ? "scheduled" : "permanent",
    startsAt: toDateTimeLocalInput(row.starts_at),
    endsAt: toDateTimeLocalInput(row.ends_at),
    showCountdown: Boolean(row.show_countdown),
    isActive: Boolean(row.is_active),
    isDismissible: Boolean(row.is_dismissible),
    priority: Number(row.priority ?? 0),
  };
}

export function AnnouncementsManagerTab({
  announcements,
  stores,
  countries,
  onReload,
}: {
  announcements: AdminPlatformAnnouncementRow[];
  stores: BroadcastStoreOption[];
  countries: SimpleCountryOption[];
  onReload: () => Promise<void>;
}) {
  const toast = useToast();
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<AnnouncementFormState>(createEmptyForm);
  const [storeSearch, setStoreSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const intervalMs =
      modalOpen && form.scheduleMode === "scheduled" && form.showCountdown
        ? 1000
        : 30000;
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [modalOpen, form.scheduleMode, form.showCountdown]);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    confirmText: string;
    variant: "danger" | "warning" | "info";
    run: () => Promise<void>;
  } | null>(null);

  const countriesMap = useMemo(
    () => new Map(countries.map((c) => [c.code, c.name_ar])),
    [countries]
  );
  const storesMap = useMemo(
    () => new Map(stores.map((s) => [s.id, s.name])),
    [stores]
  );

  const stats = useMemo(() => {
    let live = 0;
    let scheduled = 0;
    let totalDismissals = 0;
    for (const a of announcements) {
      totalDismissals += Number(a.dismissal_count || 0);
      const st = getAnnouncementState(
        {
          enabled: a.is_active,
          text: a.message,
          startsAt: a.starts_at,
          endsAt: a.ends_at,
        },
        nowMs
      );
      if (st.status === "active") live += 1;
      else if (st.status === "scheduled") scheduled += 1;
    }
    return { live, scheduled, totalDismissals };
  }, [announcements, nowMs]);

  const filteredStores = useMemo(() => {
    const q = storeSearch.trim().toLowerCase();
    if (!q) return stores.slice(0, 60);
    return stores
      .filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          s.slug.toLowerCase().includes(q) ||
          s.owner_name.toLowerCase().includes(q) ||
          s.owner_email.toLowerCase().includes(q)
      )
      .slice(0, 60);
  }, [stores, storeSearch]);

  const openCreateModal = () => {
    setForm(createEmptyForm());
    setStoreSearch("");
    setModalOpen(true);
  };

  const openEditModal = (row: AdminPlatformAnnouncementRow) => {
    setForm(rowToForm(row));
    setStoreSearch("");
    setModalOpen(true);
  };

  const applyQuickDuration = (hours: number) => {
    const now = new Date();
    const end = new Date(now.getTime() + hours * 3600 * 1000);
    setForm((prev) => ({
      ...prev,
      scheduleMode: "scheduled",
      endsAt: toDateTimeLocalInput(end.toISOString()),
    }));
  };

  const toggleStringInArray = (list: string[], value: string): string[] =>
    list.includes(value) ? list.filter((x) => x !== value) : [...list, value];

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanMsg = form.message.trim();
    if (cleanMsg.length < 2) {
      toast.error("يرجى كتابة نص الإعلان أولاً.");
      return;
    }
    if (form.ctaLabel.trim() && !sanitizeActionUrl(form.ctaUrl)) {
      toast.error(
        "يرجى إدخال رابط صحيح (يبدأ بـ / مثل /dashboard/settings أو https://)."
      );
      return;
    }
    if (form.targetType === "stores" && form.targetStoreIds.length === 0) {
      toast.error("يرجى تحديد متجر واحد على الأقل.");
      return;
    }

    const startsAtIso =
      form.scheduleMode === "scheduled"
        ? fromDateTimeLocalInput(form.startsAt)
        : null;
    const endsAtIso =
      form.scheduleMode === "scheduled"
        ? fromDateTimeLocalInput(form.endsAt)
        : null;

    if (form.scheduleMode === "scheduled" && !startsAtIso && !endsAtIso) {
      toast.error("حدد وقت بداية أو نهاية للإعلان المجدول، أو اختر وضع دائم.");
      return;
    }
    if (
      startsAtIso &&
      endsAtIso &&
      new Date(endsAtIso).getTime() <= new Date(startsAtIso).getTime()
    ) {
      toast.error("تاريخ النهاية يجب أن يكون بعد تاريخ البداية.");
      return;
    }

    setSaving(true);
    try {
      const db = createClient();
      const { error } = await db.rpc("admin_save_platform_announcement", {
        p_id: form.id,
        p_title: form.title.trim() || null,
        p_message: cleanMsg,
        p_style: form.style,
        p_cta_label: form.ctaLabel.trim() || null,
        p_cta_url: sanitizeActionUrl(form.ctaUrl) || null,
        p_target_type: form.targetType,
        p_target_plan_codes:
          form.targetType === "segment" ? form.targetPlanCodes : [],
        p_target_country_codes:
          form.targetType === "segment" ? form.targetCountryCodes : [],
        p_target_store_ids:
          form.targetType === "stores" ? form.targetStoreIds : [],
        p_starts_at: startsAtIso,
        p_ends_at: endsAtIso,
        p_show_countdown:
          form.scheduleMode === "scheduled" && Boolean(endsAtIso)
            ? form.showCountdown
            : false,
        p_is_active: form.isActive,
        p_is_dismissible: form.isDismissible,
        p_priority: Number.isFinite(form.priority) ? form.priority : 0,
      });

      if (error) throw error;

      toast.success(
        form.id
          ? "تم تحديث شريط الإعلان بنجاح."
          : "تم إنشاء شريط الإعلان ونشره بنجاح."
      );
      setModalOpen(false);
      await onReload();
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, "تعذر حفظ الإعلان."));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (row: AdminPlatformAnnouncementRow) => {
    setBusyId(row.id);
    try {
      const db = createClient();
      const { error } = await db.rpc("admin_toggle_platform_announcement", {
        p_id: row.id,
        p_is_active: !row.is_active,
      });
      if (error) throw error;
      toast.success(
        row.is_active ? "تم إيقاف شريط الإعلان." : "تم تفعيل شريط الإعلان."
      );
      await onReload();
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, "تعذر تغيير حالة الإعلان."));
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = (row: AdminPlatformAnnouncementRow) => {
    setConfirmState({
      title: "حذف شريط الإعلان",
      description:
        "هل أنت متأكد من حذف هذا الإعلان نهائياً؟ سيختفي فوراً من جميع المتاجر.",
      confirmText: "حذف نهائياً",
      variant: "danger",
      run: async () => {
        setBusyId(row.id);
        try {
          const db = createClient();
          const { error } = await db.rpc("admin_delete_platform_announcement", {
            p_id: row.id,
          });
          if (error) throw error;
          toast.success("تم حذف الإعلان.");
          await onReload();
        } catch (err: unknown) {
          toast.error(getErrorMessage(err, "تعذر حذف الإعلان."));
        } finally {
          setBusyId(null);
        }
      },
    });
  };

  const handleResetDismissals = (row: AdminPlatformAnnouncementRow) => {
    setConfirmState({
      title: "إعادة إظهار الإعلان للتجار",
      description: `أخفى هذا الإعلان ${row.dismissal_count} تاجر حتى الآن. هل تريد مسح سجل الإخفاء ليظهر لهم مجدداً (مثلاً بعد تحديث العرض)؟`,
      confirmText: "إعادة الإظهار",
      variant: "warning",
      run: async () => {
        setBusyId(row.id);
        try {
          const db = createClient();
          const { error } = await db.rpc(
            "admin_reset_announcement_dismissals",
            {
              p_id: row.id,
            }
          );
          if (error) throw error;
          toast.success("تم مسح سجل الإخفاء وسيظهر الإعلان مجدداً.");
          await onReload();
        } catch (err: unknown) {
          toast.error(getErrorMessage(err, "تعذر مسح سجل الإخفاء."));
        } finally {
          setBusyId(null);
        }
      },
    });
  };

  const previewStyle = ANNOUNCEMENT_STYLE_META[form.style];
  const previewEndMs =
    form.scheduleMode === "scheduled" && form.endsAt
      ? new Date(fromDateTimeLocalInput(form.endsAt) || "").getTime()
      : NaN;
  const previewRemainingMs =
    !Number.isNaN(previewEndMs) && previewEndMs > nowMs
      ? previewEndMs - nowMs
      : null;

  return (
    <div className="space-y-5">
      {/* إحصائيات سريعة + زر إنشاء */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="grid grid-cols-3 gap-3 flex-1 max-w-xl">
          <Card className="p-3.5">
            <p className="text-[11px] font-bold text-slate-400">نشط الآن</p>
            <p className="mt-1 text-xl font-black text-emerald-600">
              {stats.live}
            </p>
          </Card>
          <Card className="p-3.5">
            <p className="text-[11px] font-bold text-slate-400">مجدول</p>
            <p className="mt-1 text-xl font-black text-sky-600">
              {stats.scheduled}
            </p>
          </Card>
          <Card className="p-3.5">
            <p className="text-[11px] font-bold text-slate-400">
              إجمالي الإخفاءات
            </p>
            <p className="mt-1 text-xl font-black text-slate-700">
              {stats.totalDismissals}
            </p>
          </Card>
        </div>

        <Button
          type="button"
          onClick={openCreateModal}
          className="h-11 shrink-0"
        >
          <Plus size={17} />
          إنشاء شريط إعلان جديد
        </Button>
      </div>

      {/* قائمة الشرائط الإعلانية */}
      {announcements.length === 0 ? (
        <Card className="p-12 text-center">
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-emerald-50 text-emerald-600">
            <Megaphone size={26} />
          </div>
          <h3 className="mt-4 text-base font-black text-slate-900">
            لا توجد شرائط إعلانات بعد
          </h3>
          <p className="mx-auto mt-1.5 max-w-md text-xs leading-6 text-slate-500">
            أنشئ شريطاً خفيفاً ومجدولاً يظهر لمدراء المتاجر في جميع صفحات لوحة
            التحكم بدون نوافذ مزعجة، مع إمكانية الإخفاء الدائم عبر أجهزتهم.
          </p>
          <Button type="button" onClick={openCreateModal} className="mt-5">
            <Plus size={16} />
            إنشاء أول شريط إعلان
          </Button>
        </Card>
      ) : (
        <div className="space-y-3.5">
          {announcements.map((ann) => {
            const st = getAnnouncementState(
              {
                enabled: ann.is_active,
                text: ann.message,
                startsAt: ann.starts_at,
                endsAt: ann.ends_at,
              },
              nowMs
            );
            const styleMeta =
              ANNOUNCEMENT_STYLE_META[ann.style] ||
              ANNOUNCEMENT_STYLE_META.offer;
            const targetLabel = summarizeTarget(ann, countriesMap, storesMap);

            const statusBadge =
              st.status === "active"
                ? {
                    label: "ظاهر الآن",
                    cls: "bg-emerald-50 text-emerald-700 border-emerald-200",
                  }
                : st.status === "scheduled"
                ? {
                    label: "مجدول قريباً",
                    cls: "bg-sky-50 text-sky-700 border-sky-200",
                  }
                : st.status === "expired"
                ? {
                    label: "منتهي المدة",
                    cls: "bg-amber-50 text-amber-800 border-amber-200",
                  }
                : {
                    label: "متوقف",
                    cls: "bg-slate-100 text-slate-600 border-slate-200",
                  };

            return (
              <Card key={ann.id} className="overflow-hidden p-0">
                {/* معاينة مصغرة للشريط */}
                <div
                  className={`flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs font-bold ${styleMeta.barClass}`}
                >
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                    {renderStyleIcon(ann.style, 14)}
                    {ann.title && (
                      <span
                        className={`rounded-md px-2 py-0.5 text-[10px] font-black ${styleMeta.badgeClass}`}
                      >
                        {ann.title}
                      </span>
                    )}
                    <span className="break-words leading-5">{ann.message}</span>
                    {ann.show_countdown &&
                      st.remainingMs !== null &&
                      st.remainingMs > 0 && (
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-black ${styleMeta.countdownClass}`}
                        >
                          <Clock size={10} />
                          {formatAnnouncementCountdown(st.remainingMs)}
                        </span>
                      )}
                  </div>
                  {ann.cta_label && ann.cta_url && (
                    <span
                      className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-[10px] font-black ${styleMeta.ctaClass}`}
                    >
                      {ann.cta_label}
                      {isExternalHttpUrl(ann.cta_url) && (
                        <ExternalLink size={10} />
                      )}
                    </span>
                  )}
                </div>

                {/* بيانات الإعلان وأزرار التحكم */}
                <div className="flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold text-slate-600">
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[10px] font-black ${statusBadge.cls}`}
                    >
                      {statusBadge.label}
                    </span>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[10px] font-black ${styleMeta.pillPreviewClass}`}
                    >
                      {styleMeta.label}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-slate-700">
                      <Layers size={11} />
                      {targetLabel}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-slate-600">
                      <EyeOff size={11} />
                      أخفاه {ann.dismissal_count} تاجر
                    </span>
                    {ann.priority !== 0 && (
                      <span className="rounded-full bg-violet-50 px-2.5 py-0.5 text-violet-700">
                        أولوية {ann.priority}
                      </span>
                    )}
                    {(ann.starts_at || ann.ends_at) && (
                      <span className="inline-flex items-center gap-1 text-slate-500">
                        <CalendarClock size={12} />
                        {ann.starts_at
                          ? `من ${formatDateTimeAr(ann.starts_at)}`
                          : "فوراً"}
                        {ann.ends_at
                          ? ` · حتى ${formatDateTimeAr(ann.ends_at)}`
                          : ""}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busyId === ann.id}
                      onClick={() => void handleToggleActive(ann)}
                      className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-bold transition cursor-pointer disabled:opacity-50 ${
                        ann.is_active
                          ? "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"
                          : "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                      }`}
                    >
                      <Power size={13} />
                      {ann.is_active ? "إيقاف" : "تفعيل"}
                    </button>

                    <button
                      type="button"
                      disabled={busyId === ann.id}
                      onClick={() => openEditModal(ann)}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
                    >
                      <Edit3 size={13} />
                      تعديل
                    </button>

                    {ann.dismissal_count > 0 && (
                      <button
                        type="button"
                        disabled={busyId === ann.id}
                        onClick={() => handleResetDismissals(ann)}
                        className="inline-flex items-center gap-1 rounded-xl border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-bold text-sky-700 hover:bg-sky-100 transition cursor-pointer"
                        title="مسح سجل الإخفاء ليظهر الإعلان مجدداً لمن أخفاه"
                      >
                        <RotateCcw size={13} />
                        إعادة إظهار
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={busyId === ann.id}
                      onClick={() => handleDelete(ann)}
                      className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100 transition cursor-pointer"
                      aria-label="حذف"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* نافذة إنشاء / تعديل شريط الإعلان */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-xs md:p-5"
          onClick={() => !saving && setModalOpen(false)}
          dir="rtl"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h2 className="text-base font-black text-slate-900">
                  {form.id ? "تعديل شريط الإعلان" : "إنشاء شريط إعلان جديد"}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  يظهر بخفة أعلى جميع صفحات لوحة التاجر دون مقاطعة عمله.
                </p>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={() => setModalOpen(false)}
                className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form
              onSubmit={handleSave}
              className="thin-scrollbar flex-1 overflow-y-auto p-5 space-y-5"
            >
              {/* معاينة حية */}
              <div>
                <p className="mb-2 text-[11px] font-black text-slate-500">
                  معاينة حية كما سيظهر في لوحة التاجر
                </p>
                <div className="overflow-hidden rounded-2xl border border-slate-200 shadow-xs">
                  <div
                    className={`relative flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs font-bold ${
                      form.isDismissible ? "pl-10" : ""
                    } ${previewStyle.barClass}`}
                  >
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                      {renderStyleIcon(form.style, 14)}
                      {form.title.trim() && (
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-black ${previewStyle.badgeClass}`}
                        >
                          {form.title.trim()}
                        </span>
                      )}
                      <span className="break-words leading-5">
                        {form.message.trim() ||
                          "مثال: خصم 25% على الباقة الاحترافية لمدة 48 ساعة باستخدام كود SALLATAK25"}
                      </span>
                      {form.scheduleMode === "scheduled" &&
                        form.showCountdown &&
                        previewRemainingMs !== null && (
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-black ${previewStyle.countdownClass}`}
                          >
                            <Clock size={10} />
                            ينتهي خلال{" "}
                            {formatAnnouncementCountdown(previewRemainingMs)}
                          </span>
                        )}
                    </div>
                    {form.ctaLabel.trim() && (
                      <span
                        className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-black ${previewStyle.ctaClass}`}
                      >
                        {form.ctaLabel.trim()}
                      </span>
                    )}
                    {form.isDismissible && (
                      <span
                        className={`absolute left-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 ${previewStyle.closeClass}`}
                      >
                        <X size={14} />
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* نمط الشريط */}
              <div>
                <p className="mb-2 text-xs font-black text-slate-700">
                  نمط ولون الشريط
                </p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {(
                    Object.keys(
                      ANNOUNCEMENT_STYLE_META
                    ) as PlatformAnnouncementStyle[]
                  ).map((key) => {
                    const meta = ANNOUNCEMENT_STYLE_META[key];
                    const active = form.style === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setForm((p) => ({ ...p, style: key }))}
                        className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-black transition cursor-pointer ${
                          active
                            ? "border-slate-900 bg-slate-900 text-white shadow-xs"
                            : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                        }`}
                      >
                        {renderStyleIcon(key, 14)}
                        <span>{meta.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* النص والشارة */}
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="block text-xs font-bold text-slate-700">
                  شارة قصيرة (اختياري)
                  <input
                    type="text"
                    maxLength={32}
                    value={form.title}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, title: e.target.value }))
                    }
                    placeholder="مثال: عرض خاص"
                    className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-emerald-500"
                  />
                </label>

                <label className="block text-xs font-bold text-slate-700 sm:col-span-2">
                  نص الإعلان *
                  <textarea
                    rows={2}
                    maxLength={240}
                    required
                    value={form.message}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, message: e.target.value }))
                    }
                    placeholder="اكتب رسالة مختصرة وواضحة لمدراء المتاجر..."
                    className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm outline-emerald-500"
                  />
                  <span className="mt-1 block text-left text-[10px] font-bold text-slate-400">
                    {form.message.length} / 240
                  </span>
                </label>
              </div>

              {/* زر إجراء اختياري */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <p className="text-xs font-black text-slate-800">
                  زر إجراء اختياري (CTA)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_MERCHANT_LINKS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() =>
                        setForm((p) => ({
                          ...p,
                          ctaUrl: preset.url,
                          ctaLabel:
                            preset.url && !p.ctaLabel
                              ? preset.label
                              : preset.url
                              ? p.ctaLabel
                              : "",
                        }))
                      }
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
                        form.ctaUrl === preset.url
                          ? "border-emerald-500 bg-emerald-50 text-emerald-700"
                          : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block text-xs font-bold text-slate-700">
                    نص الزر (اختياري)
                    <input
                      type="text"
                      maxLength={40}
                      value={form.ctaLabel}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, ctaLabel: e.target.value }))
                      }
                      placeholder="مثال: الترقية الآن"
                      className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-emerald-500"
                    />
                  </label>
                  <label className="block text-xs font-bold text-slate-700">
                    رابط الزر (داخلي أو خارجي)
                    <input
                      type="text"
                      value={form.ctaUrl}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, ctaUrl: e.target.value }))
                      }
                      placeholder="/dashboard/settings?tab=subscription أو https://..."
                      className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-emerald-500"
                      dir="ltr"
                    />
                  </label>
                </div>
              </div>

              {/* الجدولة التلقائية */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-black text-slate-800">
                    توقيت ظهور الإعلان
                  </p>
                  <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1">
                    <button
                      type="button"
                      onClick={() =>
                        setForm((p) => ({ ...p, scheduleMode: "permanent" }))
                      }
                      className={`rounded-lg px-3 py-1 text-[11px] font-black transition cursor-pointer ${
                        form.scheduleMode === "permanent"
                          ? "bg-emerald-600 text-white"
                          : "text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      دائم حتى إيقافه
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setForm((p) => ({ ...p, scheduleMode: "scheduled" }))
                      }
                      className={`rounded-lg px-3 py-1 text-[11px] font-black transition cursor-pointer ${
                        form.scheduleMode === "scheduled"
                          ? "bg-emerald-600 text-white"
                          : "text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      مجدول بوقت محدد
                    </button>
                  </div>
                </div>

                {form.scheduleMode === "scheduled" && (
                  <div className="space-y-3 pt-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-bold text-slate-500">
                        مدة سريعة:
                      </span>
                      {[
                        { label: "24 ساعة", hours: 24 },
                        { label: "3 أيام", hours: 72 },
                        { label: "7 أيام", hours: 168 },
                        { label: "30 يوماً", hours: 720 },
                      ].map((d) => (
                        <button
                          key={d.hours}
                          type="button"
                          onClick={() => applyQuickDuration(d.hours)}
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:border-emerald-300 hover:bg-emerald-50 cursor-pointer"
                        >
                          +{d.label}
                        </button>
                      ))}
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="block text-xs font-bold text-slate-700">
                        يبدأ في (اختياري — اتركه فارغاً للبدء فوراً)
                        <input
                          type="datetime-local"
                          value={form.startsAt}
                          onChange={(e) =>
                            setForm((p) => ({ ...p, startsAt: e.target.value }))
                          }
                          className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-emerald-500"
                          dir="ltr"
                        />
                      </label>
                      <label className="block text-xs font-bold text-slate-700">
                        ينتهي في (يختفي تلقائياً بعده)
                        <input
                          type="datetime-local"
                          value={form.endsAt}
                          onChange={(e) =>
                            setForm((p) => ({ ...p, endsAt: e.target.value }))
                          }
                          className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-emerald-500"
                          dir="ltr"
                        />
                      </label>
                    </div>

                    <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.showCountdown}
                        onChange={(e) =>
                          setForm((p) => ({
                            ...p,
                            showCountdown: e.target.checked,
                          }))
                        }
                        className="h-4 w-4 rounded border-slate-300 text-emerald-600 accent-emerald-600"
                      />
                      إظهار عداد تنازلي للوقت المتبقي داخل الشريط (عند تحديد وقت
                      نهاية)
                    </label>
                  </div>
                )}
              </div>

              {/* الاستهداف */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <p className="text-xs font-black text-slate-800">
                  لمن يظهر هذا الشريط؟
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { key: "all" as const, label: "جميع المتاجر", Icon: Globe },
                    {
                      key: "segment" as const,
                      label: "شريحة (باقة / دولة)",
                      Icon: Layers,
                    },
                    {
                      key: "stores" as const,
                      label: "متاجر محددة",
                      Icon: Store,
                    },
                  ].map(({ key, label, Icon }) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() =>
                        setForm((p) => ({ ...p, targetType: key }))
                      }
                      className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition cursor-pointer ${
                        form.targetType === key
                          ? "border-emerald-600 bg-emerald-600 text-white"
                          : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      <Icon size={14} />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>

                {form.targetType === "segment" && (
                  <div className="space-y-3 pt-1">
                    <div>
                      <p className="mb-1.5 text-[11px] font-bold text-slate-600">
                        الباقات المستهدفة (اتركها فارغة لتشمل جميع الباقات)
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {PLAN_SEGMENT_OPTIONS.map((opt) => {
                          const selected = form.targetPlanCodes.includes(
                            opt.code
                          );
                          return (
                            <button
                              key={opt.code}
                              type="button"
                              onClick={() =>
                                setForm((p) => ({
                                  ...p,
                                  targetPlanCodes: toggleStringInArray(
                                    p.targetPlanCodes,
                                    opt.code
                                  ),
                                }))
                              }
                              className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-[11px] font-bold transition cursor-pointer ${
                                selected
                                  ? "border-emerald-600 bg-emerald-600 text-white"
                                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                              }`}
                            >
                              {selected && <Check size={11} />}
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {countries.length > 0 && (
                      <div>
                        <p className="mb-1.5 text-[11px] font-bold text-slate-600">
                          الدول المستهدفة (اتركها فارغة لتشمل جميع الدول)
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {countries.map((c) => {
                            const selected = form.targetCountryCodes.includes(
                              c.code
                            );
                            return (
                              <button
                                key={c.code}
                                type="button"
                                onClick={() =>
                                  setForm((p) => ({
                                    ...p,
                                    targetCountryCodes: toggleStringInArray(
                                      p.targetCountryCodes,
                                      c.code
                                    ),
                                  }))
                                }
                                className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-[11px] font-bold transition cursor-pointer ${
                                  selected
                                    ? "border-sky-600 bg-sky-600 text-white"
                                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                                }`}
                              >
                                {selected && <Check size={11} />}
                                {c.name_ar}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {form.targetType === "stores" && (
                  <div className="space-y-2 pt-1">
                    <div className="relative">
                      <Search
                        size={15}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
                      />
                      <input
                        type="text"
                        value={storeSearch}
                        onChange={(e) => setStoreSearch(e.target.value)}
                        placeholder="ابحث باسم المتجر أو الرابط أو البريد..."
                        className="h-9 w-full rounded-xl border border-slate-200 bg-white pr-9 pl-3 text-xs outline-emerald-500"
                      />
                    </div>
                    {form.targetStoreIds.length > 0 && (
                      <p className="text-[11px] font-bold text-emerald-700">
                        تم اختيار {form.targetStoreIds.length} متجر
                      </p>
                    )}
                    <div className="max-h-40 overflow-y-auto rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
                      {filteredStores.map((st) => {
                        const checked = form.targetStoreIds.includes(st.id);
                        return (
                          <label
                            key={st.id}
                            className="flex items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-slate-50 cursor-pointer"
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setForm((p) => ({
                                    ...p,
                                    targetStoreIds: toggleStringInArray(
                                      p.targetStoreIds,
                                      st.id
                                    ),
                                  }))
                                }
                                className="h-4 w-4 rounded accent-emerald-600"
                              />
                              <span className="truncate font-bold text-slate-800">
                                {st.name}
                              </span>
                              <span className="truncate text-[10px] text-slate-400">
                                ({st.owner_name || st.slug})
                              </span>
                            </span>
                            <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                              {st.plan_name}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* خيارات إضافية */}
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="block text-xs font-bold text-slate-700">
                  الأولوية (الأعلى يظهر أولاً)
                  <input
                    type="number"
                    min={-100}
                    max={1000}
                    value={form.priority}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        priority: Number(e.target.value || 0),
                      }))
                    }
                    className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-emerald-500"
                  />
                </label>

                <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs font-bold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.isDismissible}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        isDismissible: e.target.checked,
                      }))
                    }
                    className="h-4 w-4 rounded accent-emerald-600"
                  />
                  قابل للإخفاء الدائم (`×`)
                </label>

                <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs font-bold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.isActive}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, isActive: e.target.checked }))
                    }
                    className="h-4 w-4 rounded accent-emerald-600"
                  />
                  مُفعّل فور الحفظ
                </label>
              </div>

              <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
                <Button
                  type="button"
                  variant="outline"
                  disabled={saving}
                  onClick={() => setModalOpen(false)}
                >
                  إلغاء
                </Button>
                <Button type="submit" disabled={saving}>
                  {saving
                    ? "جارٍ الحفظ..."
                    : form.id
                    ? "حفظ التعديلات"
                    : "نشر شريط الإعلان"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmationModal
        isOpen={confirmState !== null}
        onClose={() => setConfirmState(null)}
        onConfirm={() => {
          const act = confirmState;
          setConfirmState(null);
          if (act) void act.run();
        }}
        isLoading={busyId !== null}
        variant={confirmState?.variant ?? "info"}
        title={confirmState?.title ?? ""}
        description={confirmState?.description ?? ""}
        confirmText={confirmState?.confirmText ?? "تأكيد"}
      />
    </div>
  );
}
