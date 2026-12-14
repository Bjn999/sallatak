"use client";

import { useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Edit3,
  Layers,
  ListChecks,
  Package,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { AdminShell } from "@/components/admin/admin-shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import ConfirmationModal from "@/components/ui/confirmation";
import { useToast } from "@/components/ui/toast";
import { createClient } from "@/lib/supabase/client";
import { getErrorMessage } from "@/lib/utils";

type AdminPlanRow = {
  id: string;
  code: string;
  name: string;
  price_sar: number;
  billing_period: string;
  max_products: number;
  allows_extra_slots: boolean;
  extra_slot_size: number | null;
  extra_slot_price_sar: number | null;
  is_active: boolean;
  sort_order: number;
  features: string[];
};

function parsePlanFeatures(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => String(item ?? "").trim())
    .filter((item) => item.length > 0);
}

async function fetchAdminPlans(): Promise<AdminPlanRow[]> {
  const db = createClient();
  const { data, error } = await db
    .from("plans")
    .select(
      "id, code, name, price_sar, billing_period, max_products, allows_extra_slots, extra_slot_size, extra_slot_price_sar, is_active, sort_order, features"
    )
    .order("sort_order", { ascending: true });

  if (error) throw error;
  return (data || []).map((row) => ({
    ...row,
    price_sar: Number(row.price_sar ?? 0),
    max_products: Number(row.max_products ?? 10),
    allows_extra_slots: Boolean(row.allows_extra_slots),
    extra_slot_size:
      row.extra_slot_size === null ? null : Number(row.extra_slot_size),
    extra_slot_price_sar:
      row.extra_slot_price_sar === null
        ? null
        : Number(row.extra_slot_price_sar),
    is_active: Boolean(row.is_active),
    sort_order: Number(row.sort_order ?? 0),
    features: parsePlanFeatures(row.features),
  }));
}

