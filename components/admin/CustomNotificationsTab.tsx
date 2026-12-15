"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Bell,
  BellOff,
  BellRing,
  CheckCheck,
  Eye,
  Gift,
  Globe,
  Layers,
  Megaphone,
  Search,
  Send,
  Smartphone,
  Store,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import ConfirmationModal from "@/components/ui/confirmation";
import {
  TablePagination,
  paginateItems,
} from "@/components/ui/table-pagination";
import { useToast } from "@/components/ui/toast";
import { createClient } from "@/lib/supabase/client";
import {
  NOTIFICATION_CATEGORY_META,
  PLAN_SEGMENT_OPTIONS,
  QUICK_MERCHANT_LINKS,
  matchBroadcastStorePlan,
  sanitizeActionUrl,
  type AdminNotificationCampaignRow,
  type BroadcastStoreOption,
  type CustomNotificationCategory,
  type PlatformAnnouncementTargetType,
} from "@/lib/broadcasts";
import { getErrorMessage } from "@/lib/utils";
import type { SimpleCountryOption } from "@/components/admin/AnnouncementsManagerTab";

function renderCategoryIcon(category: CustomNotificationCategory, size = 15) {
  if (category === "admin_offer") return <Gift size={size} />;
  if (category === "admin_alert") return <AlertTriangle size={size} />;
  return <Megaphone size={size} />;
}

