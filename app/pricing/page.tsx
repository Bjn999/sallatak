"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, Landmark, Sparkles, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";
import { getErrorMessage } from "@/lib/utils";

type PlanItem = {
  id: string;
  code: string;
  name: string;
  price_sar: number;
  max_products: number;
  allows_extra_slots: boolean;
  extra_slot_size: number;
  extra_slot_price_sar: number;
  features: string[];
};

const FALLBACK_PLANS: PlanItem[] = [
  {
    id: "",
    code: "free",
    name: "الباقة المجانية",
    price_sar: 0,
    max_products: 10,
    allows_extra_slots: false,
    extra_slot_size: 10,
    extra_slot_price_sar: 5,
    features: [
      "حتى 10 منتجات فقط",
      "رابط متجر مباشر (/store)",
      "استقبال الطلبات عبر واتساب",
      "إدارة الطلبات والعملاء",
    ],
  },
  {
    id: "",
    code: "pro_annual",
    name: "الباقة المدفوعة (سنوية)",
    price_sar: 30,
    max_products: 50,
    allows_extra_slots: true,
    extra_slot_size: 10,
    extra_slot_price_sar: 5,
    features: [
      "حتى 50 منتجاً أساسياً",
      "إمكانية زيادة 10 منتجات إضافية بـ 5 ر.س (أو ما يعادله بالعملة المحلية)",
      "رابط متجر مباشر (/store)",
      "إدارة كاملة للمخزون والطلبات والعملاء",
    ],
  },
];

