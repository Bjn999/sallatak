"use client";

import React, { useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import {
  OPTION_GROUP_NAME_MAX_LENGTH,
  OPTION_VALUE_LABEL_MAX_LENGTH,
  PRODUCT_OPTION_PRESETS,
  type ProductOptionGroup,
} from "@/lib/product-options";

function normalizeDigits(input: string): string {
  return input
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

function sanitizeDeltaInput(raw: string): string {
  const normalized = normalizeDigits(raw).replace(/,/g, ".");
  let out = "";
  let hasDot = false;
  let intDigits = 0;
  let fracDigits = 0;
  for (const ch of normalized) {
    if (ch >= "0" && ch <= "9") {
      if (!hasDot) {
        if (intDigits >= 8) continue;
        intDigits += 1;
        out += ch;
      } else {
        if (fracDigits >= 2) continue;
        fracDigits += 1;
        out += ch;
      }
    } else if (ch === "." && !hasDot) {
      hasDot = true;
      out += out === "" ? "0." : ".";
    }
  }
  return out;
}

interface ProductOptionsEditorProps {
  options: ProductOptionGroup[];
  onChange: (next: ProductOptionGroup[]) => void;
  maxGroups: number;
  maxValuesPerGroup: number;
  planCode: string;
  currencySymbol: string;
  readOnly?: boolean;
}

export function ProductOptionsEditor({
  options,
  onChange,
  maxGroups,
  maxValuesPerGroup,
  planCode,
  currencySymbol,
  readOnly = false,
}: ProductOptionsEditorProps) {
  const [expanded, setExpanded] = useState(() => options.length > 0);
  const [draftValueByGroup, setDraftValueByGroup] = useState<
    Record<number, { label: string; delta: string }>
  >({});
  const [localError, setLocalError] = useState("");

  const canAddGroup = !readOnly && options.length < maxGroups;

  const handleAddPreset = (presetGroup: ProductOptionGroup) => {
    setLocalError("");
    if (!canAddGroup) {
      setLocalError(
        planCode === "free"
          ? "الباقة المجانية تتيح مجموعة خيارات واحدة لكل منتج. قم بالترقية لإضافة حتى 3 مجموعات."
          : `الحد الأقصى لمجموعات الخيارات هو ${maxGroups} مجموعات.`
      );
      return;
    }

    const exists = options.some(
      (g) => g.name.trim().toLowerCase() === presetGroup.name.trim().toLowerCase()
    );
    if (exists) {
      setLocalError(`مجموعة "${presetGroup.name}" مضافة بالفعل.`);
      return;
    }

    const trimmedValues = presetGroup.values
      .slice(0, maxValuesPerGroup)
      .map((v) => ({ ...v }));

    onChange([...options, { name: presetGroup.name, values: trimmedValues }]);
    setExpanded(true);
  };

  const handleAddCustomGroup = () => {
    setLocalError("");
    if (!canAddGroup) {
      setLocalError(
        planCode === "free"
          ? "الباقة المجانية تتيح مجموعة خيارات واحدة لكل منتج. قم بالترقية لإضافة حتى 3 مجموعات."
          : `الحد الأقصى لمجموعات الخيارات هو ${maxGroups} مجموعات.`
      );
      return;
    }

    const defaultName =
      options.length === 0
        ? "المقاس"
        : options.length === 1
        ? "اللون"
        : "خيار إضافي";
    const uniqueName = options.some(
      (g) => g.name.trim().toLowerCase() === defaultName.toLowerCase()
    )
      ? `خيار ${options.length + 1}`
      : defaultName;

    onChange([...options, { name: uniqueName, values: [] }]);
    setExpanded(true);
  };

  const handleUpdateGroupName = (groupIdx: number, nextName: string) => {
    setLocalError("");
    onChange(
      options.map((g, idx) =>
        idx === groupIdx ? { ...g, name: nextName } : g
      )
    );
  };

  const handleRemoveGroup = (groupIdx: number) => {
    setLocalError("");
    onChange(options.filter((_, idx) => idx !== groupIdx));
  };

  const handleAddValue = (groupIdx: number) => {
    setLocalError("");
    const group = options[groupIdx];
    if (!group) return;

    if (group.values.length >= maxValuesPerGroup) {
      setLocalError(
        `الحد الأقصى للقيم داخل "${group.name || "المجموعة"}" هو ${maxValuesPerGroup} قيمة.`
      );
      return;
    }

    const draft = draftValueByGroup[groupIdx] || { label: "", delta: "" };
    const cleanLabel = draft.label.trim();
    if (!cleanLabel) {
      setLocalError("اكتب اسم الخيار أولاً (مثلاً: M أو 100 مل).");
      return;
    }
    if (
      group.values.some(
        (v) => v.label.trim().toLowerCase() === cleanLabel.toLowerCase()
      )
    ) {
      setLocalError(`الخيار "${cleanLabel}" مضاف بالفعل داخل هذه المجموعة.`);
      return;
    }

    const parsedDelta =
      draft.delta.trim() === "" ? 0 : Math.max(0, Number(draft.delta) || 0);

    onChange(
      options.map((g, idx) =>
        idx === groupIdx
          ? {
              ...g,
              values: [
                ...g.values,
                {
                  label: cleanLabel,
                  price_delta: Math.round(parsedDelta * 100) / 100,
                  available: true,
                },
              ],
            }
          : g
      )
    );
    setDraftValueByGroup((prev) => ({
      ...prev,
      [groupIdx]: { label: "", delta: "" },
    }));
  };

  const handleToggleValueAvailable = (groupIdx: number, valIdx: number) => {
    if (readOnly) return;
    onChange(
      options.map((g, gi) =>
        gi === groupIdx
          ? {
              ...g,
              values: g.values.map((v, vi) =>
                vi === valIdx ? { ...v, available: !v.available } : v
              ),
            }
          : g
      )
    );
  };

  const handleUpdateValueDelta = (
    groupIdx: number,
    valIdx: number,
    rawDelta: string
  ) => {
    if (readOnly) return;
    const clean = sanitizeDeltaInput(rawDelta);
    const num = clean === "" ? 0 : Number(clean);
    onChange(
      options.map((g, gi) =>
        gi === groupIdx
          ? {
              ...g,
              values: g.values.map((v, vi) =>
                vi === valIdx
                  ? {
                      ...v,
                      price_delta: Number.isFinite(num)
                        ? Math.round(num * 100) / 100
                        : 0,
                    }
                  : v
              ),
            }
          : g
      )
    );
  };

  const handleRemoveValue = (groupIdx: number, valIdx: number) => {
    if (readOnly) return;
    onChange(
      options.map((g, gi) =>
        gi === groupIdx
          ? { ...g, values: g.values.filter((_, vi) => vi !== valIdx) }
          : g
      )
    );
  };

  return (
    <div className="mt-5 rounded-2xl border border-slate-200/80 bg-slate-50/60 overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-right hover:bg-slate-100/60 transition cursor-pointer"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-white border border-slate-200 text-emerald-600">
            <SlidersHorizontal size={15} />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-black text-slate-800">
                خيارات المنتج (مقاس، لون، حجم...)
              </span>
              {options.length > 0 ? (
                <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-black text-emerald-700">
                  {options.length} / {maxGroups}
                </span>
              ) : (
                <span className="text-[11px] font-medium text-slate-400">
                  اختياري
                </span>
              )}
            </div>
            <p className="truncate text-[11px] text-slate-400">
              {options.length > 0
                ? options.map((g) => g.name || "خيار").join(" · ")
                : "أضف مقاسات أو ألواناً أو أحجام عبوات مع فرق سعر اختياري"}
            </p>
          </div>
        </div>

        <span className="shrink-0 text-slate-400">
          {expanded ? <ChevronUp size={17} /> : <ChevronDown size={17} />}
        </span>
      </button>

      {expanded && (
        <div className="border-t border-slate-200/70 p-4 space-y-3.5 bg-white">
          {localError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-bold text-rose-700">
              {localError}
            </div>
          )}

          {/* قوالب سريعة بضغطة واحدة */}
          {!readOnly && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500">
                  <Sparkles size={12} className="text-emerald-500" />
                  إضافة سريعة:
                </span>
                <span className="text-[10px] font-bold text-slate-400">
                  {planCode === "free"
                    ? `الباقة المجانية: مجموعة واحدة (حتى ${maxValuesPerGroup} خيارات)`
                    : `حتى ${maxGroups} مجموعات (${maxValuesPerGroup} خياراً لكل مجموعة)`}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {PRODUCT_OPTION_PRESETS.map((preset) => {
                  const alreadyAdded = options.some(
                    (g) =>
                      g.name.trim().toLowerCase() ===
                      preset.group.name.trim().toLowerCase()
                  );
                  return (
                    <button
                      key={preset.title}
                      type="button"
                      disabled={!canAddGroup || alreadyAdded}
                      onClick={() => handleAddPreset(preset.group)}
                      className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700 disabled:opacity-40 transition cursor-pointer disabled:cursor-not-allowed"
                    >
                      <Plus size={11} />
                      {preset.title}
                    </button>
                  );
                })}
                <button
                  type="button"
                  disabled={!canAddGroup}
                  onClick={handleAddCustomGroup}
                  className="inline-flex items-center gap-1 rounded-full border border-dashed border-emerald-300 bg-emerald-50/50 px-2.5 py-1 text-[11px] font-black text-emerald-700 hover:bg-emerald-100 disabled:opacity-40 transition cursor-pointer disabled:cursor-not-allowed"
                >
                  <Plus size={11} />
                  مجموعة مخصصة
                </button>
              </div>
            </div>
          )}

          {/* قائمة المجموعات المضافة */}
          {options.length > 0 ? (
            <div className="space-y-3">
              {options.map((group, gIdx) => {
                const draft = draftValueByGroup[gIdx] || {
                  label: "",
                  delta: "",
                };
                const atValueLimit = group.values.length >= maxValuesPerGroup;

                return (
                  <div
                    key={gIdx}
                    className="rounded-2xl border border-slate-200/90 bg-slate-50/60 p-3 space-y-2.5"
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        maxLength={OPTION_GROUP_NAME_MAX_LENGTH}
                        disabled={readOnly}
                        value={group.name}
                        onChange={(e) =>
                          handleUpdateGroupName(gIdx, e.target.value)
                        }
                        placeholder="اسم المجموعة (مثلاً: المقاس، اللون، الحجم)"
                        className="h-9 flex-1 rounded-xl border border-slate-200 bg-white px-3 text-xs font-black text-slate-900 outline-none focus:border-emerald-500 disabled:bg-slate-100"
                      />
                      <span className="shrink-0 text-[10px] font-bold text-slate-400">
                        {group.values.length} / {maxValuesPerGroup}
                      </span>
                      {!readOnly && (
                        <button
                          type="button"
                          onClick={() => handleRemoveGroup(gIdx)}
                          className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100 transition cursor-pointer"
                          title="حذف المجموعة"
                          aria-label="حذف المجموعة"
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>

                    {/* قيم المجموعة */}
                    {group.values.length > 0 && (
                      <div className="space-y-1.5">
                        {group.values.map((val, vIdx) => (
                          <div
                            key={`${val.label}-${vIdx}`}
                            className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-white px-2.5 py-1.5 text-xs ${
                              val.available
                                ? "border-slate-200/80"
                                : "border-rose-200/80 bg-rose-50/30"
                            }`}
                          >
                            <span
                              className={`font-bold ${
                                val.available
                                  ? "text-slate-800"
                                  : "text-slate-400 line-through"
                              }`}
                            >
                              {val.label}
                            </span>

                            <div className="flex items-center gap-1.5">
                              {/* فرق السعر الاختياري */}
                              <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5">
                                <span className="text-[10px] font-bold text-slate-400">
                                  +
                                </span>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  dir="ltr"
                                  disabled={readOnly}
                                  value={
                                    val.price_delta > 0
                                      ? String(val.price_delta)
                                      : ""
                                  }
                                  onChange={(e) =>
                                    handleUpdateValueDelta(
                                      gIdx,
                                      vIdx,
                                      e.target.value
                                    )
                                  }
                                  placeholder="0"
                                  title="زيادة السعر عن السعر الأساسي (اختياري)"
                                  className="w-14 bg-transparent text-left font-mono text-[11px] font-bold text-slate-800 outline-none disabled:text-slate-400"
                                />
                                <span className="text-[10px] font-bold text-slate-400">
                                  {currencySymbol}
                                </span>
                              </div>

                              {/* زر تبديل التوفر بضغطة واحدة */}
                              <button
                                type="button"
                                disabled={readOnly}
                                onClick={() =>
                                  handleToggleValueAvailable(gIdx, vIdx)
                                }
                                className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-black transition cursor-pointer disabled:cursor-default ${
                                  val.available
                                    ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                                    : "bg-rose-50 text-rose-600 hover:bg-rose-100"
                                }`}
                                title="اضغط لتغيير حالة توفر هذا الخيار"
                              >
                                {val.available ? (
                                  <>
                                    <CheckCircle2 size={11} />
                                    متوفر
                                  </>
                                ) : (
                                  <>
                                    <XCircle size={11} />
                                    منتهي
                                  </>
                                )}
                              </button>

                              {!readOnly && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveValue(gIdx, vIdx)}
                                  className="grid h-6 w-6 place-items-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition cursor-pointer"
                                  aria-label="حذف الخيار"
                                >
                                  <X size={13} />
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* إضافة قيمة جديدة داخل المجموعة */}
                    {!readOnly && !atValueLimit && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <input
                          type="text"
                          maxLength={OPTION_VALUE_LABEL_MAX_LENGTH}
                          value={draft.label}
                          onChange={(e) =>
                            setDraftValueByGroup((prev) => ({
                              ...prev,
                              [gIdx]: {
                                label: e.target.value,
                                delta: prev[gIdx]?.delta || "",
                              },
                            }))
                          }
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              handleAddValue(gIdx);
                            }
                          }}
                          placeholder="أضف قيمة (مثلاً: XL، أحمر، 100 مل)..."
                          className="h-9 min-w-[140px] flex-1 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium outline-none focus:border-emerald-500"
                        />
                        <input
                          type="text"
                          inputMode="decimal"
                          dir="ltr"
                          value={draft.delta}
                          onChange={(e) =>
                            setDraftValueByGroup((prev) => ({
                              ...prev,
                              [gIdx]: {
                                label: prev[gIdx]?.label || "",
                                delta: sanitizeDeltaInput(e.target.value),
                              },
                            }))
                          }
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              handleAddValue(gIdx);
                            }
                          }}
                          placeholder={`+0 ${currencySymbol}`}
                          title="زيادة السعر (اختياري)"
                          className="h-9 w-24 rounded-xl border border-slate-200 bg-white px-2.5 text-left font-mono text-xs font-bold outline-none focus:border-emerald-500"
                        />
                        <button
                          type="button"
                          onClick={() => handleAddValue(gIdx)}
                          className="inline-flex h-9 shrink-0 items-center gap-1 rounded-xl bg-slate-900 px-3 text-xs font-bold text-white hover:bg-slate-800 transition cursor-pointer"
                        >
                          <Plus size={13} />
                          إضافة
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            readOnly && (
              <p className="text-xs text-slate-400">
                لا توجد خيارات إضافية لهذا المنتج.
              </p>
            )
          )}
        </div>
      )}
    </div>
  );
}
