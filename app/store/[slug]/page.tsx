"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  Ban,
  LayoutDashboard,
  MessageCircle,
  Minus,
  Package,
  Plus,
  ShoppingBag,
  Store,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  CustomerCheckoutModal,
  saveCustomerToCache,
  type CheckoutCustomerData,
} from "@/components/ui/CustomerCheckoutModal";
import { createClient } from "@/lib/supabase/client";
import {
  formatCurrencyTotals,
  formatPrice,
  groupTotalsByCurrency,
  isUnspecifiedCurrency,
  resolveProductCurrency,
  type ProductCurrencyCode,
} from "@/lib/currency";
import {
  COUNTRIES_SELECT_FIELDS,
  FALLBACK_COUNTRIES,
  formatDisplayPhone,
  type CountryPhoneOption,
} from "@/lib/phone";
import { getErrorMessage } from "@/lib/utils";

type StoreProduct = {
  id: string;
  name: string;
  price: number;
  currency: ProductCurrencyCode;
  stock: number;
  description: string | null;
  image_url: string | null;
};

type StoreInfo = {
  id: string;
  name: string;
  slug: string;
  category: string;
  whatsapp: string;
  description: string | null;
  currency: string;
  status: string;
  owner_id: string;
  dial_code: string;
};

export default function PublicStorePage() {
  const { slug } = useParams<{ slug: string }>();

  const [store, setStore] = useState<StoreInfo | null>(null);
  const [countries, setCountries] = useState<CountryPhoneOption[]>(FALLBACK_COUNTRIES);
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [checkoutError, setCheckoutError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isOwner, setIsOwner] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadStore() {
      try {
        const db = createClient();

        const [{ data: storeData }, { data: countriesData }] = await Promise.all([
          db
            .from("stores")
            .select(
              "id, name, slug, category, whatsapp, description, currency, status, owner_id, countries(dial_code)"
            )
            .eq("slug", slug)
            .single(),
          db
            .from("countries")
            .select(COUNTRIES_SELECT_FIELDS)
            .eq("is_active", true)
            .order("sort_order", { ascending: true }),
        ]);

        if (countriesData && countriesData.length > 0) {
          setCountries(countriesData as CountryPhoneOption[]);
        }

        if (!storeData) {
          setLoading(false);
          return;
        }

        const countryObj = Array.isArray(storeData.countries)
          ? storeData.countries[0]
          : (storeData.countries as { dial_code?: string } | null);

        setStore({
          id: storeData.id,
          name: storeData.name,
          slug: storeData.slug,
          category: storeData.category,
          whatsapp: storeData.whatsapp,
          description: storeData.description,
          currency: storeData.currency || "YER",
          status: storeData.status || "active",
          owner_id: storeData.owner_id,
          dial_code: countryObj?.dial_code || "967",
        });

        // التحقق الآمن عبر getUser() لإظهار زر لوحة التحكم لصاحب المتجر فقط
        const {
          data: { user },
        } = await db.auth.getUser();
        if (user && user.id === storeData.owner_id) {
          setIsOwner(true);
        }

        // إذا كان المتجر موقوفاً أو غير نشط، لا نعرض منتجاته للزوار
        if ((storeData.status || "active") !== "active") {
          setProducts([]);
          return;
        }

        // استدعاء RPC العامة التي تخفي المنتجات ما بعد الـ 50 تلقائياً عند انتهاء الاشتراك
        const { data: list } = await db.rpc("get_public_store_products", {
          p_store_slug: slug,
        });

        if (Array.isArray(list)) {
          type RawPublicProduct = {
            id: string;
            name: string;
            price: number | string;
            currency?: string | null;
            stock?: number | null;
            description?: string | null;
            image_url?: string | null;
          };
          setProducts(
            (list as RawPublicProduct[]).map((p) => ({
              id: p.id,
              name: p.name,
              price: Number(p.price),
              currency: resolveProductCurrency(
                storeData.currency || "YER",
                p.currency
              ),
              stock: Number(p.stock ?? 0),
              description: p.description ?? null,
              image_url: p.image_url ?? null,
            }))
          );
        }
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    }

    if (slug) loadStore();
  }, [slug]);

  const changeQty = (product: StoreProduct, delta: number) => {
    if (product.stock <= 0) return;
    setCart((prev) => {
      const current = prev[product.id] || 0;
      const next = Math.max(0, current + delta);
      if (next === 0) {
        const copy = { ...prev };
        delete copy[product.id];
        return copy;
      }
      return { ...prev, [product.id]: next };
    });
  };

  const cartCount = useMemo(
    () => Object.values(cart).reduce((sum, qty) => sum + qty, 0),
    [cart]
  );

  const cartTotalsFormatted = useMemo(() => {
    const selectedItems = products
      .filter((p) => (cart[p.id] || 0) > 0)
      .map((p) => ({
        price: p.price,
        quantity: cart[p.id],
        currency: p.currency,
      }));
    const grouped = groupTotalsByCurrency(
      selectedItems,
      store?.currency || "YER"
    );
    return formatCurrencyTotals(grouped, store?.currency || "YER");
  }, [cart, products, store?.currency]);

  async function handleCheckoutSubmit(customerData: CheckoutCustomerData) {
    if (!store) return;

    const payloadItems = products
      .filter((p) => (cart[p.id] || 0) > 0)
      .map((p) => ({
        product_id: p.id,
        quantity: cart[p.id],
      }));

    if (payloadItems.length === 0) {
      setCheckoutError("السلة فارغة.");
      return;
    }

    setIsSubmitting(true);
    setCheckoutError("");

    try {
      const db = createClient();
      const { data: orderResult, error } = await db.rpc("place_order", {
        p_store_slug: store.slug,
        p_customer_name: customerData.name,
        p_customer_phone: customerData.localPhone,
        p_customer_address: customerData.address || null,
        p_items: payloadItems,
        p_dial_code: customerData.dialCode,
      });

      if (error) {
        throw new Error(error.message || "تعذر إتمام الطلب، حاول مرة أخرى.");
      }

      // حفظ بيانات العميل محلياً لتعبئتها تلقائياً في طلباته القادمة
      saveCustomerToCache(
        {
          name: customerData.name,
          dialCode: customerData.dialCode,
          localPhone: customerData.localPhone,
          address: customerData.address,
        },
        store.slug
      );

      const verifiedItems: Array<{
        name: string;
        quantity: number;
        price: number;
        currency?: string;
        line_total: number;
      }> = orderResult?.items || [];

      const storeCurr = orderResult?.currency || store.currency;
      const orderCode = orderResult?.order_code || "";
      const verifiedCustomerPhone = formatDisplayPhone(
        orderResult?.customer_phone || customerData.phone
      );
      const storeWhatsapp = String(orderResult?.store_whatsapp || store.whatsapp).replace(
        /\D/g,
        ""
      );

      const linesText = verifiedItems
        .map((item) => {
          const itemCurr = resolveProductCurrency(storeCurr, item.currency);
          return `• ${item.name} × ${item.quantity} = ${formatPrice(
            item.line_total ?? item.price * item.quantity,
            itemCurr
          )}`;
        })
        .join("\n");

      const totalDisplay = isUnspecifiedCurrency(storeCurr)
        ? formatCurrencyTotals(
            groupTotalsByCurrency(verifiedItems, "UNSPECIFIED"),
            "YER"
          )
        : formatPrice(Number(orderResult?.total ?? 0), storeCurr);

      const whatsappText = [
        `مرحباً، أريد تأكيد طلبي ${orderCode} من متجر ${store.name}:`,
        linesText,
        "",
        `الإجمالي: ${totalDisplay}`,
        "",
        "بيانات العميل:",
        `الاسم: ${customerData.name}`,
        `رقم الهاتف: ${verifiedCustomerPhone}`,
        customerData.address ? `العنوان: ${customerData.address}` : "",
      ]
        .filter(Boolean)
        .join("\n");

      const whatsappUrl = `https://wa.me/${storeWhatsapp}?text=${encodeURIComponent(
        whatsappText
      )}`;

      setCart({});
      setCheckoutOpen(false);
      setCartOpen(false);
      window.open(whatsappUrl, "_blank");
    } catch (err: unknown) {
      setCheckoutError(getErrorMessage(err, "حدث خطأ أثناء إرسال الطلب."));
    } finally {
      setIsSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#fffdfb]" dir="rtl">
        <div className="flex flex-col items-center gap-3">
          <div className="h-10 w-10 animate-spin rounded-full border-4 border-slate-200 border-t-emerald-600" />
          <p className="text-sm font-bold text-slate-500">جاري تحميل المتجر...</p>
        </div>
      </div>
    );
  }

  if (!store) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-slate-50 p-6 text-center" dir="rtl">
        <Store size={48} className="text-slate-300" />
        <h1 className="text-2xl font-black text-slate-800">المتجر غير موجود</h1>
        <p className="text-sm text-slate-500">
          تأكد من صحة الرابط أو تصفّح المتاجر المتاحة على سلتك.
        </p>
        <Button asChild>
          <Link href="/stores">تصفح المتاجر</Link>
        </Button>
      </main>
    );
  }

  if (store.status !== "active") {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-slate-50 p-6 text-center" dir="rtl">
        <div className="grid h-16 w-16 place-items-center rounded-2xl bg-rose-50 text-rose-500">
          <Ban size={34} />
        </div>
        <h1 className="text-2xl font-black text-slate-800">
          هذا المتجر موقوف مؤقتاً
        </h1>
        <p className="max-w-md text-sm leading-6 text-slate-500">
          عذراً، متجر <b>{store.name}</b> غير متاح للطلب حالياً. يمكنك تصفّح المتاجر الأخرى على سلتك.
        </p>
        <div className="mt-2 flex flex-wrap items-center justify-center gap-3">
          <Button asChild>
            <Link href="/stores">تصفح المتاجر</Link>
          </Button>
          {isOwner && (
            <Button variant="outline" asChild>
              <Link href="/dashboard">الذهاب للوحة التحكم</Link>
            </Button>
          )}
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#fffdfb]" dir="rtl">
      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-slate-100 bg-white/95 px-5 py-4 backdrop-blur md:px-12">
        <div className="flex items-center gap-2.5 font-black text-slate-900">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-emerald-600 text-white shadow-sm">
            <Store size={18} />
          </span>
          <span>{store.name}</span>
        </div>

        <div className="flex items-center gap-3">
          {isOwner && (
            <Link
              href="/dashboard"
              className="flex items-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-100 transition"
            >
              <LayoutDashboard size={15} />
              <span className="hidden sm:inline">لوحة التحكم</span>
            </Link>
          )}

          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="relative flex items-center gap-2 rounded-xl bg-slate-900 px-3.5 py-2.5 text-white hover:bg-slate-800 transition cursor-pointer"
          >
            <ShoppingBag size={18} />
            <span className="hidden text-xs font-bold sm:inline">السلة</span>
            {cartCount > 0 && (
              <span className="absolute -left-2 -top-2 grid h-5 min-w-5 place-items-center rounded-full bg-emerald-500 px-1 text-[10px] font-black text-white">
                {cartCount}
              </span>
            )}
          </button>
        </div>
      </header>

      <section className="mx-auto max-w-6xl px-5 py-10 md:px-10 md:py-14">
        <div className="rounded-3xl bg-gradient-to-l from-emerald-50 via-teal-50/70 to-amber-50/40 p-8 md:p-12 border border-emerald-100/70">
          <span className="inline-block rounded-full bg-white px-3 py-1 text-xs font-bold text-emerald-700 shadow-xs">
            {store.category}
          </span>
          <h1 className="mt-4 text-3xl font-black text-slate-900 md:text-4xl">
            {store.name}
          </h1>
          {store.description && (
            <p className="mt-3 max-w-2xl text-sm leading-7 text-slate-600 md:text-base">
              {store.description}
            </p>
          )}
        </div>

        <div className="mt-10 flex items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl font-black text-slate-900">منتجاتنا</h2>
            <p className="mt-1 text-sm text-slate-500">
              أضف منتجاتك إلى السلة ثم أرسل طلبك مباشرة عبر واتساب.
            </p>
          </div>
          <span className="text-xs font-bold text-slate-400">
            {products.length} منتج
          </span>
        </div>

        <div className="mt-7 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {products.length > 0 ? (
            products.map((p) => {
              const isOutOfStock = p.stock <= 0;
              const inCart = cart[p.id] || 0;

              return (
                <div
                  key={p.id}
                  className={`relative overflow-hidden rounded-2xl border bg-white p-4 shadow-sm transition ${
                    isOutOfStock
                      ? "border-slate-200/80"
                      : "border-slate-100 hover:shadow-md"
                  }`}
                >
                  <div className="relative h-44 w-full overflow-hidden rounded-xl bg-slate-50">
                    {p.image_url ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={p.image_url}
                        alt={p.name}
                        className={`h-full w-full object-cover ${
                          isOutOfStock ? "opacity-50 grayscale-[40%]" : ""
                        }`}
                      />
                    ) : (
                      <div
                        className={`grid h-full w-full place-items-center bg-emerald-50/50 text-emerald-300 ${
                          isOutOfStock ? "opacity-50" : ""
                        }`}
                      >
                        <Package size={44} />
                      </div>
                    )}

                    {/* ختم مائل عند نفاد المخزون */}
                    {isOutOfStock && (
                      <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-slate-900/15">
                        <span className="-rotate-12 rounded-xl border-2 border-rose-600 bg-rose-600/95 px-5 py-1.5 text-sm font-black tracking-wide text-white shadow-lg">
                          منتهي الكمية
                        </span>
                      </div>
                    )}
                  </div>

                  <h3 className="mt-4 font-black text-slate-900">{p.name}</h3>
                  <p className="mt-1 line-clamp-2 min-h-[2rem] text-xs leading-5 text-slate-500">
                    {p.description || "منتج متوفر للطلب عبر واتساب"}
                  </p>

                  <div className="mt-4 flex items-center justify-between border-t border-slate-50 pt-3">
                    <div>
                      <b className="text-base font-black text-emerald-600">
                        {formatPrice(p.price, p.currency)}
                      </b>
                    </div>

                    {isOutOfStock ? (
                      <Button size="sm" variant="outline" disabled>
                        غير متوفر
                      </Button>
                    ) : inCart > 0 ? (
                      <div className="flex items-center gap-2 rounded-xl bg-emerald-50 p-1">
                        <button
                          type="button"
                          onClick={() => changeQty(p, -1)}
                          className="grid h-7 w-7 place-items-center rounded-lg bg-white text-slate-700 shadow-xs hover:bg-slate-100 cursor-pointer"
                        >
                          <Minus size={14} />
                        </button>
                        <span className="min-w-5 text-center text-xs font-black text-emerald-800">
                          {inCart}
                        </span>
                        <button
                          type="button"
                          onClick={() => changeQty(p, 1)}
                          className="grid h-7 w-7 place-items-center rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
                        >
                          <Plus size={14} />
                        </button>
                      </div>
                    ) : (
                      <Button size="sm" onClick={() => changeQty(p, 1)}>
                        <Plus size={15} /> أضف
                      </Button>
                    )}
                  </div>
                </div>
              );
            })
          ) : (
            <div className="col-span-full rounded-2xl border border-dashed border-slate-200 bg-white py-14 text-center text-slate-400">
              لا توجد منتجات معروضة حالياً في هذا المتجر.
            </div>
          )}
        </div>
      </section>

      {/* شريط سلة عائم سريع على الجوال */}
      {cartCount > 0 && !cartOpen && (
        <div className="fixed bottom-4 left-4 right-4 z-20 mx-auto max-w-md md:left-6 md:right-auto md:w-80">
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="flex w-full items-center justify-between rounded-2xl bg-slate-900 px-5 py-3.5 text-sm font-bold text-white shadow-xl hover:bg-slate-800 transition cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <ShoppingBag size={18} className="text-emerald-400" />
              عرض السلة ({cartCount})
            </span>
            <span className="font-black text-emerald-400">
              {cartTotalsFormatted}
            </span>
          </button>
        </div>
      )}

      {/* درج السلة */}
      {cartOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/35 backdrop-blur-xs"
          onClick={() => setCartOpen(false)}
        >
          <aside
            onClick={(e) => e.stopPropagation()}
            className="absolute left-0 top-0 flex h-full w-full max-w-md flex-col bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b p-5">
              <h2 className="text-xl font-black">سلة الطلب</h2>
              <button
                type="button"
                onClick={() => setCartOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X />
              </button>
            </div>

            {cartCount === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-slate-400">
                <ShoppingBag size={40} className="text-slate-200" />
                <p className="text-sm font-bold">السلة فارغة حالياً</p>
              </div>
            ) : (
              <>
                <div className="flex-1 space-y-4 overflow-y-auto p-5">
                  {products
                    .filter((p) => (cart[p.id] || 0) > 0)
                    .map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between gap-3 rounded-2xl border border-slate-100 p-3"
                      >
                        <div className="min-w-0 flex-1">
                          <b className="block truncate text-sm">{p.name}</b>
                          <p className="mt-1 text-xs font-bold text-emerald-600">
                            {formatPrice(p.price, p.currency)} × {cart[p.id]}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 rounded-xl bg-slate-100 p-1">
                          <button
                            type="button"
                            onClick={() => changeQty(p, -1)}
                            className="grid h-7 w-7 place-items-center rounded-lg bg-white hover:bg-slate-50 cursor-pointer"
                          >
                            <Minus size={14} />
                          </button>
                          <b className="min-w-5 text-center text-sm">{cart[p.id]}</b>
                          <button
                            type="button"
                            onClick={() => changeQty(p, 1)}
                            className="grid h-7 w-7 place-items-center rounded-lg bg-white hover:bg-slate-50 cursor-pointer"
                          >
                            <Plus size={14} />
                          </button>
                        </div>
                      </div>
                    ))}
                </div>

                <div className="border-t bg-white p-5">
                  <div className="mb-4 flex justify-between text-base font-black">
                    <span>الإجمالي</span>
                    <span className="text-emerald-600">
                      {cartTotalsFormatted}
                    </span>
                  </div>
                  <Button
                    className="w-full"
                    size="lg"
                    onClick={() => {
                      setCheckoutError("");
                      setCheckoutOpen(true);
                    }}
                  >
                    <MessageCircle size={18} /> إتمام الطلب عبر واتساب
                  </Button>
                </div>
              </>
            )}
          </aside>
        </div>
      )}

      <CustomerCheckoutModal
        isOpen={checkoutOpen}
        onClose={() => setCheckoutOpen(false)}
        onSubmit={handleCheckoutSubmit}
        loading={isSubmitting}
        error={checkoutError}
        dialCode={store.dial_code}
        countries={countries}
        storeSlug={store.slug}
        totalFormatted={cartTotalsFormatted}
      />
    </main>
  );
}