function formatDateTimeAr(iso: string): string {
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

export function CustomNotificationsTab({
  campaigns,
  stores,
  countries,
  onReload,
}: {
  campaigns: AdminNotificationCampaignRow[];
  stores: BroadcastStoreOption[];
  countries: SimpleCountryOption[];
  onReload: () => Promise<void>;
}) {
  const toast = useToast();

  // Compose state
  const [category, setCategory] =
    useState<CustomNotificationCategory>("admin_announcement");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [url, setUrl] = useState("");
  const [targetType, setTargetType] =
    useState<PlatformAnnouncementTargetType>("all");
  const [planFilter, setPlanFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<"active" | "all" | "suspended">(
    "active"
  );
  const [featuredFilter, setFeaturedFilter] = useState<
    "all" | "featured" | "not_featured"
  >("all");
  const [countryCode, setCountryCode] = useState("all");
  const [selectedStoreIds, setSelectedStoreIds] = useState<string[]>([]);
  const [storeSearch, setStoreSearch] = useState("");
  const [sendPush, setSendPush] = useState(true);

  const [sending, setSending] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  // History pagination & detail modal
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [viewingCampaign, setViewingCampaign] =
    useState<AdminNotificationCampaignRow | null>(null);

  const countriesMap = useMemo(
    () => new Map(countries.map((c) => [c.code, c.name_ar])),
    [countries]
  );

  // Live preview of matching recipients (distinct owners, mirroring SQL RPC)
  const matchedRecipients = useMemo(() => {
    const matchedStores = stores.filter((st) => {
      if (targetType === "stores") {
        return selectedStoreIds.includes(st.id);
      }
      if (targetType === "all") {
        return statusFilter === "all" || st.status === statusFilter;
      }
      if (statusFilter !== "all" && st.status !== statusFilter) return false;
      if (countryCode !== "all" && st.country_code !== countryCode)
        return false;
      if (featuredFilter === "featured" && !st.is_featured_active) return false;
      if (featuredFilter === "not_featured" && st.is_featured_active)
        return false;
      return matchBroadcastStorePlan(st, planFilter);
    });

    const uniqueOwnerIds = new Set(matchedStores.map((s) => s.owner_id));
    return {
      storeCount: matchedStores.length,
      ownerCount: uniqueOwnerIds.size,
      matchedStores,
    };
  }, [
    stores,
    targetType,
    selectedStoreIds,
    statusFilter,
    countryCode,
    featuredFilter,
    planFilter,
  ]);

  const targetSummary = useMemo(() => {
    if (targetType === "all") {
      return statusFilter === "active"
        ? "جميع المتاجر النشطة"
        : "جميع المتاجر (شامل الموقوفة)";
    }
    if (targetType === "stores") {
      const names = matchedRecipients.matchedStores
        .slice(0, 2)
        .map((s) => s.name);
      const extra = matchedRecipients.matchedStores.length - names.length;
      if (extra > 0) return `${names.join("، ")} (+${extra})`;
      return names.join("، ") || "متاجر محددة";
    }
    const parts: string[] = [];
    if (planFilter !== "all") {
      parts.push(
        PLAN_SEGMENT_OPTIONS.find((p) => p.code === planFilter)?.label ||
          planFilter
      );
    }
    if (featuredFilter === "featured") parts.push("المتاجر الموثّقة");
    if (featuredFilter === "not_featured") parts.push("غير الموثّقة");
    if (countryCode !== "all") {
      parts.push(countriesMap.get(countryCode) || countryCode);
    }
    if (statusFilter === "suspended") parts.push("الموقوفة فقط");
    else if (statusFilter === "active") parts.push("النشطة");
    return parts.length > 0 ? parts.join(" · ") : "شريحة مخصصة";
  }, [
    targetType,
    statusFilter,
    matchedRecipients.matchedStores,
    planFilter,
    featuredFilter,
    countryCode,
    countriesMap,
  ]);

  const filteredStores = useMemo(() => {
    const q = storeSearch.trim().toLowerCase();
    if (!q) return stores.slice(0, 80);
    return stores
      .filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          s.slug.toLowerCase().includes(q) ||
          s.owner_name.toLowerCase().includes(q) ||
          s.owner_email.toLowerCase().includes(q)
      )
      .slice(0, 80);
  }, [stores, storeSearch]);

  const toggleStoreId = (storeId: string) => {
    setSelectedStoreIds((prev) =>
      prev.includes(storeId)
        ? prev.filter((id) => id !== storeId)
        : [...prev, storeId]
    );
  };

  const handleRequestSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (title.trim().length < 2) {
      toast.error("يرجى كتابة عنوان واضح للإشعار.");
      return;
    }
    if (body.trim().length < 2) {
      toast.error("يرجى كتابة نص الإشعار.");
      return;
    }
    if (url.trim() && !sanitizeActionUrl(url)) {
      toast.error(
        "الرابط غير صالح. استخدم مساراً داخلياً يبدأ بـ / أو رابطاً يبدأ بـ https://"
      );
      return;
    }
    if (matchedRecipients.ownerCount === 0) {
      toast.error("لا توجد متاجر مطابقة لمعايير الاستهداف المحددة.");
      return;
    }
    setConfirmOpen(true);
  };

  const executeSend = async () => {
    setSending(true);
    try {
      const db = createClient();
      const { data, error } = await db.rpc("admin_send_custom_notification", {
        p_category: category,
        p_title: title.trim(),
        p_body: body.trim(),
        p_url: sanitizeActionUrl(url) || null,
        p_target_type: targetType,
        p_store_ids: targetType === "stores" ? selectedStoreIds : [],
        p_plan_filter: targetType === "segment" ? planFilter : "all",
        p_status_filter: statusFilter,
        p_featured_filter: targetType === "segment" ? featuredFilter : "all",
        p_country_code: targetType === "segment" ? countryCode : "all",
        p_push_requested: sendPush,
        p_target_summary: targetSummary,
      });

      if (error) throw error;

      const resObj = (data || {}) as {
        campaign_id?: string;
        recipient_count?: number;
      };
      const count = Number(resObj.recipient_count ?? 0);
      let pushNote = "";

      if (sendPush && resObj.campaign_id) {
        try {
          const pushRes = await fetch("/api/admin/broadcasts/push", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ campaignId: resObj.campaign_id }),
          });
          const pushJson = (await pushRes.json().catch(() => ({}))) as {
            sent?: number;
            skipped?: string;
          };
          if (pushRes.ok && Number(pushJson.sent ?? 0) > 0) {
            pushNote = ` (وأُرسل Push لـ ${pushJson.sent} جهاز)`;
          }
        } catch {
          // الإشعار داخل اللوحة وصل بنجاح
        }
      }

      toast.success(
        `تم إرسال الإشعار بنجاح إلى ${count} ${count === 1 ? "متجر" : "متاجر"}${pushNote}.`
      );

      setTitle("");
      setBody("");
      setUrl("");
      if (targetType === "stores") setSelectedStoreIds([]);
      await onReload();
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, "تعذر إرسال الإشعار."));
    } finally {
      setSending(false);
    }
  };

  const pagedCampaigns = useMemo(
    () => paginateItems(campaigns, page, pageSize),
    [campaigns, page, pageSize]
  );

  return (
    <div className="space-y-6">
      {/* نموذج إرسال إشعار مخصص */}
      <Card className="p-5 md:p-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-black text-slate-900">
              إرسال إشعار مخصص للمتاجر
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              يصل فوراً إلى جرس الإشعارات داخل لوحة التاجر، مع خيار تنبيه الجهاز
              في الخلفية (تطبيق الأندرويد والمتصفح).
            </p>
          </div>
          <div className="inline-flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-black text-emerald-800">
            <Users size={15} />
            <span>
              المستهدفون:{" "}
              {matchedRecipients.ownerCount === 0
                ? "0 متجر"
                : matchedRecipients.ownerCount === 1
                ? "متجر واحد"
                : `${matchedRecipients.ownerCount} متاجر`}
            </span>
          </div>
        </div>

        <form onSubmit={handleRequestSend} className="space-y-5">
          {/* 1. اختيار الجمهور */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3.5">
            <p className="text-xs font-black text-slate-800">
              1. تحديد المستلمين
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {[
                {
                  key: "all" as const,
                  label: "جميع المتاجر",
                  desc: "بث عام للمتاجر",
                  Icon: Globe,
                },
                {
                  key: "segment" as const,
                  label: "شريحة محددة",
                  desc: "حسب الباقة، الدولة، التوثيق",
                  Icon: Layers,
                },
                {
                  key: "stores" as const,
                  label: "متجر أو عدة متاجر",
                  desc: "اختيار يدوي دقيق",
                  Icon: Store,
                },
              ].map(({ key, label, desc, Icon }) => {
                const active = targetType === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setTargetType(key)}
                    className={`flex items-center gap-3 rounded-2xl border p-3 text-right transition cursor-pointer ${
                      active
                        ? "border-emerald-600 bg-emerald-600 text-white shadow-xs"
                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <span
                      className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${
                        active
                          ? "bg-white/20 text-white"
                          : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      <Icon size={17} />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-xs font-black">{label}</span>
                      <span
                        className={`block text-[10px] ${
                          active ? "text-emerald-50" : "text-slate-400"
                        }`}
                      >
                        {desc}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>

            {targetType === "all" && (
              <div className="flex flex-wrap items-center gap-3 pt-1 text-xs font-bold text-slate-700">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="allStatusFilter"
                    checked={statusFilter === "active"}
                    onChange={() => setStatusFilter("active")}
                    className="accent-emerald-600"
                  />
                  المتاجر النشطة فقط (موصى به)
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="allStatusFilter"
                    checked={statusFilter === "all"}
                    onChange={() => setStatusFilter("all")}
                    className="accent-emerald-600"
                  />
                  جميع المتاجر (بما فيها الموقوفة)
                </label>
              </div>
            )}

            {targetType === "segment" && (
              <div className="grid gap-3 pt-1 sm:grid-cols-2 lg:grid-cols-4">
                <label className="block text-xs font-bold text-slate-700">
                  الباقة / الاشتراك
                  <select
                    value={planFilter}
                    onChange={(e) => setPlanFilter(e.target.value)}
                    className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold outline-emerald-500"
                  >
                    <option value="all">جميع الباقات</option>
                    {PLAN_SEGMENT_OPTIONS.map((opt) => (
                      <option key={opt.code} value={opt.code}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block text-xs font-bold text-slate-700">
                  حالة المتجر
                  <select
                    value={statusFilter}
                    onChange={(e) =>
                      setStatusFilter(
                        e.target.value as "active" | "all" | "suspended"
                      )
                    }
                    className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold outline-emerald-500"
                  >
                    <option value="active">النشطة فقط</option>
                    <option value="all">الكل</option>
                    <option value="suspended">الموقوفة فقط</option>
                  </select>
                </label>

                <label className="block text-xs font-bold text-slate-700">
                  التوثيق
                  <select
                    value={featuredFilter}
                    onChange={(e) =>
                      setFeaturedFilter(
                        e.target.value as "all" | "featured" | "not_featured"
                      )
                    }
                    className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold outline-emerald-500"
                  >
                    <option value="all">الكل</option>
                    <option value="featured">المتاجر الموثّقة فقط</option>
                    <option value="not_featured">غير الموثّقة فقط</option>
                  </select>
                </label>

                <label className="block text-xs font-bold text-slate-700">
                  الدولة
                  <select
                    value={countryCode}
                    onChange={(e) => setCountryCode(e.target.value)}
                    className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold outline-emerald-500"
                  >
                    <option value="all">جميع الدول</option>
                    {countries.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.name_ar}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}

            {targetType === "stores" && (
              <div className="space-y-2.5 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 min-w-[220px]">
                    <Search
                      size={15}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
                    />
                    <input
                      type="text"
                      value={storeSearch}
                      onChange={(e) => setStoreSearch(e.target.value)}
                      placeholder="ابحث باسم المتجر، الرابط، المالك، أو البريد..."
                      className="h-10 w-full rounded-xl border border-slate-200 bg-white pr-9 pl-3 text-xs outline-emerald-500"
                    />
                  </div>
                  {selectedStoreIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedStoreIds([])}
                      className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 cursor-pointer"
                    >
                      مسح المحدد ({selectedStoreIds.length})
                    </button>
                  )}
                </div>

                {selectedStoreIds.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {matchedRecipients.matchedStores.slice(0, 12).map((st) => (
                      <span
                        key={st.id}
                        className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-800"
                      >
                        {st.name}
                        <button
                          type="button"
                          onClick={() => toggleStoreId(st.id)}
                          className="rounded-full p-0.5 hover:bg-emerald-200/70 cursor-pointer"
                        >
                          <X size={11} />
                        </button>
                      </span>
                    ))}
                    {matchedRecipients.matchedStores.length > 12 && (
                      <span className="rounded-full bg-slate-200 px-2.5 py-1 text-[11px] font-bold text-slate-700">
                        +{matchedRecipients.matchedStores.length - 12} أخرى
                      </span>
                    )}
                  </div>
                )}

                <div className="max-h-48 overflow-y-auto rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
                  {filteredStores.length === 0 ? (
                    <p className="p-4 text-center text-xs text-slate-400">
                      لا توجد متاجر مطابقة للبحث.
                    </p>
                  ) : (
                    filteredStores.map((st) => {
                      const checked = selectedStoreIds.includes(st.id);
                      return (
                        <label
                          key={st.id}
                          className={`flex items-center justify-between gap-2 px-3 py-2 text-xs cursor-pointer transition ${
                            checked ? "bg-emerald-50/50" : "hover:bg-slate-50"
                          }`}
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleStoreId(st.id)}
                              className="h-4 w-4 rounded accent-emerald-600"
                            />
                            <span className="min-w-0">
                              <span className="block truncate font-bold text-slate-800">
                                {st.name}
                              </span>
                              <span className="block truncate text-[10px] text-slate-400">
                                {st.owner_name || st.owner_email} · /{st.slug}
                              </span>
                            </span>
                          </span>
                          <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                            {st.plan_name}
                          </span>
                        </label>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          {/* 2. نوع ومحتوى الإشعار */}
          <div className="space-y-4">
            <div>
              <p className="mb-2 text-xs font-black text-slate-800">
                2. تصنيف الإشعار
              </p>
              <div className="grid gap-2 sm:grid-cols-3">
                {(
                  Object.keys(
                    NOTIFICATION_CATEGORY_META
                  ) as CustomNotificationCategory[]
                ).map((cat) => {
                  const meta = NOTIFICATION_CATEGORY_META[cat];
                  const active = category === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategory(cat)}
                      className={`flex items-start gap-2.5 rounded-2xl border p-3 text-right transition cursor-pointer ${
                        active
                          ? "border-slate-900 bg-slate-900 text-white"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      <span
                        className={`mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl ${
                          active
                            ? "bg-white/20 text-white"
                            : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {renderCategoryIcon(cat, 15)}
                      </span>
                      <span className="min-w-0">
                        <span className="block text-xs font-black">
                          {meta.label}
                        </span>
                        <span
                          className={`mt-0.5 block text-[10px] leading-4 ${
                            active ? "text-slate-300" : "text-slate-400"
                          }`}
                        >
                          {meta.description}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <label className="block text-xs font-bold text-slate-700">
                عنوان الإشعار *
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="مثال: ميزة جديدة في لوحة التحكم / عرض خاص لك 🎁"
                  className="mt-1.5 h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-emerald-500"
                />
              </label>

              <label className="block text-xs font-bold text-slate-700">
                رابط عند النقر (اختياري)
                <input
                  type="text"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="اتركه فارغاً أو أدخل /dashboard/... أو https://..."
                  className="mt-1.5 h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-emerald-500"
                  dir="ltr"
                />
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {QUICK_MERCHANT_LINKS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => setUrl(preset.url)}
                      className={`rounded-md border px-2 py-0.5 text-[10px] font-bold transition cursor-pointer ${
                        url === preset.url
                          ? "border-emerald-500 bg-emerald-50 text-emerald-700"
                          : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50"
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </label>
            </div>

            <label className="block text-xs font-bold text-slate-700">
              نص الرسالة *
              <textarea
                rows={4}
                required
                maxLength={1000}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="اكتب تفاصيل الرسالة كاملة... ستظهر كاملة للتاجر عند النقر على الإشعار في الجرس."
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm leading-6 outline-emerald-500"
              />
              <span className="mt-1 block text-left text-[10px] font-bold text-slate-400">
                {body.length} / 1000
              </span>
            </label>
          </div>

          {/* 3. خيار إشعار الجهاز في الخلفية (Push/FCM) + زر الإرسال */}
          <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-slate-50/80 p-4 sm:flex-row sm:items-center sm:justify-between">
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={sendPush}
                onChange={(e) => setSendPush(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded accent-emerald-600"
              />
              <span>
                <span className="flex items-center gap-1.5 text-xs font-black text-slate-800">
                  {sendPush ? (
                    <BellRing size={14} className="text-emerald-600" />
                  ) : (
                    <BellOff size={14} className="text-slate-400" />
                  )}
                  إرسال تنبيه فوري للجهاز (تطبيق الأندرويد والمتصفح — Push) أيضاً
                </span>
                <span className="mt-0.5 block text-[11px] leading-5 text-slate-500">
                  {sendPush
                    ? "سيصل للجرس داخل اللوحة + يظهر على شاشة جوال التاجر حتى لو التطبيق مغلق."
                    : "إرسال هادئ: سيصل إلى الجرس داخل لوحة التحكم فقط دون رنين على جوال التاجر."}
                </span>
              </span>
            </label>

            <Button
              type="submit"
              disabled={sending || matchedRecipients.ownerCount === 0}
              className="h-11 shrink-0 px-6"
            >
              <Send size={16} />
              {sending
                ? "جارٍ الإرسال..."
                : `إرسال الآن (${matchedRecipients.ownerCount})`}
            </Button>
          </div>
        </form>
      </Card>

      {/* سجل الإشعارات المرسلة وإحصائيات القراءة */}
      <Card className="overflow-hidden p-0">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div>
            <h3 className="text-sm font-black text-slate-900">
              سجل الإشعارات المرسلة وإحصائية القراءة
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              توثيق لجميع الحملات والرسائل الموجهة مع نسبة قراءة التجار لها.
            </p>
          </div>
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-black text-slate-600">
            {campaigns.length} حملة
          </span>
        </div>

        {campaigns.length === 0 ? (
          <div className="p-10 text-center">
            <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-slate-100 text-slate-400">
              <Bell size={22} />
            </span>
            <p className="mt-3 text-xs font-black text-slate-700">
              لم تُرسل أي إشعارات مخصصة بعد
            </p>
            <p className="mt-1 text-[11px] text-slate-400">
              ستظهر هنا كل حملة ترسلها مع عدد المستلمين ونسبة القراءة.
            </p>
          </div>
        ) : (
          <>
            <div className="divide-y divide-slate-100">
              {pagedCampaigns.paginatedItems.map((c) => {
                const catMeta =
                  NOTIFICATION_CATEGORY_META[c.category] ||
                  NOTIFICATION_CATEGORY_META.admin_announcement;
                const readPct =
                  c.recipient_count > 0
                    ? Math.round((c.read_count / c.recipient_count) * 100)
                    : 0;

                return (
                  <div
                    key={c.id}
                    className="flex flex-col gap-3 px-5 py-4 hover:bg-slate-50/70 transition md:flex-row md:items-center md:justify-between"
                  >
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-black ${catMeta.badgeClass}`}
                        >
                          {renderCategoryIcon(c.category, 11)}
                          {catMeta.label}
                        </span>
                        <h4 className="truncate text-sm font-black text-slate-900">
                          {c.title}
                        </h4>
                      </div>

                      <p className="line-clamp-2 text-xs leading-5 text-slate-500">
                        {c.body}
                      </p>

                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold text-slate-500">
                        <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-slate-700">
                          <Users size={11} />
                          {c.target_summary} ({c.recipient_count})
                        </span>
                        {c.push_requested ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-emerald-700">
                            <Smartphone size={11} />
                            Push: {c.push_sent_count} جهاز
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-slate-500">
                            <BellOff size={11} />
                            داخل اللوحة فقط
                          </span>
                        )}
                        <span className="text-slate-400">
                          {formatDateTimeAr(c.created_at)} · {c.admin_name}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <div className="w-36 space-y-1">
                        <div className="flex items-center justify-between text-[11px] font-black">
                          <span className="inline-flex items-center gap-1 text-slate-600">
                            <CheckCheck size={12} className="text-emerald-600" />
                            قرأه {c.read_count}/{c.recipient_count}
                          </span>
                          <span className="text-emerald-700">{readPct}%</span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="h-full rounded-full bg-emerald-500 transition-all"
                            style={{ width: `${readPct}%` }}
                          />
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => setViewingCampaign(c)}
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <Eye size={13} />
                        التفاصيل
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {campaigns.length > 0 && (
              <div className="border-t border-slate-100 px-4 py-3">
                <TablePagination
                  page={pagedCampaigns.safePage}
                  totalItems={campaigns.length}
                  pageSize={pageSize}
                  onPageChange={setPage}
                  onPageSizeChange={(n) => {
                    setPageSize(n);
                    setPage(1);
                  }}
                />
              </div>
            )}
          </>
        )}
      </Card>

      {/* تأكيد الإرسال */}
      <ConfirmationModal
        isOpen={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => {
          setConfirmOpen(false);
          void executeSend();
        }}
        isLoading={sending}
        variant="info"
        title="تأكيد إرسال الإشعار المخصص"
        description={`سيتم إرسال الإشعار «${title.trim()}» إلى ${
          matchedRecipients.ownerCount === 1
            ? "متجر واحد"
            : `${matchedRecipients.ownerCount} متاجر`
        } (${targetSummary})${
          sendPush
            ? " مع إرسال تنبيه Push للأجهزة في الخلفية."
            : " داخل جرس اللوحة فقط (بدون Push للجوال)."
        }`}
        confirmText="تأكيد وإرسال"
      />

      {/* نافذة تفاصيل الحملة */}
      {viewingCampaign && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          onClick={() => setViewingCampaign(null)}
          dir="rtl"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <h3 className="text-sm font-black text-slate-900">
                تفاصيل الإشعار المرسل
              </h3>
              <button
                type="button"
                onClick={() => setViewingCampaign(null)}
                className="rounded-xl p-1 text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>
            <div className="p-5 space-y-3 text-right">
              <p className="text-base font-black text-slate-900">
                {viewingCampaign.title}
              </p>
              <div className="max-h-56 overflow-y-auto rounded-2xl border border-slate-100 bg-slate-50 p-4 text-sm leading-7 text-slate-700 whitespace-pre-line">
                {viewingCampaign.body}
              </div>
              {viewingCampaign.url && (
                <p className="text-xs font-bold text-slate-600">
                  الرابط المرفق:{" "}
                  <span className="font-mono text-emerald-700" dir="ltr">
                    {viewingCampaign.url}
                  </span>
                </p>
              )}
              <div className="grid grid-cols-2 gap-2 rounded-2xl border border-slate-100 bg-slate-50/70 p-3 text-xs">
                <div>
                  <span className="text-slate-400">المستهدفون:</span>
                  <p className="font-black text-slate-800">
                    {viewingCampaign.target_summary} (
                    {viewingCampaign.recipient_count})
                  </p>
                </div>
                <div>
                  <span className="text-slate-400">القراءة:</span>
                  <p className="font-black text-emerald-700">
                    {viewingCampaign.read_count} من{" "}
                    {viewingCampaign.recipient_count}
                  </p>
                </div>
              </div>
            </div>
            <div className="flex justify-end border-t border-slate-100 px-5 py-3">
              <Button
                type="button"
                variant="outline"
                onClick={() => setViewingCampaign(null)}
              >
                إغلاق
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
