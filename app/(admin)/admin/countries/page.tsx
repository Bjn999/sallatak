"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Edit3,
  Globe,
  Plus,
  RefreshCw,
  Search,
  ToggleLeft,
  ToggleRight,
  X,
} from "lucide-react";
import { AdminShell } from "@/components/admin/admin-shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  TablePagination,
  paginateItems,
} from "@/components/ui/table-pagination";
import { useToast } from "@/components/ui/toast";
import { createClient } from "@/lib/supabase/client";
import { getErrorMessage } from "@/lib/utils";

type AdminCountryRow = {
  code: string;
  name_ar: string;
  name_en: string;
  dial_code: string;
  timezone: string;
  default_currency: "YER" | "SAR" | "USD";
  phone_min_length: number;
  phone_max_length: number;
  phone_pattern: string | null;
  phone_example: string | null;
  is_active: boolean;
  sort_order: number;
};

type CountryFilter = "all" | "active" | "inactive";

async function fetchAdminCountries(): Promise<AdminCountryRow[]> {
  const db = createClient();
  const { data, error } = await db
    .from("countries")
    .select(
      "code, name_ar, name_en, dial_code, timezone, default_currency, phone_min_length, phone_max_length, phone_pattern, phone_example, is_active, sort_order"
    )
    .order("sort_order", { ascending: true })
    .order("name_ar", { ascending: true });

  if (error) throw error;
  return (data || []).map((row) => ({
    ...row,
    phone_min_length: Number(row.phone_min_length ?? 8),
    phone_max_length: Number(row.phone_max_length ?? 10),
    is_active: Boolean(row.is_active),
    sort_order: Number(row.sort_order ?? 0),
  })) as AdminCountryRow[];
}

