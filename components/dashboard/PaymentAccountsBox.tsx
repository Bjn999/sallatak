"use client";

import { useEffect, useState } from "react";
import {
  Check,
  ChevronDown,
  Copy,
  Landmark,
  MapPin,
  Phone,
  Send,
  User,
  Wallet,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useToast } from "@/components/ui/toast";
import {
  DEFAULT_UNIFIED_TRANSFER,
  parseUnifiedTransferConfig,
  type UnifiedTransferConfig,
} from "@/lib/store-utils";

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

async function loadPaymentOptions(): Promise<{
  accounts: ActivePaymentAccount[];
  unifiedTransfer: UnifiedTransferConfig;
}> {
  const db = createClient();
  const [{ data: accData, error: accErr }, { data: transferData }] =
    await Promise.all([
      db
        .from("payment_accounts")
        .select(
          "id, bank_name, account_type, account_holder, account_number, currency, notes"
        )
        .eq("is_active", true)
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true }),
      db
        .from("platform_settings")
        .select("value")
        .eq("key", "unified_transfer")
        .maybeSingle(),
    ]);

  const accounts =
    accErr || !accData || accData.length === 0
      ? FALLBACK_ACCOUNTS
      : (accData as ActivePaymentAccount[]);

  return {
    accounts,
    unifiedTransfer: parseUnifiedTransferConfig(transferData?.value),
  };
}

