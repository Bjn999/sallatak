"use client";

import { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/app-shell";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import CustomerFormModal, {
  type CustomerFormData,
} from "@/components/customers/CustomerModal";
import { Edit3, MapPin, MessageCircle, Plus, Search, Users } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useMerchantStore } from "@/components/dashboard/store-context";
import { formatPrice } from "@/lib/currency";
import { getErrorMessage } from "@/lib/utils";

type RawCustomerRow = {
  id: string;
  name: string;
  phone: string;
  address: string | null;
  orders?: Array<{ id: string; total?: number | string | null; status?: string | null }> | null;
};

async function queryStoreCustomers(storeId: string): Promise<CustomerRow[]> {
  const db = createClient();
  const { data } = await db
    .from("customers")
    .select("id, name, phone, address, orders(id, total, status)")
    .eq("store_id", storeId)
    .order("created_at", { ascending: false });

  return ((data || []) as RawCustomerRow[]).map((c) => {
    const validOrders = (c.orders || []).filter((o) => o.status !== "cancelled");
    return {
      id: c.id,
      name: c.name,
      phone: c.phone,
      address: c.address || "",
      ordersCount: validOrders.length,
      totalSpent: validOrders.reduce(
        (sum, o) => sum + Number(o.total || 0),
        0
      ),
    };
  });
}

type CustomerRow = {
  id: string;
  name: string;
  phone: string;
  address: string;
  ordersCount: number;
  totalSpent: number;
};

export default function CustomersPage() {
  const { store } = useMerchantStore();
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");

  const [modalOpen, setModalOpen] = useState(false);
  const [selectedCustomer, setSelectedCustomer] =
    useState<CustomerFormData | null>(null);
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState("");

  const reloadCustomers = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await queryStoreCustomers(store.id);
      setCustomers(rows);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [store.id]);

  useEffect(() => {
    let active = true;
    queryStoreCustomers(store.id)
      .then((rows) => {
        if (active) setCustomers(rows);
      })
      .catch((err) => console.error(err))
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [store.id]);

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

  const filtered = customers.filter(
    (c) =>
      c.name.toLowerCase().includes(search.trim().toLowerCase()) ||
      c.phone.includes(search.trim())
  );

  return (
    <AppShell active="/dashboard/customers">
      <div className="p-5 pb-24 md:p-9">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-3xl font-black">العملاء</h1>
            <p className="mt-2 text-sm text-slate-500">
              سجل عملائك وطلباتهم السابقة مع إمكانية الإضافة والتعديل.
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
                    <div className="flex items-center gap-2">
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
                        <Edit3 size={16} />
                      </button>
                      {cleanPhone && (
                        <a
                          href={`https://wa.me/${cleanPhone}`}
                          target="_blank"
                          rel="noreferrer"
                          className="rounded-lg bg-emerald-50 p-2 text-emerald-600 hover:bg-emerald-100"
                          title="مراسلة عبر واتساب"
                        >
                          <MessageCircle size={16} />
                        </a>
                      )}
                    </div>
                  </div>

                  <h2 className="mt-4 font-black text-slate-900">{c.name}</h2>
                  <p dir="ltr" className="mt-1 text-right text-sm text-slate-400">
                    {c.phone}
                  </p>
                  {c.address && (
                    <p className="mt-2 flex items-start gap-1 text-xs text-slate-500">
                      <MapPin size={13} className="mt-0.5 shrink-0 text-slate-400" />
                      <span>{c.address}</span>
                    </p>
                  )}

                  <div className="mt-5 flex justify-between border-t border-slate-100 pt-4 text-xs">
                    <span className="text-slate-500">{c.ordersCount} طلبات</span>
                    <b className="text-emerald-600">
                      {formatPrice(c.totalSpent, store.currency)}
                    </b>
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
          error={modalError}
        />
      </div>
    </AppShell>
  );
}