export default function Pricing() {
  const [plans, setPlans] = useState<PlanItem[]>(FALLBACK_PLANS);
  const [file, setFile] = useState<File | null>(null);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    async function loadPlans() {
      const db = createClient();
      const { data } = await db
        .from("plans")
        .select(
          "id, code, name, price_sar, max_products, allows_extra_slots, extra_slot_size, extra_slot_price_sar, features"
        )
        .eq("is_active", true)
        .order("sort_order", { ascending: true });

      if (data && data.length > 0) {
        type RawPlan = {
          id: string;
          code: string;
          name: string;
          price_sar: number | string | null;
          max_products: number;
          allows_extra_slots: boolean;
          extra_slot_size: number;
          extra_slot_price_sar: number;
          features: unknown;
        };
        setPlans(
          (data as RawPlan[]).map((p) => ({
            ...p,
            price_sar: Number(p.price_sar ?? 0),
            features: Array.isArray(p.features)
              ? p.features.map((f) => String(f))
              : [],
          }))
        );
      }
    }
    loadPlans();
  }, []);

  const paidPlan = plans.find((p) => p.code === "pro_annual") || plans[1];

  async function submitDeposit() {
    setMsg("");
    setError("");

    if (!file) {
      setError("يرجى اختيار صورة أو ملف PDF لسند الإيداع أولاً.");
      return;
    }

    setSubmitting(true);
    let uploadedPath: string | null = null;
    const supabase = createClient();

    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("سجّل الدخول أولاً لإرسال سند الاشتراك.");

      const { data: store } = await supabase
        .from("stores")
        .select("id")
        .eq("owner_id", user.id)
        .single();
      if (!store) throw new Error("أنشئ متجرك أولاً قبل الترقية.");

      const { data: dbPaidPlan, error: planErr } = await supabase
        .from("plans")
        .select("id, price_sar")
        .eq("code", "pro_annual")
        .single();
      if (planErr || !dbPaidPlan) {
        throw new Error("تعذر العثور على الباقة المدفوعة. يرجى المحاولة لاحقاً.");
      }

      const rawExt = file.name.split(".").pop()?.toLowerCase() || "jpg";
      const safeExt = /^[a-z0-9]{2,5}$/.test(rawExt) ? rawExt : "jpg";
      uploadedPath = `${user.id}/${Date.now()}-upgrade.${safeExt}`;

      const { error: uploadError } = await supabase.storage
        .from("bank-receipts")
        .upload(uploadedPath, file);
      if (uploadError) throw uploadError;

      const { error: insertError } = await supabase
        .from("deposit_requests")
        .insert({
          store_id: store.id,
          plan_id: dbPaidPlan.id,
          request_type: "plan_upgrade",
          requested_extra_slots: 0,
          amount: Number(dbPaidPlan.price_sar || 30),
          currency: "SAR",
          receipt_path: uploadedPath,
        });

      if (insertError) {
        // حذف الملف المرفوع في حال فشل حفظ الطلب
        await supabase.storage.from("bank-receipts").remove([uploadedPath]);
        throw insertError;
      }

      setFile(null);
      setMsg(
        "تم إرسال سند الإيداع بنجاح للمراجعة. سيتم تفعيل الباقة المدفوعة (لمدة سنة) فور اعتماده من الإدارة."
      );
    } catch (e: unknown) {
      setError(getErrorMessage(e, "حدث خطأ أثناء إرسال السند."));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="min-h-screen bg-slate-50 p-5" dir="rtl">
      <header className="mx-auto flex max-w-5xl items-center justify-between py-4">
        <Link href="/" className="text-xl font-black text-emerald-600">
          دكاني
        </Link>
        <Link href="/dashboard" className="text-sm font-bold text-slate-600 hover:text-emerald-600">
          لوحة التحكم
        </Link>
      </header>

      <section className="mx-auto max-w-5xl py-10 text-center">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">
          <Sparkles size={14} /> باقات واضحة وبسيطة
        </span>
        <h1 className="mt-4 text-3xl font-black md:text-4xl">
          ابدأ مجاناً، واشترك سنوياً بسعر رمزي
        </h1>
        <p className="mt-3 text-sm text-slate-500 md:text-base">
          الدفع عبر الإيداع البنكي، ثم مراجعة السند وتفعيل الباقة من الإدارة.
        </p>

        <div className="mx-auto mt-10 grid max-w-3xl gap-6 md:grid-cols-2">
          {plans.map((p) => {
            const isPaid = p.code === "pro_annual" || p.price_sar > 0;
            return (
              <div
                key={p.code || p.name}
                className={`rounded-3xl border bg-white p-7 text-right shadow-xs ${
                  isPaid
                    ? "border-emerald-500 ring-2 ring-emerald-500/20"
                    : "border-slate-200"
                }`}
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-xl font-black text-slate-900">{p.name}</h2>
                  {isPaid && (
                    <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">
                      الأكثر مرونة
                    </span>
                  )}
                </div>

                <div className="mt-5">
                  <p className="text-3xl font-black text-emerald-600">
                    {p.price_sar === 0 ? "مجاناً" : `${p.price_sar} ر.س`}
                    {isPaid && (
                      <span className="mr-1 text-sm font-bold text-slate-400">
                        / سنوياً
                      </span>
                    )}
                  </p>
                  {isPaid && (
                    <p className="mt-1 text-xs font-bold text-slate-500">
                      أو ما يعادله بالعملة المحلية
                    </p>
                  )}
                </div>

                <div className="mt-6 space-y-3 border-t border-slate-100 pt-5 text-sm text-slate-700">
                  {p.features.map((feat) => (
                    <p className="flex items-start gap-2" key={feat}>
                      <Check size={17} className="mt-0.5 shrink-0 text-emerald-600" />
                      <span>{feat}</span>
                    </p>
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        {/* نموذج رفع سند الاشتراك السنوي */}
        <div className="mx-auto mt-10 max-w-xl rounded-3xl border border-slate-100 bg-white p-7 text-right shadow-sm">
          <div className="flex items-center gap-3">
            <span className="rounded-xl bg-emerald-50 p-3 text-emerald-600">
              <Landmark />
            </span>
            <div>
              <h2 className="font-black text-slate-900">
                تفعيل أو تجديد {paidPlan?.name || "الباقة المدفوعة (سنوية)"}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                المبلغ المطلوب: <b>{paidPlan?.price_sar ?? 30} ر.س</b> (أو ما يعادله بالعملة المحلية) · بنك اليمن الدولي · الحساب: 123456789
              </p>
            </div>
          </div>

          <p className="mt-4 rounded-xl bg-slate-50 p-3 text-xs leading-6 text-slate-600">
            تمنحك الباقة السنوية <b>50 منتجاً أساسياً</b>، وبعد التفعيل يمكنك زيادة حصة المنتجات في أي وقت من <b>إعدادات المتجر</b> مقابل <b>5 ر.س</b> (أو ما يعادله بالعملة المحلية) لكل 10 منتجات إضافية.
          </p>

          <label className="mt-5 flex cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-200 p-5 text-sm font-bold text-slate-500 hover:border-emerald-400 hover:bg-emerald-50/30 transition">
            <Upload size={18} />
            <span>{file ? file.name : "ارفع صورة أو PDF لسند الإيداع"}</span>
            <input
              type="file"
              accept="image/*,.pdf"
              className="hidden"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
            />
          </label>

          {error && (
            <p className="mt-4 rounded-xl bg-rose-50 p-3 text-sm font-bold text-rose-600">
              {error}
            </p>
          )}
          {msg && (
            <p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm font-bold text-emerald-700">
              {msg}
            </p>
          )}

          <Button
            onClick={submitDeposit}
            disabled={submitting}
            className="mt-5 w-full"
            size="lg"
          >
            {submitting ? "جارٍ الإرسال..." : "إرسال سند الترقية / التجديد للمراجعة"}
          </Button>
        </div>
      </section>
    </main>
  );
}