function formatPaymentCurrencyBadge(currency: string): string {
  switch (currency) {
    case "ANY":
      return "متعدد";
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
  const [unifiedTransfer, setUnifiedTransfer] = useState<UnifiedTransferConfig>(
    DEFAULT_UNIFIED_TRANSFER
  );
  const [loading, setLoading] = useState(true);
  const [accountsOpen, setAccountsOpen] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    loadPaymentOptions()
      .then((res) => {
        if (!active) return;
        setAccounts(res.accounts);
        setUnifiedTransfer(res.unifiedTransfer);
        // في حال عطّلت الإدارة خيار الحوالة الموحدة، نفتح قائمة الحسابات تلقائياً
        if (!res.unifiedTransfer.enabled) {
          setAccountsOpen(true);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  async function copyText(key: string, value: string, successLabel: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      toast.success(successLabel);
      setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1800);
    } catch {
      // تجاهل
    }
  }

  const fullRecipientLine = unifiedTransfer.city
    ? `${unifiedTransfer.recipient_name} — ${unifiedTransfer.city}`
    : unifiedTransfer.recipient_name;

  const fullTransferBlock = [
    unifiedTransfer.title,
    `الاسم: ${fullRecipientLine}`,
    `رقم الهاتف: ${unifiedTransfer.phone}`,
    typeof amountSar === "number"
      ? `المبلغ: ${amountSar} ريال سعودي`
      : "",
  ]
    .filter(Boolean)
    .join("\n");

  return (
    <div className={`space-y-2.5 text-xs ${className}`}>
      {/* شريط المبلغ المطلوب بالريال السعودي */}
      {typeof amountSar === "number" && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2 font-bold text-emerald-900">
          <span>المبلغ المطلوب تحويله</span>
          <span className="font-black text-emerald-700">
            {amountSar} ر.س (سعودي فقط)
          </span>
        </div>
      )}

      {/* 1. بيانات الحوالة عبر الشبكة الموحدة (ثابتة وواضحة أعلى القائمة المنسدلة) */}
      {unifiedTransfer.enabled && (
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-emerald-50 text-emerald-600">
                <Send size={14} />
              </span>
              <p className="font-black text-slate-900 leading-5">
                {unifiedTransfer.title}
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                void copyText(
                  "transfer-all",
                  fullTransferBlock,
                  "تم نسخ بيانات الحوالة بالكامل."
                )
              }
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-bold text-slate-700 hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-700 transition cursor-pointer"
            >
              {copiedKey === "transfer-all" ? (
                <>
                  <Check size={12} className="text-emerald-600" />
                  تم النسخ
                </>
              ) : (
                <>
                  <Copy size={12} />
                  نسخ
                </>
              )}
            </button>
          </div>

          <div className="mt-2.5 space-y-1.5 rounded-xl bg-slate-50/90 p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-slate-500">
                <User size={13} className="shrink-0 text-slate-400" />
                <span>الاسم:</span>
                <b className="text-slate-900">
                  {unifiedTransfer.recipient_name}
                </b>
                {unifiedTransfer.city && (
                  <span className="inline-flex items-center gap-0.5 rounded-md bg-white px-1.5 py-0.5 text-[10px] font-bold text-slate-600 ring-1 ring-slate-200/80">
                    <MapPin size={10} className="text-emerald-600" />
                    {unifiedTransfer.city}
                  </span>
                )}
              </span>
              <button
                type="button"
                onClick={() =>
                  void copyText(
                    "transfer-name",
                    fullRecipientLine,
                    "تم نسخ اسم المستلم."
                  )
                }
                className="shrink-0 rounded-md p-1 text-slate-400 hover:bg-white hover:text-emerald-700 cursor-pointer"
                title="نسخ الاسم"
              >
                {copiedKey === "transfer-name" ? (
                  <Check size={13} className="text-emerald-600" />
                ) : (
                  <Copy size={13} />
                )}
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-slate-200/60 pt-1.5">
              <span className="flex items-center gap-1.5 text-slate-500">
                <Phone size={13} className="shrink-0 text-slate-400" />
                <span>رقم الهاتف:</span>
                <b
                  dir="ltr"
                  className="font-mono text-[13px] font-black tracking-wide text-slate-900"
                >
                  {unifiedTransfer.phone}
                </b>
              </span>
              <button
                type="button"
                onClick={() =>
                  void copyText(
                    "transfer-phone",
                    unifiedTransfer.phone,
                    "تم نسخ رقم الهاتف."
                  )
                }
                className="shrink-0 rounded-md p-1 text-slate-400 hover:bg-white hover:text-emerald-700 cursor-pointer"
                title="نسخ رقم الهاتف"
              >
                {copiedKey === "transfer-phone" ? (
                  <Check size={13} className="text-emerald-600" />
                ) : (
                  <Copy size={13} />
                )}
              </button>
            </div>
          </div>

          {unifiedTransfer.note && (
            <p className="mt-2 text-[11px] font-bold text-slate-500">
              {unifiedTransfer.note}
            </p>
          )}
        </div>
      )}

      {/* 2. حسابات الإيداع البنكية والمحافظ (مطوية افتراضياً في قائمة منسدلة أنيقة وبسيطة) */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-slate-50/70">
        <button
          type="button"
          onClick={() => setAccountsOpen((prev) => !prev)}
          aria-expanded={accountsOpen}
          className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-right font-black text-slate-800 hover:bg-slate-100/70 transition cursor-pointer"
        >
          <span className="flex items-center gap-2 min-w-0">
            <Landmark size={15} className="shrink-0 text-emerald-600" />
            <span className="truncate">
              {unifiedTransfer.enabled
                ? "أو الإيداع في الحسابات البنكية والمحافظ"
                : "حسابات الإيداع البنكية والمحافظ"}
            </span>
            {!loading && accounts.length > 0 && (
              <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-black text-slate-600 ring-1 ring-slate-200">
                {accounts.length}
              </span>
            )}
          </span>
          <ChevronDown
            size={16}
            className={`shrink-0 text-slate-400 transition-transform duration-200 ${
              accountsOpen ? "rotate-180 text-emerald-600" : ""
            }`}
          />
        </button>

        {accountsOpen && (
          <div className="border-t border-slate-200/80 bg-white/60 p-2.5">
            {loading ? (
              <div className="h-12 animate-pulse rounded-xl bg-white" />
            ) : (
              <div className="space-y-1.5">
                {accounts.map((acc) => {
                  const Icon = acc.account_type === "wallet" ? Wallet : Landmark;
                  const isCopied = copiedKey === acc.id;

                  return (
                    <div
                      key={acc.id}
                      className="flex items-center justify-between gap-2.5 rounded-xl border border-slate-200/70 bg-white px-3 py-2"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-slate-100 text-emerald-700">
                          <Icon size={14} />
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate font-black text-slate-900">
                              {acc.bank_name}
                            </span>
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                              {formatPaymentCurrencyBadge(acc.currency)}
                            </span>
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                            <span
                              dir="ltr"
                              className="font-mono font-black text-slate-900"
                            >
                              {acc.account_number}
                            </span>
                            <span className="text-slate-300">·</span>
                            <span className="truncate font-bold text-slate-600">
                              {acc.account_holder}
                            </span>
                          </div>
                          {acc.notes && (
                            <p className="mt-0.5 text-[10px] text-slate-400">
                              {acc.notes}
                            </p>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          void copyText(
                            acc.id,
                            acc.account_number,
                            `تم نسخ رقم حساب ${acc.bank_name}.`
                          )
                        }
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-700 transition cursor-pointer"
                      >
                        {isCopied ? (
                          <>
                            <Check size={12} className="text-emerald-600" />
                            نُسخ
                          </>
                        ) : (
                          <>
                            <Copy size={12} />
                            نسخ
                          </>
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
