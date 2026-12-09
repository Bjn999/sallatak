"use client";

import React, { useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  Edit3,
  Eye,
  EyeOff,
  FolderKanban,
  Layers,
  Loader2,
  Lock,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { getCategorySuggestionsForStore } from "@/lib/store-utils";
import { getErrorMessage } from "@/lib/utils";

export interface ProductCategoryItem {
  id: string;
  name: string;
  sort_order: number;
  is_active: boolean;
  created_at?: string;
}

export interface CategoryProductSummary {
  id: string;
  product_code: string;
  name: string;
  category_id: string | null;
}

interface ProductCategoriesModalProps {
  isOpen: boolean;
  onClose: () => void;
  storeId: string;
  storeCategory: string;
  planCode: string;
  maxCategories: number;
  isExpired: boolean;
  categories: ProductCategoryItem[];
  products: CategoryProductSummary[];
  onChanged: () => Promise<void>;
  onRequestUpgrade: () => void;
  onRequestRenewal: () => void;
}

function ProductCategoriesModalBody({
  onClose,
  storeId,
  storeCategory,
  planCode,
  maxCategories,
  isExpired,
  categories,
  products,
  onChanged,
  onRequestUpgrade,
  onRequestRenewal,
}: Omit<ProductCategoriesModalProps, "isOpen">) {
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // التعديل السريع للاسم
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");

  // تأكيد حذف القسم
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // توزيع المنتجات الجماعي على قسم
  const [assignCategoryId, setAssignCategoryId] = useState<string | null>(null);
  const [assignSearch, setAssignSearch] = useState("");
  const [selectedProductIds, setSelectedProductIds] = useState<Set<string>>(
    () => new Set()
  );

  const countByCategory = useMemo(() => {
    const map: Record<string, number> = {};
    for (const p of products) {
      if (p.category_id) {
        map[p.category_id] = (map[p.category_id] || 0) + 1;
      }
    }
    return map;
  }, [products]);

  const atLimit = !isExpired && categories.length >= maxCategories;

  const availableSuggestions = useMemo(() => {
    const existingNames = new Set(
      categories.map((c) => c.name.trim().toLowerCase())
    );
    return getCategorySuggestionsForStore(storeCategory).filter(
      (s) => !existingNames.has(s.trim().toLowerCase())
    );
  }, [categories, storeCategory]);

  const activeAssignCategory = useMemo(
    () => categories.find((c) => c.id === assignCategoryId) || null,
    [categories, assignCategoryId]
  );

  const filteredAssignProducts = useMemo(() => {
    const q = assignSearch.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.product_code.toLowerCase().includes(q)
    );
  }, [products, assignSearch]);

  const clearFeedback = () => {
    setError("");
    setNotice("");
  };

  const handleCreateCategory = async (rawName: string) => {
    clearFeedback();
    if (isExpired) {
      onRequestRenewal();
      return;
    }

    const clean = rawName.trim();
    if (!clean) {
      setError("يرجى إدخال اسم القسم.");
      return;
    }
    if (clean.length > 40) {
      setError("الحد الأقصى لطول اسم القسم هو 40 حرفاً.");
      return;
    }
    if (atLimit) {
      setError(
        planCode === "free"
          ? `وصلت للحد الأقصى للأقسام في الباقة المجانية (${maxCategories} أقسام). يمكنك الترقية لإضافة حتى 30 قسماً.`
          : `وصلت للحد الأقصى المسموح به للأقسام (${maxCategories} قسماً).`
      );
      return;
    }

    const duplicate = categories.some(
      (c) => c.name.trim().toLowerCase() === clean.toLowerCase()
    );
    if (duplicate) {
      setError("يوجد قسم بهذا الاسم بالفعل في متجرك.");
      return;
    }

    setBusy(true);
    try {
      const nextSort =
        categories.length > 0
          ? Math.max(...categories.map((c) => c.sort_order)) + 1
          : 0;
      const supabase = createClient();
      const { error: insertErr } = await supabase
        .from("product_categories")
        .insert([
          {
            store_id: storeId,
            name: clean,
            sort_order: nextSort,
            is_active: true,
          },
        ]);

      if (insertErr) throw insertErr;

      setNewName("");
      await onChanged();
      setNotice(`تمت إضافة القسم "${clean}" بنجاح.`);
    } catch (err: unknown) {
      setError(getErrorMessage(err, "تعذر إضافة القسم."));
    } finally {
      setBusy(false);
    }
  };

  const handleStartEdit = (cat: ProductCategoryItem) => {
    clearFeedback();
    if (isExpired) {
      onRequestRenewal();
      return;
    }
    setConfirmDeleteId(null);
    setEditingId(cat.id);
    setEditingName(cat.name);
  };

  const handleSaveEdit = async (catId: string) => {
    clearFeedback();
    if (isExpired) {
      onRequestRenewal();
      return;
    }
    const clean = editingName.trim();
    if (!clean || clean.length > 40) {
      setError("يجب أن يكون اسم القسم بين حرف واحد و40 حرفاً.");
      return;
    }
    const duplicate = categories.some(
      (c) => c.id !== catId && c.name.trim().toLowerCase() === clean.toLowerCase()
    );
    if (duplicate) {
      setError("يوجد قسم آخر بهذا الاسم بالفعل.");
      return;
    }

    setBusy(true);
    try {
      const supabase = createClient();
      const { error: updErr } = await supabase
        .from("product_categories")
        .update({ name: clean })
        .eq("id", catId)
        .eq("store_id", storeId);

      if (updErr) throw updErr;

      setEditingId(null);
      setEditingName("");
      await onChanged();
      setNotice("تم تحديث اسم القسم بنجاح.");
    } catch (err: unknown) {
      setError(getErrorMessage(err, "تعذر تحديث القسم."));
    } finally {
      setBusy(false);
    }
  };

  const handleToggleActive = async (cat: ProductCategoryItem) => {
    clearFeedback();
    if (isExpired) {
      onRequestRenewal();
      return;
    }
    setBusy(true);
    try {
      const supabase = createClient();
      const { error: updErr } = await supabase
        .from("product_categories")
        .update({ is_active: !cat.is_active })
        .eq("id", cat.id)
        .eq("store_id", storeId);

      if (updErr) throw updErr;
      await onChanged();
      setNotice(
        !cat.is_active
          ? `تم إظهار قسم "${cat.name}" في واجهة المتجر.`
          : `تم إخفاء قسم "${cat.name}" مؤقتاً من شريط المتجر (المنتجات تظل ظاهرة في "الكل").`
      );
    } catch (err: unknown) {
      setError(getErrorMessage(err, "تعذر تغيير حالة القسم."));
    } finally {
      setBusy(false);
    }
  };

  const handleMove = async (index: number, delta: -1 | 1) => {
    clearFeedback();
    if (isExpired) {
      onRequestRenewal();
      return;
    }
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= categories.length) return;

    setBusy(true);
    try {
      const reordered = [...categories];
      const temp = reordered[index];
      reordered[index] = reordered[targetIdx];
      reordered[targetIdx] = temp;

      const supabase = createClient();
      // تحديث الترتيب بوضوح لكل عنصر تغيّر موضعه
      await Promise.all(
        reordered.map((c, idx) =>
          supabase
            .from("product_categories")
            .update({ sort_order: idx })
            .eq("id", c.id)
            .eq("store_id", storeId)
        )
      );

      await onChanged();
    } catch (err: unknown) {
      setError(getErrorMessage(err, "تعذر إعادة ترتيب الأقسام."));
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDelete = async (catId: string) => {
    clearFeedback();
    if (isExpired) {
      onRequestRenewal();
      return;
    }
    setBusy(true);
    try {
      const supabase = createClient();
      const { error: delErr } = await supabase
        .from("product_categories")
        .delete()
        .eq("id", catId)
        .eq("store_id", storeId);

      if (delErr) throw delErr;
      setConfirmDeleteId(null);
      await onChanged();
      setNotice("تم حذف القسم بنجاح وبقيت جميع المنتجات محفوظة دون حذف.");
    } catch (err: unknown) {
      setError(getErrorMessage(err, "تعذر حذف القسم."));
    } finally {
      setBusy(false);
    }
  };

  const handleOpenAssign = (cat: ProductCategoryItem) => {
    clearFeedback();
    if (isExpired) {
      onRequestRenewal();
      return;
    }
    const initialSet = new Set(
      products.filter((p) => p.category_id === cat.id).map((p) => p.id)
    );
    setSelectedProductIds(initialSet);
    setAssignSearch("");
    setAssignCategoryId(cat.id);
  };

  const toggleProductSelection = (productId: string) => {
    setSelectedProductIds((prev) => {
      const next = new Set(prev);
      if (next.has(productId)) {
        next.delete(productId);
      } else {
        next.add(productId);
      }
      return next;
    });
  };

  const handleSaveAssign = async () => {
    if (!activeAssignCategory) return;
    clearFeedback();
    if (isExpired) {
      onRequestRenewal();
      return;
    }

    const toAssign = products
      .filter(
        (p) =>
          selectedProductIds.has(p.id) &&
          p.category_id !== activeAssignCategory.id
      )
      .map((p) => p.id);

    const toUnassign = products
      .filter(
        (p) =>
          !selectedProductIds.has(p.id) &&
          p.category_id === activeAssignCategory.id
      )
      .map((p) => p.id);

    if (toAssign.length === 0 && toUnassign.length === 0) {
      setAssignCategoryId(null);
      return;
    }

    setBusy(true);
    try {
      const supabase = createClient();

      if (toAssign.length > 0) {
        const { error: err1 } = await supabase
          .from("products")
          .update({ category_id: activeAssignCategory.id })
          .eq("store_id", storeId)
          .in("id", toAssign);
        if (err1) throw err1;
      }

      if (toUnassign.length > 0) {
        const { error: err2 } = await supabase
          .from("products")
          .update({ category_id: null })
          .eq("store_id", storeId)
          .in("id", toUnassign);
        if (err2) throw err2;
      }

      await onChanged();
      setAssignCategoryId(null);
      setNotice(
        `تم تحديث منتجات قسم "${activeAssignCategory.name}" بنجاح.`
      );
    } catch (err: unknown) {
      setError(getErrorMessage(err, "تعذر تحديث توزيع المنتجات."));
    } finally {
      setBusy(false);
    }
  };

  const categoryNameMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const c of categories) map[c.id] = c.name;
    return map;
  }, [categories]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-3 sm:p-5"
      onClick={() => !busy && onClose()}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl text-right"
        dir="rtl"
      >
        {/* الرأس */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-emerald-50 text-emerald-600">
              <FolderKanban size={20} />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-black text-slate-900 sm:text-xl">
                  {activeAssignCategory
                    ? `توزيع المنتجات على قسم "${activeAssignCategory.name}"`
                    : "إدارة أقسام المتجر"}
                </h2>
                {!activeAssignCategory && (
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-black ${
                      atLimit
                        ? "bg-amber-50 text-amber-700 border border-amber-200"
                        : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {categories.length} / {maxCategories} قسم
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500">
                {activeAssignCategory
                  ? "اختر المنتجات التي تندرج تحت هذا القسم دفعة واحدة."
                  : "رتّب منتجاتك في أقسام أنيقة تظهر كشريط تصفح سريع لعملائك."}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (activeAssignCategory) {
                setAssignCategoryId(null);
              } else {
                onClose();
              }
            }}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition cursor-pointer disabled:opacity-40"
            aria-label="إغلاق"
          >
            <X size={20} />
          </button>
        </div>

        {/* التنبيهات */}
        {(error || notice || isExpired) && (
          <div className="space-y-2 px-5 pt-4 sm:px-6">
            {isExpired && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-bold text-amber-900">
                <span className="flex items-center gap-1.5">
                  <Lock size={14} className="shrink-0 text-amber-600" />
                  انتهى اشتراكك — إدارة الأقسام مقيدة للقراءة فقط حتى التجديد.
                </span>
                <button
                  type="button"
                  onClick={onRequestRenewal}
                  className="rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-black text-white hover:bg-amber-700 cursor-pointer"
                >
                  تجديد الآن
                </button>
              </div>
            )}

            {error && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-bold text-rose-700">
                {error}
              </div>
            )}

            {notice && !error && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-bold text-emerald-700">
                {notice}
              </div>
            )}
          </div>
        )}

        {/* محتوى المودال: إما وضع التوزيع الجماعي أو قائمة الأقسام */}
        {activeAssignCategory ? (
          <>
            <div className="border-b border-slate-100 px-5 py-3.5 sm:px-6">
              <div className="relative">
                <Search
                  size={15}
                  className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
                />
                <input
                  type="text"
                  value={assignSearch}
                  onChange={(e) => setAssignSearch(e.target.value)}
                  placeholder="ابحث باسم المنتج أو رقمه (مثل P-1001)..."
                  className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 pr-9 pl-3 text-xs outline-none focus:border-emerald-500 focus:bg-white transition"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-3 sm:px-6">
              {products.length === 0 ? (
                <p className="py-10 text-center text-xs font-bold text-slate-400">
                  لا توجد منتجات في متجرك بعد.
                </p>
              ) : filteredAssignProducts.length === 0 ? (
                <p className="py-10 text-center text-xs font-bold text-slate-400">
                  لا توجد منتجات مطابقة للبحث.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {filteredAssignProducts.map((p) => {
                    const checked = selectedProductIds.has(p.id);
                    const otherCatName =
                      p.category_id &&
                      p.category_id !== activeAssignCategory.id
                        ? categoryNameMap[p.category_id]
                        : null;

                    return (
                      <label
                        key={p.id}
                        className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 transition ${
                          checked
                            ? "border-emerald-300 bg-emerald-50/60"
                            : "border-slate-200/80 bg-white hover:bg-slate-50"
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleProductSelection(p.id)}
                            className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                          />
                          <span
                            dir="ltr"
                            className="shrink-0 rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-black text-slate-700"
                          >
                            {p.product_code}
                          </span>
                          <span className="truncate text-xs font-bold text-slate-900">
                            {p.name}
                          </span>
                        </div>

                        {otherCatName && (
                          <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500">
                            حالياً: {otherCatName}
                          </span>
                        )}
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/70 px-5 py-3.5 sm:px-6">
              <span className="text-xs font-bold text-slate-600">
                المحدد: <b className="text-emerald-700">{selectedProductIds.size}</b>{" "}
                منتج
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => setAssignCategoryId(null)}
                >
                  رجوع
                </Button>
                <Button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSaveAssign()}
                >
                  {busy ? (
                    <>
                      <Loader2 size={14} className="animate-spin" />
                      جارٍ الحفظ...
                    </>
                  ) : (
                    <>
                      <Check size={14} />
                      حفظ التوزيع
                    </>
                  )}
                </Button>
              </div>
            </div>
          </>
        ) : (
          <>
            {/* شريط إضافة قسم جديد + اقتراحات سريعة */}
            <div className="border-b border-slate-100 bg-slate-50/60 px-5 py-4 sm:px-6">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleCreateCategory(newName);
                }}
                className="flex flex-col gap-2 sm:flex-row"
              >
                <input
                  type="text"
                  maxLength={40}
                  disabled={busy || isExpired || atLimit}
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder={
                    atLimit
                      ? "وصلت إلى الحد الأقصى للأقسام في باقتك الحالية"
                      : "أدخل اسم القسم الجديد (مثلاً: عبايات، عطور، وجبات...)"
                  }
                  className="h-10 flex-1 rounded-xl border border-slate-200 bg-white px-3.5 text-sm outline-none focus:border-emerald-500 disabled:bg-slate-100 disabled:text-slate-400"
                />
                <Button
                  type="submit"
                  disabled={busy || isExpired || atLimit || !newName.trim()}
                  className="h-10 shrink-0"
                >
                  {busy ? (
                    <Loader2 size={15} className="animate-spin" />
                  ) : (
                    <Plus size={16} />
                  )}
                  إضافة قسم
                </Button>
              </form>

              {atLimit && planCode === "free" && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900">
                  <span>
                    الباقة المجانية تتيح حتى 3 أقسام. قم بالترقية للباقة
                    الاحترافية لإضافة حتى 30 قسماً.
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onRequestUpgrade();
                    }}
                    className="rounded-lg bg-amber-600 px-3 py-1 text-[11px] font-black text-white hover:bg-amber-700 cursor-pointer"
                  >
                    ترقية الباقة
                  </button>
                </div>
              )}

              {!isExpired && !atLimit && availableSuggestions.length > 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-400 ml-1">
                    <Sparkles size={12} className="text-emerald-500" />
                    اقتراحات سريعة:
                  </span>
                  {availableSuggestions.map((suggestion) => (
                    <button
                      key={suggestion}
                      type="button"
                      disabled={busy}
                      onClick={() => void handleCreateCategory(suggestion)}
                      className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700 transition cursor-pointer disabled:opacity-50"
                    >
                      <Plus size={11} />
                      {suggestion}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* قائمة الأقسام الحالية */}
            <div className="flex-1 overflow-y-auto px-5 py-4 sm:px-6">
              {categories.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-10 text-center">
                  <span className="grid h-14 w-14 place-items-center rounded-2xl bg-slate-100 text-slate-400">
                    <Layers size={26} />
                  </span>
                  <p className="mt-3 text-sm font-black text-slate-700">
                    لم تنشئ أي أقسام بعد
                  </p>
                  <p className="mt-1 max-w-sm text-xs leading-5 text-slate-400">
                    الأقسام اختيارية بالكامل — أضف أول قسم من الأعلى أو اختر من
                    الاقتراحات السريعة لتظهر كشريط تصفّح أنيق في متجرك.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {categories.map((cat, idx) => {
                    const count = countByCategory[cat.id] || 0;
                    const isEditing = editingId === cat.id;
                    const isDeleting = confirmDeleteId === cat.id;

                    return (
                      <div
                        key={cat.id}
                        className={`rounded-2xl border p-3 transition ${
                          !cat.is_active
                            ? "border-slate-200 bg-slate-50/80 opacity-80"
                            : "border-slate-200/80 bg-white"
                        }`}
                      >
                        {isEditing ? (
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              maxLength={40}
                              autoFocus
                              value={editingName}
                              onChange={(e) => setEditingName(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  void handleSaveEdit(cat.id);
                                } else if (e.key === "Escape") {
                                  setEditingId(null);
                                }
                              }}
                              className="h-9 flex-1 rounded-xl border border-emerald-400 bg-white px-3 text-xs font-bold outline-none focus:ring-2 focus:ring-emerald-500/20"
                            />
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleSaveEdit(cat.id)}
                              className="inline-flex h-9 items-center gap-1 rounded-xl bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-700 cursor-pointer disabled:opacity-50"
                            >
                              <Check size={13} />
                              حفظ
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setEditingId(null)}
                              className="h-9 rounded-xl bg-slate-100 px-3 text-xs font-bold text-slate-600 hover:bg-slate-200 cursor-pointer"
                            >
                              إلغاء
                            </button>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              {/* أسهم إعادة الترتيب */}
                              <div className="flex flex-col gap-0.5">
                                <button
                                  type="button"
                                  disabled={busy || isExpired || idx === 0}
                                  onClick={() => void handleMove(idx, -1)}
                                  className="grid h-5 w-5 place-items-center rounded bg-slate-100 text-slate-500 hover:bg-slate-200 hover:text-slate-800 disabled:opacity-25 cursor-pointer"
                                  title="نقل للأعلى"
                                  aria-label="نقل للأعلى"
                                >
                                  <ArrowUp size={11} />
                                </button>
                                <button
                                  type="button"
                                  disabled={
                                    busy ||
                                    isExpired ||
                                    idx === categories.length - 1
                                  }
                                  onClick={() => void handleMove(idx, 1)}
                                  className="grid h-5 w-5 place-items-center rounded bg-slate-100 text-slate-500 hover:bg-slate-200 hover:text-slate-800 disabled:opacity-25 cursor-pointer"
                                  title="نقل للأسفل"
                                  aria-label="نقل للأسفل"
                                >
                                  <ArrowDown size={11} />
                                </button>
                              </div>

                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="truncate text-sm font-black text-slate-900">
                                    {cat.name}
                                  </span>
                                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                                    {count} {count === 1 ? "منتج" : "منتجات"}
                                  </span>
                                  {!cat.is_active && (
                                    <span className="rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-bold text-amber-700">
                                      مخفي
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              {products.length > 0 && (
                                <button
                                  type="button"
                                  disabled={busy || isExpired}
                                  onClick={() => handleOpenAssign(cat)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1.5 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100 transition cursor-pointer disabled:opacity-40"
                                  title="ربط منتجات موجودة بهذا القسم"
                                >
                                  <Layers size={12} />
                                  توزيع منتجات
                                </button>
                              )}

                              <button
                                type="button"
                                disabled={busy || isExpired}
                                onClick={() => void handleToggleActive(cat)}
                                className="grid h-8 w-8 place-items-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition cursor-pointer disabled:opacity-40"
                                title={
                                  cat.is_active
                                    ? "إخفاء مؤقت من شريط المتجر"
                                    : "إظهار في شريط المتجر"
                                }
                                aria-label="تبديل ظهور القسم"
                              >
                                {cat.is_active ? (
                                  <Eye size={14} />
                                ) : (
                                  <EyeOff size={14} />
                                )}
                              </button>

                              <button
                                type="button"
                                disabled={busy || isExpired}
                                onClick={() => handleStartEdit(cat)}
                                className="grid h-8 w-8 place-items-center rounded-lg bg-blue-50 text-blue-600 hover:bg-blue-100 transition cursor-pointer disabled:opacity-40"
                                title="تعديل الاسم"
                                aria-label="تعديل الاسم"
                              >
                                <Edit3 size={14} />
                              </button>

                              <button
                                type="button"
                                disabled={busy || isExpired}
                                onClick={() =>
                                  setConfirmDeleteId(
                                    isDeleting ? null : cat.id
                                  )
                                }
                                className="grid h-8 w-8 place-items-center rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100 transition cursor-pointer disabled:opacity-40"
                                title="حذف القسم"
                                aria-label="حذف القسم"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </div>
                        )}

                        {isDeleting && !isEditing && (
                          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50/70 px-3 py-2 text-xs">
                            <span className="font-bold text-rose-800">
                              سيتم حذف القسم فقط ولن تُحذف المنتجات المرتبطة به
                              {count > 0 ? ` (${count} منتج)` : ""}. متأكد؟
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => setConfirmDeleteId(null)}
                                className="rounded-lg bg-white px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                              >
                                إلغاء
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleConfirmDelete(cat.id)}
                                className="rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-black text-white hover:bg-rose-700 cursor-pointer disabled:opacity-50"
                              >
                                نعم، احذف القسم
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/70 px-5 py-3 text-[11px] text-slate-500 sm:px-6">
              <span>
                ملاحظة: الأقسام الفارغة أو المخفية لا تظهر تلقائياً لعملاء المتجر.
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onClose}
              >
                تم
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function ProductCategoriesModal({
  isOpen,
  ...rest
}: ProductCategoriesModalProps) {
  if (!isOpen) return null;
  return <ProductCategoriesModalBody {...rest} />;
}