function PlanEditModalBody({
  plan,
  onClose,
  onSaved,
}: {
  plan: AdminPlanRow;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const toast = useToast();
  const [name, setName] = useState(plan.name);
  const [priceSar, setPriceSar] = useState(String(plan.price_sar));
  const [maxProducts, setMaxProducts] = useState(String(plan.max_products));
  const [allowsExtraSlots, setAllowsExtraSlots] = useState(
    plan.allows_extra_slots
  );
  const [extraSlotSize, setExtraSlotSize] = useState(
    String(plan.extra_slot_size ?? 10)
  );
  const [extraSlotPriceSar, setExtraSlotPriceSar] = useState(
    String(plan.extra_slot_price_sar ?? 5)
  );
  const [isActive, setIsActive] = useState(plan.is_active);
  const [features, setFeatures] = useState<string[]>(plan.features);
  const [newFeature, setNewFeature] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  function addFeatureItem() {
    const clean = newFeature.trim();
    if (!clean) return;
    setFeatures((prev) => [...prev, clean]);
    setNewFeature("");
  }

  function updateFeatureItem(index: number, value: string) {
    setFeatures((prev) => prev.map((item, idx) => (idx === index ? value : item)));
  }

  function removeFeatureItem(index: number) {
    setFeatures((prev) => prev.filter((_, idx) => idx !== index));
  }

  function moveFeatureItem(index: number, direction: -1 | 1) {
    setFeatures((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const temp = next[index];
      next[index] = next[target];
      next[target] = temp;
      return next;
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    const cleanName = name.trim();
    const parsedPrice = parseFloat(priceSar);
    const parsedMax = parseInt(maxProducts, 10);
    const parsedSlotSize = parseInt(extraSlotSize, 10);
    const parsedSlotPrice = parseFloat(extraSlotPriceSar);

    if (cleanName.length < 2) {
      toast.warning("يرجى إدخال اسم واضح للباقة.");
      return;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      toast.warning("يرجى إدخال سعر صحيح بالريال السعودي.");
      return;
    }
    if (!Number.isFinite(parsedMax) || parsedMax <= 0) {
      toast.warning("يجب أن يكون الحد الأقصى للمنتجات أكبر من صفر.");
      return;
    }
    if (allowsExtraSlots) {
      if (!Number.isFinite(parsedSlotSize) || parsedSlotSize <= 0) {
        toast.warning("يجب أن يكون حجم الحزمة الإضافية أكبر من صفر.");
        return;
      }
      if (!Number.isFinite(parsedSlotPrice) || parsedSlotPrice <= 0) {
        toast.warning("يجب أن يكون سعر الحزمة الإضافية أكبر من صفر.");
        return;
      }
    }

    setConfirmOpen(true);
  }

  async function executeSavePlan() {
    const cleanName = name.trim();
    const parsedPrice = parseFloat(priceSar);
    const parsedMax = parseInt(maxProducts, 10);
    const parsedSlotSize = parseInt(extraSlotSize, 10);
    const parsedSlotPrice = parseFloat(extraSlotPriceSar);

    const cleanFeatures = [
      ...features.map((f) => f.trim()).filter(Boolean),
      ...(newFeature.trim() ? [newFeature.trim()] : []),
    ];

    setSaving(true);
    try {
      const db = createClient();
      const payload = {
        name: cleanName,
        price_sar: parsedPrice,
        max_products: parsedMax,
        allows_extra_slots: allowsExtraSlots,
        extra_slot_size: allowsExtraSlots ? parsedSlotSize : null,
        extra_slot_price_sar: allowsExtraSlots ? parsedSlotPrice : null,
        is_active: isActive,
        features: cleanFeatures,
      };

      const { error } = await db
        .from("plans")
        .update(payload)
        .eq("id", plan.id);
      if (error) throw error;

      await db.rpc("log_admin_action", {
        p_action: "update_plan",
        p_target_type: "plan",
        p_target_id: plan.id,
        p_details: { code: plan.code, ...payload },
      });

      // تحديث فوري لذاكرة الصفحة الرئيسية لظهور تعديلات الباقة مباشرة
      fetch("/api/admin/revalidate-landing", { method: "POST" }).catch(() => {});

      toast.success(`تم تحديث باقة "${cleanName}" بنجاح.`);
      setConfirmOpen(false);
      await onSaved();
      onClose();
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, "تعذر تحديث الباقة."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-xs"
      dir="rtl"
    >
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl">
        <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-6 py-4">
          <div>
            <h2 className="text-lg font-black text-slate-900">تعديل الباقة</h2>
            <p className="text-xs text-slate-400" dir="ltr">
              {plan.code}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
            aria-label="إغلاق"
          >
            <X size={20} />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex-1 space-y-4 overflow-y-auto p-6"
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-xs font-bold text-slate-700 sm:col-span-2">
              اسم الباقة
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1.5 h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-emerald-500 focus:bg-white"
              />
            </label>

            <label className="block text-xs font-bold text-slate-700">
              السعر السنوي (ر.س)
              <input
                type="number"
                min={0}
                step="0.5"
                required
                value={priceSar}
                onChange={(e) => setPriceSar(e.target.value)}
                className="mt-1.5 h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-emerald-500 focus:bg-white"
                dir="ltr"
              />
            </label>

            <label className="block text-xs font-bold text-slate-700">
              الحد الأساسي للمنتجات
              <input
                type="number"
                min={1}
                required
                value={maxProducts}
                onChange={(e) => setMaxProducts(e.target.value)}
                className="mt-1.5 h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-emerald-500 focus:bg-white"
                dir="ltr"
              />
            </label>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-3">
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <p className="text-xs font-black text-slate-800">
                  السماح بشراء حزم منتجات إضافية
                </p>
                <p className="text-[11px] text-slate-500">
                  يتيح للمتجر شراء حزم زيادة دائمة لعدد المنتجات (تُعطّل للباقة المجانية).
                </p>
              </div>
              <input
                type="checkbox"
                checked={allowsExtraSlots}
                onChange={(e) => setAllowsExtraSlots(e.target.checked)}
                className="h-5 w-5 accent-emerald-600 cursor-pointer"
              />
            </label>

            {allowsExtraSlots && (
              <div className="grid grid-cols-2 gap-3 border-t border-slate-200/80 pt-3">
                <label className="block text-xs font-bold text-slate-700">
                  حجم الحزمة (عدد المنتجات)
                  <input
                    type="number"
                    min={1}
                    required
                    value={extraSlotSize}
                    onChange={(e) => setExtraSlotSize(e.target.value)}
                    className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-emerald-500"
                    dir="ltr"
                  />
                </label>

                <label className="block text-xs font-bold text-slate-700">
                  سعر الحزمة الواحدة (ر.س)
                  <input
                    type="number"
                    min={0.5}
                    step="0.5"
                    required
                    value={extraSlotPriceSar}
                    onChange={(e) => setExtraSlotPriceSar(e.target.value)}
                    className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-emerald-500"
                    dir="ltr"
                  />
                </label>
              </div>
            )}
          </div>

          {/* محرر ميزات الباقة الظاهرة في الصفحة الرئيسية */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ListChecks size={16} className="text-emerald-600" />
                <div>
                  <p className="text-xs font-black text-slate-800">
                    نقاط وميزات الباقة (تظهر في الصفحة الرئيسية)
                  </p>
                  <p className="text-[11px] text-slate-500">
                    يمكنك تعديل النص أو إعادة ترتيب النقاط أو إضافة وحذف أي ميزة.
                  </p>
                </div>
              </div>
              <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-black text-slate-600 ring-1 ring-slate-200">
                {features.length}
              </span>
            </div>

            {features.length > 0 ? (
              <div className="space-y-2">
                {features.map((feat, idx) => (
                  <div key={idx} className="flex items-center gap-1.5">
                    <div className="flex flex-col gap-0.5">
                      <button
                        type="button"
                        onClick={() => moveFeatureItem(idx, -1)}
                        disabled={idx === 0 || saving}
                        className="rounded-md border border-slate-200 bg-white p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
                        title="تحريك للأعلى"
                      >
                        <ArrowUp size={11} />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveFeatureItem(idx, 1)}
                        disabled={idx === features.length - 1 || saving}
                        className="rounded-md border border-slate-200 bg-white p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
                        title="تحريك للأسفل"
                      >
                        <ArrowDown size={11} />
                      </button>
                    </div>
                    <input
                      type="text"
                      value={feat}
                      onChange={(e) => updateFeatureItem(idx, e.target.value)}
                      placeholder="اكتب نص الميزة..."
                      className="h-10 flex-1 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-800 outline-emerald-500"
                    />
                    <button
                      type="button"
                      onClick={() => removeFeatureItem(idx)}
                      disabled={saving}
                      className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-rose-100 bg-rose-50/70 text-rose-600 hover:bg-rose-100 transition cursor-pointer"
                      title="حذف الميزة"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="rounded-xl bg-white px-3 py-3 text-center text-xs font-bold text-slate-400">
                لا توجد ميزات مضافة بعد؛ أضف أول ميزة أدناه.
              </p>
            )}

            <div className="flex items-center gap-2 border-t border-slate-200/80 pt-3">
              <input
                type="text"
                value={newFeature}
                onChange={(e) => setNewFeature(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addFeatureItem();
                  }
                }}
                placeholder="أضف ميزة جديدة (مثلاً: تقارير مبيعات متقدمة)..."
                className="h-10 flex-1 rounded-xl border border-slate-200 bg-white px-3 text-xs outline-emerald-500"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={addFeatureItem}
                disabled={!newFeature.trim() || saving}
                className="h-10 shrink-0 bg-white"
              >
                <Plus size={14} />
                إضافة
              </Button>
            </div>
          </div>

          <label className="flex items-center justify-between rounded-2xl border border-slate-200 px-4 py-3 cursor-pointer">
            <span className="text-xs font-bold text-slate-700">
              الباقة مفعّلة ومتاحة في النظام
            </span>
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="h-5 w-5 accent-emerald-600 cursor-pointer"
            />
          </label>

          <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={saving}
            >
              إلغاء
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "جارٍ الحفظ..." : "حفظ التغييرات"}
            </Button>
          </div>
        </form>
      </div>

      <ConfirmationModal
        isOpen={confirmOpen}
        onClose={() => !saving && setConfirmOpen(false)}
        onConfirm={() => void executeSavePlan()}
        title="تأكيد تحديث الباقة"
        description={`سيتم تحديث بيانات باقة "${name.trim()}" (السعر: ${priceSar} ر.س، الحد الأساسي: ${maxProducts} منتج) وعكس التعديلات مباشرة على الصفحة الرئيسية والنظام.`}
        confirmText="تأكيد الحفظ"
        variant="success"
        isLoading={saving}
      />
    </div>
  );
}

export default function AdminPlansPage() {
  const toast = useToast();
  const [plans, setPlans] = useState<AdminPlanRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [editingPlan, setEditingPlan] = useState<AdminPlanRow | null>(null);

  useEffect(() => {
    let active = true;
    fetchAdminPlans()
      .then((list) => {
        if (active) setPlans(list);
      })
      .catch((err: unknown) => {
        if (active) toast.error(getErrorMessage(err, "تعذر تحميل الباقات."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [toast]);

  async function reloadPlans() {
    setRefreshing(true);
    try {
      const list = await fetchAdminPlans();
      setPlans(list);
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, "تعذر تحديث الباقات."));
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <AdminShell active="/admin/plans">
      <div className="mx-auto max-w-6xl px-4 py-6 md:px-8 md:py-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-black text-slate-900">إدارة الباقات</h1>
            <p className="mt-1 text-sm text-slate-500">
              التحكم بأسعار الباقات وحدود المنتجات وميزاتها الظاهرة في الصفحة الرئيسية.
            </p>
          </div>
          <button
            type="button"
            onClick={reloadPlans}
            disabled={refreshing}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 transition cursor-pointer disabled:opacity-60"
          >
            <RefreshCw size={15} className={refreshing ? "animate-spin" : ""} />
            تحديث
          </button>
        </div>

        {loading ? (
          <div
            className={`mt-6 grid gap-5 ${
              plans.length >= 3 ? "md:grid-cols-2 lg:grid-cols-3" : "md:grid-cols-2"
            }`}
          >
            <div className="h-60 animate-pulse rounded-3xl bg-white border border-slate-100" />
            <div className="h-60 animate-pulse rounded-3xl bg-white border border-slate-100" />
          </div>
        ) : plans.length === 0 ? (
          <Card className="mt-6 py-14 text-center text-slate-400">
            <Layers size={36} className="mx-auto text-slate-200" />
            <p className="mt-2 text-sm font-bold">لا توجد باقات مسجلة حالياً.</p>
          </Card>
        ) : (
          <div
            className={`mt-6 grid gap-5 ${
              plans.length >= 3 ? "md:grid-cols-2 lg:grid-cols-3" : "md:grid-cols-2"
            }`}
          >
            {plans.map((plan) => {
              const isPaid = plan.code !== "free";
              return (
                <Card
                  key={plan.id}
                  className={`flex flex-col justify-between p-6 ${
                    isPaid ? "border-emerald-200 ring-1 ring-emerald-100" : ""
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <h2 className="text-xl font-black text-slate-900">
                            {plan.name}
                          </h2>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-black ${
                              plan.is_active
                                ? "bg-emerald-50 text-emerald-700"
                                : "bg-slate-100 text-slate-500"
                            }`}
                          >
                            {plan.is_active ? "مفعّلة" : "معطّلة"}
                          </span>
                        </div>
                        <p className="mt-1 text-xs font-mono text-slate-400" dir="ltr">
                          code: {plan.code}
                        </p>
                      </div>

                      <span
                        className={`grid h-10 w-10 place-items-center rounded-xl ${
                          isPaid
                            ? "bg-emerald-50 text-emerald-600"
                            : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {isPaid ? <Sparkles size={20} /> : <Layers size={20} />}
                      </span>
                    </div>

                    <div className="mt-5 flex items-baseline gap-2">
                      <span className="text-3xl font-black text-emerald-700">
                        {plan.price_sar === 0 ? "مجاناً" : `${plan.price_sar} ر.س`}
                      </span>
                      {plan.price_sar > 0 && (
                        <span className="text-xs font-bold text-slate-400">
                          / سنوياً (بالريال السعودي)
                        </span>
                      )}
                    </div>

                    <div className="mt-5 space-y-2.5 border-t border-slate-100 pt-4 text-sm text-slate-700">
                      <div className="flex items-center gap-2">
                        <Package size={16} className="shrink-0 text-emerald-600" />
                        <span>
                          الحد الأساسي للمنتجات: <b>{plan.max_products} منتج</b>
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <CheckCircle2
                          size={16}
                          className={`shrink-0 ${
                            plan.allows_extra_slots
                              ? "text-emerald-600"
                              : "text-slate-300"
                          }`}
                        />
                        {plan.allows_extra_slots ? (
                          <span>
                            الحزم الإضافية: <b>+{plan.extra_slot_size} منتج</b>{" "}
                            مقابل <b>{plan.extra_slot_price_sar} ر.س</b> لمرة واحدة
                          </span>
                        ) : (
                          <span className="text-slate-400">
                            لا تدعم شراء حزم منتجات إضافية
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="mt-4 border-t border-slate-100 pt-4">
                      <p className="mb-2 flex items-center gap-1.5 text-xs font-black text-slate-500">
                        <ListChecks size={14} className="text-emerald-600" />
                        الميزات الظاهرة ({plan.features.length})
                      </p>
                      {plan.features.length === 0 ? (
                        <p className="text-xs text-slate-400">
                          لا توجد نقاط ميزات محفوظة لهذه الباقة.
                        </p>
                      ) : (
                        <ul className="space-y-1.5 text-xs text-slate-600">
                          {plan.features.map((feat, idx) => (
                            <li key={idx} className="flex items-start gap-1.5">
                              <CheckCircle2
                                size={13}
                                className="mt-0.5 shrink-0 text-emerald-500"
                              />
                              <span>{feat}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>

                  <div className="mt-6 border-t border-slate-100 pt-4">
                    <Button
                      type="button"
                      variant="outline"
                      className="w-full"
                      onClick={() => setEditingPlan(plan)}
                    >
                      <Edit3 size={15} />
                      تعديل بيانات الباقة
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      {editingPlan && (
        <PlanEditModalBody
          key={editingPlan.id}
          plan={editingPlan}
          onClose={() => setEditingPlan(null)}
          onSaved={reloadPlans}
        />
      )}
    </AdminShell>
  );
}