function CountryFormModalBody({
  country,
  onClose,
  onSaved,
}: {
  country: AdminCountryRow | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const toast = useToast();
  const isEdit = Boolean(country);

  const [code, setCode] = useState(country?.code || "");
  const [nameAr, setNameAr] = useState(country?.name_ar || "");
  const [nameEn, setNameEn] = useState(country?.name_en || "");
  const [dialCode, setDialCode] = useState(country?.dial_code || "");
  const [timezone, setTimezone] = useState(country?.timezone || "Asia/Riyadh");
  const [defaultCurrency, setDefaultCurrency] = useState<"YER" | "SAR" | "USD">(
    country?.default_currency || "SAR"
  );
  const [minLen, setMinLen] = useState(String(country?.phone_min_length ?? 9));
  const [maxLen, setMaxLen] = useState(String(country?.phone_max_length ?? 9));
  const [phonePattern, setPhonePattern] = useState(
    country?.phone_pattern || ""
  );
  const [phoneExample, setPhoneExample] = useState(
    country?.phone_example || ""
  );
  const [sortOrder, setSortOrder] = useState(String(country?.sort_order ?? 10));
  const [isActive, setIsActive] = useState(country?.is_active ?? true);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    const cleanCode = code.trim().toUpperCase();
    const cleanDial = dialCode.replace(/\D/g, "");
    const parsedMin = parseInt(minLen, 10);
    const parsedMax = parseInt(maxLen, 10);
    const parsedSort = parseInt(sortOrder, 10);

    if (!/^[A-Z]{2,3}$/.test(cleanCode)) {
      toast.warning("أدخل رمز دولة صحيحاً من حرفين إنجليزيين مثل YE أو SA.");
      return;
    }
    if (nameAr.trim().length < 2 || nameEn.trim().length < 2) {
      toast.warning("يرجى إدخال اسم الدولة بالعربية والإنجليزية.");
      return;
    }
    if (!cleanDial) {
      toast.warning("يرجى إدخال مفتاح الاتصال بالأرقام فقط (مثل 967).");
      return;
    }
    if (
      !Number.isFinite(parsedMin) ||
      !Number.isFinite(parsedMax) ||
      parsedMin < 5 ||
      parsedMax < parsedMin
    ) {
      toast.warning("تحقق من الحد الأدنى والأقصى لطول رقم الهاتف.");
      return;
    }

    if (phonePattern.trim()) {
      try {
        new RegExp(phonePattern.trim());
      } catch {
        toast.warning("صيغة التحقق (Regex) لرقم الهاتف غير صالحة.");
        return;
      }
    }

    setSaving(true);
    try {
      const db = createClient();
      const payload = {
        name_ar: nameAr.trim(),
        name_en: nameEn.trim(),
        dial_code: cleanDial,
        timezone: timezone.trim() || "Asia/Aden",
        default_currency: defaultCurrency,
        phone_min_length: parsedMin,
        phone_max_length: parsedMax,
        phone_pattern: phonePattern.trim() || null,
        phone_example: phoneExample.trim() || null,
        sort_order: Number.isFinite(parsedSort) ? parsedSort : 0,
        is_active: isActive,
      };

      if (isEdit && country) {
        const { error } = await db
          .from("countries")
          .update(payload)
          .eq("code", country.code);
        if (error) throw error;

        await db.rpc("log_admin_action", {
          p_action: "update_country",
          p_target_type: "country",
          p_target_id: null,
          p_details: { code: country.code, ...payload },
        });
        toast.success(`تم تحديث دولة "${nameAr.trim()}" بنجاح.`);
      } else {
        const { error } = await db.from("countries").insert({
          code: cleanCode,
          ...payload,
        });
        if (error) throw error;

        await db.rpc("log_admin_action", {
          p_action: "create_country",
          p_target_type: "country",
          p_target_id: null,
          p_details: { code: cleanCode, ...payload },
        });
        toast.success(`تمت إضافة دولة "${nameAr.trim()}" بنجاح.`);
      }

      await onSaved();
      onClose();
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, "تعذر حفظ بيانات الدولة."));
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
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <h2 className="text-lg font-black text-slate-900">
            {isEdit ? `تعديل دولة: ${country?.name_ar}` : "إضافة دولة جديدة"}
          </h2>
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
            <label className="block text-xs font-bold text-slate-700">
              رمز الدولة (ISO)
              <input
                type="text"
                required
                disabled={isEdit}
                maxLength={3}
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="YE"
                className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm uppercase outline-emerald-500 disabled:opacity-60"
                dir="ltr"
              />
            </label>

            <label className="block text-xs font-bold text-slate-700">
              مفتاح الاتصال (بدون +)
              <input
                type="text"
                required
                value={dialCode}
                onChange={(e) => setDialCode(e.target.value.replace(/\D/g, ""))}
                placeholder="967"
                className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-emerald-500 focus:bg-white"
                dir="ltr"
              />
            </label>

            <label className="block text-xs font-bold text-slate-700">
              الاسم بالعربية
              <input
                type="text"
                required
                value={nameAr}
                onChange={(e) => setNameAr(e.target.value)}
                placeholder="اليمن"
                className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-emerald-500 focus:bg-white"
              />
            </label>

            <label className="block text-xs font-bold text-slate-700">
              الاسم بالإنجليزية
              <input
                type="text"
                required
                value={nameEn}
                onChange={(e) => setNameEn(e.target.value)}
                placeholder="Yemen"
                className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-emerald-500 focus:bg-white"
                dir="ltr"
              />
            </label>

            <label className="block text-xs font-bold text-slate-700">
              المنطقة الزمنية
              <input
                type="text"
                required
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                placeholder="Asia/Aden"
                className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-emerald-500 focus:bg-white"
                dir="ltr"
              />
            </label>

            <label className="block text-xs font-bold text-slate-700">
              العملة الافتراضية
              <select
                value={defaultCurrency}
                onChange={(e) =>
                  setDefaultCurrency(e.target.value as "YER" | "SAR" | "USD")
                }
                className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-emerald-500"
              >
                <option value="YER">ريال يمني (YER)</option>
                <option value="SAR">ريال سعودي (SAR)</option>
                <option value="USD">دولار أمريكي (USD)</option>
              </select>
            </label>

            <label className="block text-xs font-bold text-slate-700">
              أقل طول لرقم الجوال
              <input
                type="number"
                min={5}
                max={15}
                required
                value={minLen}
                onChange={(e) => setMinLen(e.target.value)}
                className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-emerald-500 focus:bg-white"
                dir="ltr"
              />
            </label>

            <label className="block text-xs font-bold text-slate-700">
              أقصى طول لرقم الجوال
              <input
                type="number"
                min={5}
                max={15}
                required
                value={maxLen}
                onChange={(e) => setMaxLen(e.target.value)}
                className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-emerald-500 focus:bg-white"
                dir="ltr"
              />
            </label>

            <label className="block text-xs font-bold text-slate-700">
              مثال رقم الجوال
              <input
                type="text"
                value={phoneExample}
                onChange={(e) => setPhoneExample(e.target.value)}
                placeholder="777123456"
                className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-emerald-500 focus:bg-white"
                dir="ltr"
              />
            </label>

            <label className="block text-xs font-bold text-slate-700">
              الترتيب في القائمة
              <input
                type="number"
                value={sortOrder}
                onChange={(e) => setSortOrder(e.target.value)}
                className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-emerald-500 focus:bg-white"
                dir="ltr"
              />
            </label>

            <label className="block text-xs font-bold text-slate-700 sm:col-span-2">
              نمط التحقق لرقم الهاتف Regex (اختياري)
              <input
                type="text"
                value={phonePattern}
                onChange={(e) => setPhonePattern(e.target.value)}
                placeholder="^7[01378][0-9]{7}$"
                className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs outline-emerald-500 focus:bg-white"
                dir="ltr"
              />
            </label>
          </div>

          <label className="flex items-center justify-between rounded-2xl border border-slate-200 px-4 py-3 cursor-pointer">
            <span className="text-xs font-bold text-slate-700">
              تفعيل الدولة في قوائم أرقام الهواتف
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
              {saving ? "جارٍ الحفظ..." : isEdit ? "حفظ التغييرات" : "إضافة الدولة"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function AdminCountriesPage() {
  const toast = useToast();
  const [countries, setCountries] = useState<AdminCountryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<CountryFilter>("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [modalState, setModalState] = useState<{
    open: boolean;
    country: AdminCountryRow | null;
  }>({ open: false, country: null });
  const [togglingCode, setTogglingCode] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchAdminCountries()
      .then((list) => {
        if (active) setCountries(list);
      })
      .catch((err: unknown) => {
        if (active) toast.error(getErrorMessage(err, "تعذر تحميل الدول."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [toast]);

  async function reloadCountries() {
    setRefreshing(true);
    try {
      const list = await fetchAdminCountries();
      setCountries(list);
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, "تعذر تحديث قائمة الدول."));
    } finally {
      setRefreshing(false);
    }
  }

  async function handleToggleActive(row: AdminCountryRow) {
    setTogglingCode(row.code);
    try {
      const db = createClient();
      const nextVal = !row.is_active;
      const { error } = await db
        .from("countries")
        .update({ is_active: nextVal })
        .eq("code", row.code);
      if (error) throw error;

      setCountries((prev) =>
        prev.map((c) => (c.code === row.code ? { ...c, is_active: nextVal } : c))
      );
      await db.rpc("log_admin_action", {
        p_action: "toggle_country_active",
        p_target_type: "country",
        p_target_id: null,
        p_details: { code: row.code, name_ar: row.name_ar, is_active: nextVal },
      });
      toast.success(
        nextVal
          ? `تم تفعيل دولة "${row.name_ar}".`
          : `تم تعطيل دولة "${row.name_ar}".`
      );
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, "تعذر تغيير حالة الدولة."));
    } finally {
      setTogglingCode(null);
    }
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return countries.filter((c) => {
      if (filter === "active" && !c.is_active) return false;
      if (filter === "inactive" && c.is_active) return false;
      if (!q) return true;
      return (
        c.name_ar.toLowerCase().includes(q) ||
        c.name_en.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q) ||
        c.dial_code.includes(q)
      );
    });
  }, [countries, filter, search]);

  const { paginatedItems: paginatedCountries, safePage } = useMemo(
    () => paginateItems(filtered, page, pageSize),
    [filtered, page, pageSize]
  );

  return (
    <AdminShell active="/admin/countries">
      <div className="mx-auto max-w-7xl px-4 py-6 md:px-8 md:py-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-black text-slate-900">إدارة الدول</h1>
            <p className="mt-1 text-sm text-slate-500">
              إدارة الدول المدعومة، مفاتيح الاتصال الدولية، وقواعد التحقق من أرقام الهواتف.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={reloadCountries}
              disabled={refreshing}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 transition cursor-pointer disabled:opacity-60"
            >
              <RefreshCw
                size={15}
                className={refreshing ? "animate-spin" : ""}
              />
              تحديث
            </button>
            <Button
              size="sm"
              onClick={() => setModalState({ open: true, country: null })}
            >
              <Plus size={15} />
              إضافة دولة
            </Button>
          </div>
        </div>

        {/* البحث والفلاتر */}
        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-xs">
            <Search
              size={16}
              className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ابحث بالاسم، الكود، أو مفتاح الدولة..."
              className="h-10 w-full rounded-xl border border-slate-200 bg-white pr-10 pl-3 text-sm outline-emerald-500"
            />
          </div>

          <div className="flex gap-1.5">
            {(
              [
                ["all", `الكل (${countries.length})`],
                [
                  "active",
                  `مفعّلة (${countries.filter((c) => c.is_active).length})`,
                ],
                [
                  "inactive",
                  `معطّلة (${countries.filter((c) => !c.is_active).length})`,
                ],
              ] as Array<[CountryFilter, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                  filter === key
                    ? "bg-slate-900 text-white"
                    : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <Card className="mt-5 overflow-hidden">
          {loading ? (
            <div className="p-10 text-center text-sm font-bold text-slate-400">
              جارٍ تحميل قائمة الدول...
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-14 text-slate-400">
              <Globe size={36} className="text-slate-200" />
              <p className="text-sm font-bold">لا توجد دول مطابقة للبحث.</p>
            </div>
          ) : (
            <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-right text-sm">
                <thead className="border-b border-slate-100 bg-slate-50/80 text-xs font-bold text-slate-500">
                  <tr>
                    <th className="px-4 py-3">الدولة</th>
                    <th className="px-4 py-3">الكود والمفتاح</th>
                    <th className="px-4 py-3">قواعد رقم الهاتف</th>
                    <th className="px-4 py-3">العملة والمنطقة</th>
                    <th className="px-4 py-3">الحالة</th>
                    <th className="px-4 py-3 text-left">الإجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginatedCountries.map((c) => (
                    <tr
                      key={c.code}
                      className="hover:bg-slate-50/70 transition-colors"
                    >
                      <td className="px-4 py-3">
                        <p className="font-black text-slate-900">{c.name_ar}</p>
                        <p className="text-[11px] text-slate-400">{c.name_en}</p>
                      </td>
                      <td className="px-4 py-3 text-xs whitespace-nowrap">
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono font-black text-slate-700">
                          {c.code}
                        </span>
                        <span
                          className="mr-2 font-mono font-bold text-emerald-700"
                          dir="ltr"
                        >
                          +{c.dial_code}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        <p className="font-bold">
                          الطول: {c.phone_min_length}–{c.phone_max_length} أرقام
                        </p>
                        {c.phone_example && (
                          <p className="text-[11px] text-slate-400" dir="ltr">
                            مثال: {c.phone_example}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                        <span className="font-bold text-slate-800">
                          {c.default_currency}
                        </span>
                        <span className="block text-[11px] text-slate-400">
                          {c.timezone}
                        </span>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-1 text-xs font-black ${
                            c.is_active
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-slate-100 text-slate-500"
                          }`}
                        >
                          {c.is_active ? "مفعّلة" : "معطّلة"}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-left whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            disabled={togglingCode === c.code}
                            onClick={() => handleToggleActive(c)}
                            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100 transition cursor-pointer disabled:opacity-50"
                            title={c.is_active ? "تعطيل" : "تفعيل"}
                          >
                            {c.is_active ? (
                              <ToggleRight
                                size={16}
                                className="text-emerald-600"
                              />
                            ) : (
                              <ToggleLeft size={16} className="text-slate-400" />
                            )}
                            {c.is_active ? "تعطيل" : "تفعيل"}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setModalState({ open: true, country: c })
                            }
                            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-900 hover:text-white hover:border-slate-900 transition cursor-pointer"
                          >
                            <Edit3 size={13} />
                            تعديل
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <TablePagination
              totalItems={filtered.length}
              page={safePage}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
            />
            </>
          )}
        </Card>
      </div>

      {modalState.open && (
        <CountryFormModalBody
          key={modalState.country?.code || "new"}
          country={modalState.country}
          onClose={() => setModalState({ open: false, country: null })}
          onSaved={reloadCountries}
        />
      )}
    </AdminShell>
  );
}
