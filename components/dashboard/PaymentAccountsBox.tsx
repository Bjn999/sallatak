"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Landmark, Wallet } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useToast } from "@/components/ui/toast";

export type ActivePaymentAccount = {
  id: string;
  bank_name: string;
  account_type: "bank" | "wallet";
  account_holder: string;
  account_number: string;
  currency: string;
  notes: string | null;
};

const FALLBACK_ACCOUNTS: ActivePaymentAccount[] = [
  {
    id: "fallback-default",
    bank_name: "بنك اليمن الدولي",
    account_type: "bank",
    account_holder: "منصة سلتك",
    account_number: "123456789",
    currency: "SAR",
    notes: "الإيداع والتحويل بالريال السعودي فقط",
  },
];

async function loadActivePaymentAccounts(): Promise<ActivePaymentAccount[]> {
  const db = createClient();
  const { data, error } = await db
    .from("payment_accounts")
    .select(
      "id, bank_name, account_type, account_holder, account_number, currency, notes"
    )
    .eq("is_active", true)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true });

  if (error || !data || data.length === 0) {
    return FALLBACK_ACCOUNTS;
  }

  return data as ActivePaymentAccount[];
}

function formatPaymentCurrencyBadge(currency: string): string {
  switch (currency) {
    case "ANY":
      return "أي عملة";
    case "SAR":
      return "ر.س";
    case "YER":
      return "ر.ي";
    case "USD":
      return "دولار";
    default:
      return currency;
  }
}

export function PaymentAccountsBox({
  amountSar,
  className = "",
}: {
  amountSar?: number;
  className?: string;
}) {
  const toast = useToast();
  const [accounts, setAccounts] = useState<ActivePaymentAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    loadActivePaymentAccounts()
      .then((list) => {
        if (active) setAccounts(list);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  async function copyAccount(acc: ActivePaymentAccount) {
    try {
      await navigator.clipboard.writeText(acc.account_number);
      setCopiedId(acc.id);
      toast.success(`تم نسخ رقم حساب ${acc.bank_name}.`);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // تجاهل
    }
  }

  return (
    <div
      className={`rounded-2xl border border-slate-200/80 bg-slate-50 p-3.5 text-xs ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 font-black text-slate-800">
          <Landmark size={15} className="text-emerald-600" />
          حسابات الإيداع والتحويل المعتمدة
        </p>
        {typeof amountSar === "number" && (
          <span className="rounded-lg bg-emerald-50 px-2 py-0.5 font-black text-emerald-700">
            المبلغ المطلوب: {amountSar} ر.س (بالريال السعودي فقط)
          </span>
        )}
      </div>

      {loading ? (
        <div className="mt-3 space-y-2">
          <div className="h-12 animate-pulse rounded-xl bg-white" />
        </div>
      ) : (
        <div className="mt-3 space-y-2">
          {accounts.map((acc) => {
            const Icon = acc.account_type === "wallet" ? Wallet : Landmark;
            const isCopied = copiedId === acc.id;

            return (
              <div
                key={acc.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-white px-3 py-2.5"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-emerald-50 text-emerald-600">
                    <Icon size={14} />
                  </span>
                  <div className="min-w-0">
                    <p className="font-black text-slate-900">
                      {acc.bank_name}
                      <span className="mr-1.5 font-bold text-slate-400">
                        ({acc.account_type === "wallet" ? "محفظة إلكترونية" : "حساب بنكي"})
                      </span>
                      <span
                        className={`mr-1.5 inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          acc.currency === "ANY"
                            ? "bg-sky-50 text-sky-700"
                            : "bg-slate-100 text-slate-500"
                        }`}
                      >
                        {formatPaymentCurrencyBadge(acc.currency)}
                      </span>
                    </p>
                    <p className="mt-0.5 text-slate-600">
                      الاسم: <b>{acc.account_holder}</b> · الرقم:{" "}
                      <b dir="ltr" className="font-mono text-slate-900">
                        {acc.account_number}
                      </b>
                    </p>
                    {acc.notes && (
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        {acc.notes}
                      </p>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => copyAccount(acc)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-emerald-50 hover:border-emerald-200 hover:text-emerald-700 transition cursor-pointer"
                >
                  {isCopied ? (
                    <>
                      <Check size={12} className="text-emerald-600" />
                      تم النسخ
                    </>
                  ) : (
                    <>
                      <Copy size={12} />
                      نسخ الرقم
                    </>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
