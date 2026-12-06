"use client";

import { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/app-shell";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import ConfirmationModal from "@/components/ui/confirmation";
import { Toast, type ToastMessage } from "@/components/ui/toast";
import CustomerFormModal, {
  type CustomerFormData,
} from "@/components/customers/CustomerModal";
import {
  Edit3,
  MapPin,
  MessageCircle,
  Plus,
  Search,
  Trash2,
  Users,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useMerchantStore } from "@/components/dashboard/store-context";
import {
  formatCurrencyTotals,
  formatPrice,
  isUnspecifiedCurrency,
  resolveProductCurrency,
  type PricedLineItem,
  type ProductCurrencyCode,
} from "@/lib/currency";
import {
  COUNTRIES_SELECT_FIELDS,
  FALLBACK_COUNTRIES,
  formatDisplayPhone,
  type CountryPhoneOption,
} from "@/lib/phone";
import { getErrorMessage } from "@/lib/utils";

type RawCustomerRow = {
  id: string;
  name: string;
  phone: string;
  address: string | null;
  orders?: Array<{
    id: string;
    total?: number | string | null;
    items?: unknown;
    status?: string | null;
    order_returns?: Array<{ total?: number | string | null; items?: unknown }> | null;
  }> | null;
};

type CustomerRow = {
  id: string;
  name: string;
  phone: string;
  address: string;
  ordersCount: number;
  totalSpentDisplay: string;
};

async function queryStoreCustomers(
  storeId: string,
  storeCurrency: string
): Promise<CustomerRow[]> {
  const db = createClient();
  const { data } = await db
    .from("customers")
    .select(
      "id, name, phone, address, orders(id, total, items, status, order_returns(total, items))"
    )
    .eq("store_id", storeId)
    .order("created_at", { ascending: false });

  return ((data || []) as RawCustomerRow[]).map((c) => {
    const validOrders = (c.orders || []).filter(
      (o) => o.status !== "cancelled"
    );

    let totalSpentDisplay: string;
    if (isUnspecifiedCurrency(storeCurrency)) {
      const netMap: Partial<Record<ProductCurrencyCode, number>> = {};
      for (const ord of validOrders) {
        if (Array.isArray(ord.items)) {
          for (const item of ord.items as PricedLineItem[]) {
            const curr = resolveProductCurrency("UNSPECIFIED", item.currency);
            const line =
              item.line_total !== undefined && item.line_total !== null
                ? Number(item.line_total)
                : Number(item.price ?? 0) * Number(item.quantity ?? 0);
            netMap[curr] = (netMap[curr] || 0) + line;
          }
        }
        for (const ret of ord.order_returns || []) {
          if (Array.isArray(ret.items)) {
            for (const item of ret.items as PricedLineItem[]) {
              const curr = resolveProductCurrency("UNSPECIFIED", item.currency);
              const line =
                item.line_total !== undefined && item.line_total !== null
                  ? Number(item.line_total)
                  : Number(item.price ?? 0) * Number(item.quantity ?? 0);
              netMap[curr] = Math.max(0, (netMap[curr] || 0) - line);
            }
          }
        }
      }
      const totals = (["YER", "SAR", "USD"] as ProductCurrencyCode[])
        .filter((curr) => (netMap[curr] || 0) > 0)
        .map((curr) => ({ currency: curr, amount: netMap[curr] || 0 }));
      totalSpentDisplay = formatCurrencyTotals(totals, "YER");
    } else {
      const spent = validOrders.reduce((sum, o) => {
        const retSum = (o.order_returns || []).reduce(
          (rAcc, r) => rAcc + Number(r.total || 0),
          0
        );
        return sum + Math.max(0, Number(o.total || 0) - retSum);
      }, 0);
      totalSpentDisplay = formatPrice(spent, storeCurrency);
    }

    return {
      id: c.id,
      name: c.name,
      phone: c.phone,
      address: c.address || "",
      ordersCount: validOrders.length,
      totalSpentDisplay,
    };
  });
}

async function queryActiveCountries(): Promise<CountryPhoneOption[]> {
  const db = createClient();
  const { data } = await db
    .from("countries")
    .select(COUNTRIES_SELECT_FIELDS)
    .eq("is_active", true)
    .order("sort_order", { ascending: true });

  return data && data.length > 0
    ? (data as CountryPhoneOption[])
    : FALLBACK_COUNTRIES;
}

export default function CustomersPage() {
  const { store } = useMerchantStore();
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [countries, setCountries] =
    useState<CountryPhoneOption[]>(FALLBACK_COUNTRIES);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [selectedCustomer, setSelectedCustomer] =
    useState<CustomerFormData | null>(null);
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState("");

  const [deleteTarget, setDeleteTarget] = useState<CustomerRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  const reloadCustomers = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await queryStoreCustomers(store.id, store.currency);
      setCustomers(rows);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [store.id, store.currency]);

  useEffect(() => {
    let active = true;
    Promise.all([
      queryStoreCustomers(store.id, store.currency),
      queryActiveCountries(),
    ])
      .then(([rows, countryList]) => {
        if (!active) return;
        setCustomers(rows);
        setCountries(countryList);
      })
      .catch((err) => console.error(err))
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [store.id, store.currency]);

  const handleSaveCustomer = async (form: CustomerFormData) => {
    setSaving(true);
    setModalError("");
    const db = createClient();

    try {
      if (form.id) {
        const { error } = await db
          .from("customers")
          .update({
            name: form.name,
            phone: form.phone,
            address: form.address || null,
          })
          .eq("id", form.id)
          .eq("store_id", store.id);
        if (error) throw error;
      } else {
        const { error } = await db.from("customers").insert({
          store_id: store.id,
          name: form.name,
          phone: form.phone,
          address: form.address || null,
        });
        if (error) throw error;
      }

      setModalOpen(false);
      await reloadCustomers();
      setToast({
        id: Date.now(),
        text: form.id
          ? "تم تحديث بيانات العميل بنجاح."
          : "تمت إضافة العميل بنجاح.",
        variant: "success",
      });
    } catch (err: unknown) {
      const pgCode =
        typeof err === "object" && err !== null && "code" in err
          ? (err as { code?: string }).code
          : undefined;
      setModalError(
        pgCode === "23505"
          ? "رقم الهاتف مسجل مسبقاً لدى عميل آخر في متجرك."
          : getErrorMessage(err, "تعذر حفظ بيانات العميل.")
      );
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const db = createClient();
      const { error } = await db
        .from("customers")
        .delete()
        .eq("id", deleteTarget.id)
        .eq("store_id", store.id);
      if (error) throw error;

      setDeleteTarget(null);
      await reloadCustomers();
      setToast({
        id: Date.now(),
        text: "تم حذف العميل من السجل بنجاح.",
        variant: "success",
      });
    } catch (err: unknown) {
      setToast({
        id: Date.now(),
        text: getErrorMessage(err, "تعذر حذف العميل."),
        variant: "error",
      });
    } finally {
      setDeleting(false);
    }
  };

  const filtered = customers.filter(
    (c) =>
      c.name.toLowerCase().includes(search.trim().toLowerCase()) ||
      c.phone.includes(search.trim())
  );

  return (
    <AppShell active="/dashboard/customers">
      <Toast toast={toast} onClose={() => setToast(null)} />

      <div className="p-5 pb-24 md:p-9">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-3xl font-black">العملاء</h1>
            <p className="mt-2 text-sm text-slate-500">
              سجل عملائك وطلباتهم السابقة مع إمكانية الإضافة والتعديل والحذف.
            </p>
          </div>
          <Button
            onClick={() => {
              setSelectedCustomer(null);
              setModalError("");
              setModalOpen(true);
            }}
          >
            <Plus size={18} /> إضافة عميل
          </Button>
        </div>

        <div className="mt-6 flex max-w-md items-center gap-2 rounded-xl border border-slate-200 bg-white px-3">
          <Search size={18} className="text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ابحث بالاسم أو رقم الهاتف..."
            className="h-11 w-full text-sm outline-none"
          />
        </div>

        {loading ? (
          <div className="mt-7 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-44 animate-pulse rounded-2xl bg-white" />
            ))}
          </div>
        ) : filtered.length > 0 ? (
          <div className="mt-7 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {filtered.map((c) => {
              const cleanPhone = c.phone.replace(/\D/g, "");
              return (
                <Card key={c.id} className="p-5">
                  <div className="flex items-start justify-between">
                    <span className="grid h-12 w-12 place-items-center rounded-full bg-emerald-100 font-black text-emerald-700">
                      {c.name.charAt(0)}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCustomer({
                            id: c.id,
                            name: c.name,
                            phone: c.phone,
                            address: c.address,
                          });
                          setModalError("");
                          setModalOpen(true);
                        }}
                        className="rounded-lg bg-slate-100 p-2 text-slate-600 hover:bg-slate-200 cursor-pointer"
                        title="تعديل بيانات العميل"
                      >
                        <Edit3 size={15} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(c)}
                        className="rounded-lg bg-rose-50 p-2 text-rose-600 hover:bg-rose-100 cursor-pointer"
                        title="حذف العميل"
                      >
                        <Trash2 size={15} />
                      </button>
                      {cleanPhone && (
                        <a
                          href={`https://wa.me/${cleanPhone}`}
                          target="_blank"
                          rel="noreferrer"
                          className="rounded-lg bg-emerald-50 p-2 text-emerald-600 hover:bg-emerald-100"
                          title="مراسلة عبر واتساب"
                        >
                          <MessageCircle size={15} />
                        </a>
                      )}
                    </div>
                  </div>

                  <h2 className="mt-4 font-black text-slate-900">{c.name}</h2>
                  <p dir="ltr" className="mt-1 text-right text-sm text-slate-400">
                    {formatDisplayPhone(c.phone)}
                  </p>
                  {c.address && (
                    <p className="mt-2 flex items-start gap-1 text-xs text-slate-500">
                      <MapPin
                        size={13}
                        className="mt-0.5 shrink-0 text-slate-400"
                      />
                      <span>{c.address}</span>
                    </p>
                  )}

                  <div className="mt-5 flex justify-between border-t border-slate-100 pt-4 text-xs">
                    <span className="text-slate-500">{c.ordersCount} طلبات</span>
                    <b className="text-emerald-600">{c.totalSpentDisplay}</b>
                  </div>
                </Card>
              );
            })}
          </div>
        ) : (
          <Card className="mt-7 p-12 text-center text-slate-400">
            <Users size={40} className="mx-auto text-slate-200" />
            <p className="mt-3 text-sm font-bold">لا يوجد عملاء حتى الآن.</p>
          </Card>
        )}

        <CustomerFormModal
          isOpen={modalOpen}
          onClose={() => setModalOpen(false)}
          onSubmit={handleSaveCustomer}
          initialData={selectedCustomer}
          isLoading={saving}
          dialCode={store.dialCode}
          countries={countries}
          error={modalError}
        />

        <ConfirmationModal
          isOpen={!!deleteTarget}
          onClose={() => setDeleteTarget(null)}
          onConfirm={handleConfirmDelete}
          isLoading={deleting}
          title="تأكيد حذف العميل"
          description={`هل أنت متأكد من حذف العميل "${deleteTarget?.name || ""}" من قائمة العملاء؟ ستبقى الطلبات السابقة محفوظة في سجل الطلبات.`}
          confirmText="نعم، احذف"
          variant="danger"
        />
      </div>
    </AppShell>
  );
}
