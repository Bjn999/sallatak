"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PhoneInput } from "@/components/ui/PhoneInput";
import { useToast } from "@/components/ui/toast";
import {
  UnifiedDepositModal,
  type DepositPaymentRequest,
  type SubmittedDeposit,
} from "@/components/dashboard/UnifiedDepositModal";
import { GiftCodeRedeemCard } from "@/components/dashboard/GiftCodeRedeemCard";
import type { DepositRequestKind } from "@/lib/gift-codes";
import {
  ArrowLeft,
  BadgeCheck,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  Lock,
  MapPin,
  Megaphone,
  Minus,
  PackagePlus,
  Palette,
  Plus,
  Share2,
  Sparkles,
  Store,
  Timer,
  Trash2,
  Upload,
  User,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useMerchantStore } from "@/components/dashboard/store-context";
import { CURRENCIES, type CurrencyCode } from "@/lib/currency";
import {
  COUNTRIES_SELECT_FIELDS,
  FALLBACK_COUNTRIES,
  normalizePhoneNumber,
  splitPhoneNumber,
  validateLocalPhone,
  type CountryPhoneOption,
} from "@/lib/phone";
import {
  extractStoragePathFromPublicUrl,
  formatFileSize,
  MAX_UPLOAD_BYTES,
  prepareStoreCoverFile,
  prepareStoreLogoFile,
  STORE_ASSETS_BUCKET,
} from "@/lib/upload";
import {
  getStoreTheme,
  STORE_THEME_LIST,
  type StoreThemeKey,
} from "@/lib/store-theme";
import {
  DEFAULT_FEATURED_PRICING,
  evaluateVerificationEligibility,
  formatAnnouncementCountdown,
  fromDateTimeLocalInput,
  getAnnouncementState,
  normalizeSocialUrl,
  parseFeaturedPricing,
  toDateTimeLocalInput,
  type FeaturedPricingConfig,
} from "@/lib/store-utils";
import { getErrorMessage } from "@/lib/utils";

const CATEGORIES = [
  "أزياء وملابس",
  "أطعمة ومشروبات",
  "تجميل وعناية",
  "هدايا ومنوعات",
  "إلكترونيات",
  "مجال آخر",
];

type DepositRow = SubmittedDeposit;

type ProductAddonRow = {
  id: string;
  slots_added: number;
  price_sar: number;
  status: string;
  created_at: string;
};

type TabKey = "profile" | "store" | "appearance" | "subscription";

type PlanConfigRow = {
  code: string;
  name: string;
  max_products: number;
  price_sar: number;
  extra_slot_size: number | null;
  extra_slot_price_sar: number | null;
};

function SettingsContent() {
  const searchParams = useSearchParams();
  const { user, store, refreshStore } = useMerchantStore();
  const toast = useToast();

  const initialTab = (() => {
    const t = searchParams.get("tab");
    if (
      t === "subscription" ||
      t === "profile" ||
      t === "store" ||
      t === "appearance"
    ) {
      return t;
    }
    return "profile";
  })();

  const [tab, setTab] = useState<TabKey>(initialTab);
  const [paymentRequest, setPaymentRequest] =
    useState<DepositPaymentRequest | null>(() =>
      searchParams.get("upgrade") === "1"
        ? { kind: "plan_upgrade", isRenewal: store.isExpired }
        : null
    );
  const [pendingGiftCode, setPendingGiftCode] = useState("");

  // بيانات الحساب
  const [fullName, setFullName] = useState(user.fullName);
  const [savingProfile, setSavingProfile] = useState(false);

  // بيانات المتجر
  const [countries, setCountries] =
    useState<CountryPhoneOption[]>(FALLBACK_COUNTRIES);
  const [storeName, setStoreName] = useState(store.name);
  const [category, setCategory] = useState(store.category);
  const initialWhatsappParts = splitPhoneNumber(
    store.whatsapp,
    FALLBACK_COUNTRIES,
    store.dialCode
  );
  const [whatsappDialCode, setWhatsappDialCode] = useState(
    initialWhatsappParts.dialCode
  );
  const [whatsappLocal, setWhatsappLocal] = useState(
    initialWhatsappParts.localNumber
  );
  const [description, setDescription] = useState(store.description);
  const [announcementEnabled, setAnnouncementEnabled] = useState(
    store.announcementEnabled
  );
  const [announcementText, setAnnouncementText] = useState(
    store.announcementText
  );
  const [announcementMode, setAnnouncementMode] = useState<
    "permanent" | "scheduled"
  >(() =>
    store.announcementStartsAt || store.announcementEndsAt
      ? "scheduled"
      : "permanent"
  );
  const [announcementStartsAt, setAnnouncementStartsAt] = useState(() =>
    toDateTimeLocalInput(store.announcementStartsAt)
  );
  const [announcementEndsAt, setAnnouncementEndsAt] = useState(() =>
    toDateTimeLocalInput(store.announcementEndsAt)
  );
  const [announcementShowCountdown, setAnnouncementShowCountdown] = useState(
    () => Boolean(store.announcementShowCountdown)
  );
  const [settingsNowMs, setSettingsNowMs] = useState<number>(() => Date.now());
  const [workingHours, setWorkingHours] = useState(store.workingHours);
  const [city, setCity] = useState(store.city);
  const [address, setAddress] = useState(store.address);
  const [instagramUrl, setInstagramUrl] = useState(store.instagramUrl);
  const [tiktokUrl, setTiktokUrl] = useState(store.tiktokUrl);
  const [facebookUrl, setFacebookUrl] = useState(store.facebookUrl);
  const [currency, setCurrency] = useState<CurrencyCode>(store.currency);
  const [allowRepeatOrders24h, setAllowRepeatOrders24h] = useState<boolean>(
    Boolean(store.allowRepeatOrders24h)
  );
  const [savingRepeatToggle, setSavingRepeatToggle] = useState(false);
  const [logoUrl, setLogoUrl] = useState(store.logoUrl);
  const [coverUrl, setCoverUrl] = useState(store.coverUrl);
  const [themeColor, setThemeColor] = useState<StoreThemeKey>(store.themeColor);
  const [pendingLogoFile, setPendingLogoFile] = useState<File | null>(null);
  const [logoPreviewUrl, setLogoPreviewUrl] = useState<string | null>(null);
  const [preparingLogo, setPreparingLogo] = useState(false);
  const [logoNote, setLogoNote] = useState("");
  const [pendingCoverFile, setPendingCoverFile] = useState<File | null>(null);
  const [coverPreviewUrl, setCoverPreviewUrl] = useState<string | null>(null);
  const [preparingCover, setPreparingCover] = useState(false);
  const [coverNote, setCoverNote] = useState("");
  const logoPreviewRef = useRef<string | null>(null);
  const coverPreviewRef = useRef<string | null>(null);
  const [savingStore, setSavingStore] = useState(false);
  const [savingAppearance, setSavingAppearance] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    if (!announcementEnabled || announcementMode !== "scheduled") return;
    const id = window.setInterval(() => {
      setSettingsNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [announcementEnabled, announcementMode]);

  useEffect(() => {
    return () => {
      if (logoPreviewRef.current) URL.revokeObjectURL(logoPreviewRef.current);
      if (coverPreviewRef.current) URL.revokeObjectURL(coverPreviewRef.current);
    };
  }, []);

  // بيانات الاشتراك وحصص المنتجات
  const [productCount, setProductCount] = useState(0);
  const [availableProductCount, setAvailableProductCount] = useState(0);
  const [completedOrdersCount, setCompletedOrdersCount] = useState(0);
  const [mountNowMs] = useState(() => Date.now());
  const [addons, setAddons] = useState<ProductAddonRow[]>([]);
  const [deposits, setDeposits] = useState<DepositRow[]>([]);
  const [bundles, setBundles] = useState(1);

  // بيانات الباقات الحية من قاعدة البيانات (لتعكس أي تعديل من لوحة الإدارة فوراً)
  const [freePlanMaxProducts, setFreePlanMaxProducts] = useState<number>(
    store.planCode === "free" ? store.baseMaxProducts : 10
  );
  const [proPlanMaxProducts, setProPlanMaxProducts] = useState<number>(
    store.planCode !== "free" ? store.baseMaxProducts : 50
  );
  const [proPlanPriceSar, setProPlanPriceSar] = useState<number>(100);
  const [proExtraSlotSize, setProExtraSlotSize] = useState<number>(
    store.extraSlotSize || 10
  );
  const [proExtraSlotPriceSar, setProExtraSlotPriceSar] = useState<number>(
    store.extraSlotPriceSar || 5
  );

  // بيانات توثيق وتمييز المتجر (شهري / سنوي — لمشتركي الباقة الاحترافية فقط)
  const [featuredPricing, setFeaturedPricing] =
    useState<FeaturedPricingConfig>(DEFAULT_FEATURED_PRICING);
  const [featuredPeriod, setFeaturedPeriod] = useState<"monthly" | "yearly">(
    "monthly"
  );

  useEffect(() => {
    const db = createClient();
    async function loadAuxiliary() {
      const [
        { data: countriesData },
        { count },
        { count: availCount },
        { count: completedCount },
        { data: eligibleOrdersCount, error: eligibleOrdersErr },
        { data: addonsData },
        { data: depositsData },
        { data: featuredSettingsData },
        { data: plansData },
      ] = await Promise.all([
        db
          .from("countries")
          .select(COUNTRIES_SELECT_FIELDS)
          .eq("is_active", true)
          .order("sort_order", { ascending: true }),
        db
          .from("products")
          .select("id", { count: "exact", head: true })
          .eq("store_id", store.id),
        db
          .from("products")
          .select("id", { count: "exact", head: true })
          .eq("store_id", store.id)
          .gt("stock", 0),
        db
          .from("orders")
          .select("id", { count: "exact", head: true })
          .eq("store_id", store.id)
          .eq("status", "completed"),
        db.rpc("get_store_eligible_completed_orders_count", {
          p_store_id: store.id,
        }),
        db
          .from("store_product_addons")
          .select("id, slots_added, price_sar, status, created_at")
          .eq("store_id", store.id)
          .order("created_at", { ascending: false })
          .limit(20),
        db
          .from("deposit_requests")
          .select(
            "id, request_type, requested_extra_slots, featured_period, requested_featured_days, amount, original_amount, discount_amount, gift_code, currency, sender_name, sender_phone, transfer_reference, payment_method, status, note, created_at"
          )
          .eq("store_id", store.id)
          .order("created_at", { ascending: false })
          .limit(15),
        db
          .from("platform_settings")
          .select("value")
          .eq("key", "featured_pricing")
          .maybeSingle(),
        db
          .from("plans")
          .select(
            "code, name, max_products, price_sar, extra_slot_size, extra_slot_price_sar"
          )
          .in("code", ["free", "pro_annual"]),
      ]);

      if (countriesData && countriesData.length > 0) {
        setCountries(countriesData as CountryPhoneOption[]);
      }
      setProductCount(count || 0);
      setAvailableProductCount(availCount || 0);
      setCompletedOrdersCount(
        !eligibleOrdersErr && typeof eligibleOrdersCount === "number"
          ? eligibleOrdersCount
          : completedCount || 0
      );
      if (addonsData) setAddons(addonsData as ProductAddonRow[]);
      if (depositsData) setDeposits(depositsData as DepositRow[]);
      if (featuredSettingsData?.value) {
        setFeaturedPricing(parseFeaturedPricing(featuredSettingsData.value));
      }
      if (Array.isArray(plansData)) {
        const rows = plansData as PlanConfigRow[];
        const freeRow = rows.find((p) => p.code === "free");
        const proRow = rows.find((p) => p.code === "pro_annual");
        if (freeRow && Number(freeRow.max_products) > 0) {
          setFreePlanMaxProducts(Number(freeRow.max_products));
        }
        if (proRow) {
          if (Number(proRow.max_products) > 0) {
            setProPlanMaxProducts(Number(proRow.max_products));
          }
          if (Number(proRow.price_sar) > 0) {
            setProPlanPriceSar(Number(proRow.price_sar));
          }
          if (Number(proRow.extra_slot_size) > 0) {
            setProExtraSlotSize(Number(proRow.extra_slot_size));
          }
          if (Number(proRow.extra_slot_price_sar) > 0) {
            setProExtraSlotPriceSar(Number(proRow.extra_slot_price_sar));
          }
        }
      }
    }

    loadAuxiliary();
  }, [store.id]);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const db = createClient();
      const { error } = await db
        .from("profiles")
        .update({ full_name: fullName.trim() })
        .eq("id", user.id);
      if (error) throw error;
      await refreshStore();
      toast.success("تم حفظ بيانات الملف الشخصي بنجاح.");
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, "تعذر الحفظ."));
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleLogoSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const raw = e.target.files?.[0];
    e.target.value = "";
    if (!raw) return;

    setPreparingLogo(true);
    setLogoNote("");
    try {
      const { file: readyFile, wasCompressed } =
        await prepareStoreLogoFile(raw);
      if (logoPreviewRef.current) {
        URL.revokeObjectURL(logoPreviewRef.current);
      }
      const nextPreview = URL.createObjectURL(readyFile);
      logoPreviewRef.current = nextPreview;
      setPendingLogoFile(readyFile);
      setLogoPreviewUrl(nextPreview);
      if (wasCompressed) {
        setLogoNote(
          `تم ضغط الشعار تلقائياً إلى ${formatFileSize(readyFile.size)}.`
        );
      }
    } catch (err: unknown) {
      toast.warning(
        getErrorMessage(
          err,
          "يرجى اختيار شعار بصيغة PNG أو WebP أو JPG وبحجم لا يتجاوز 1 ميجابايت."
        )
      );
    } finally {
      setPreparingLogo(false);
    }
  }

  function handleRemoveLogo() {
    if (logoPreviewRef.current) {
      URL.revokeObjectURL(logoPreviewRef.current);
      logoPreviewRef.current = null;
    }
    setPendingLogoFile(null);
    setLogoPreviewUrl(null);
    setLogoUrl("");
    setLogoNote("");
  }

  async function handleCoverSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const raw = e.target.files?.[0];
    e.target.value = "";
    if (!raw) return;

    setPreparingCover(true);
    setCoverNote("");
    try {
      const { file: readyFile, wasCompressed } =
        await prepareStoreCoverFile(raw);
      if (coverPreviewRef.current) {
        URL.revokeObjectURL(coverPreviewRef.current);
      }
      const nextPreview = URL.createObjectURL(readyFile);
      coverPreviewRef.current = nextPreview;
      setPendingCoverFile(readyFile);
      setCoverPreviewUrl(nextPreview);
      if (wasCompressed) {
        setCoverNote(
          `تم ضغط الغلاف تلقائياً إلى ${formatFileSize(readyFile.size)}.`
        );
      }
    } catch (err: unknown) {
      toast.warning(
        getErrorMessage(
          err,
          "يرجى اختيار صورة غلاف بصيغة JPG أو PNG أو WebP وبحجم لا يتجاوز 1 ميجابايت."
        )
      );
    } finally {
      setPreparingCover(false);
    }
  }

  function handleRemoveCover() {
    if (coverPreviewRef.current) {
      URL.revokeObjectURL(coverPreviewRef.current);
      coverPreviewRef.current = null;
    }
    setPendingCoverFile(null);
    setCoverPreviewUrl(null);
    setCoverUrl("");
    setCoverNote("");
  }

  async function saveStoreSettings(e: React.FormEvent) {
    e.preventDefault();

    const phoneCheck = validateLocalPhone(
      whatsappLocal,
      whatsappDialCode,
      countries
    );
    if (!phoneCheck.valid) {
      toast.warning(
        phoneCheck.error || "يرجى إدخال رقم واتساب صحيح بدون مفتاح الدولة."
      );
      return;
    }

    const normalizedWhatsapp = normalizePhoneNumber(
      whatsappLocal,
      whatsappDialCode
    );

    const normInstagram = instagramUrl.trim()
      ? normalizeSocialUrl(instagramUrl, "instagram")
      : null;
    if (instagramUrl.trim() && !normInstagram) {
      toast.warning("يرجى إدخال رابط أو اسم مستخدم إنستغرام صحيح.");
      return;
    }

    const normTiktok = tiktokUrl.trim()
      ? normalizeSocialUrl(tiktokUrl, "tiktok")
      : null;
    if (tiktokUrl.trim() && !normTiktok) {
      toast.warning("يرجى إدخال رابط أو اسم مستخدم تيك توك صحيح.");
      return;
    }

    const normFacebook = facebookUrl.trim()
      ? normalizeSocialUrl(facebookUrl, "facebook")
      : null;
    if (facebookUrl.trim() && !normFacebook) {
      toast.warning("يرجى إدخال رابط أو اسم صفحة فيسبوك صحيح.");
      return;
    }

    setSavingStore(true);
    try {
      const db = createClient();
      const { error } = await db
        .from("stores")
        .update({
          name: storeName.trim(),
          category,
          whatsapp: normalizedWhatsapp,
          description: description.trim() || null,
          working_hours: workingHours.trim() || null,
          city: city.trim() || null,
          address: address.trim() || null,
          instagram_url: normInstagram,
          tiktok_url: normTiktok,
          facebook_url: normFacebook,
          allow_repeat_orders_24h: allowRepeatOrders24h,
          country_code: "YE",
          currency,
        })
        .eq("id", store.id)
        .eq("owner_id", user.id);

      if (error) throw error;

      if (normInstagram) setInstagramUrl(normInstagram);
      if (normTiktok) setTiktokUrl(normTiktok);
      if (normFacebook) setFacebookUrl(normFacebook);
      await refreshStore();
      toast.success("تم حفظ بيانات المتجر بنجاح.");
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, "تعذر تحديث بيانات المتجر."));
    } finally {
      setSavingStore(false);
    }
  }

  async function handleToggleRepeatOrders(nextValue: boolean) {
    setAllowRepeatOrders24h(nextValue);
    setSavingRepeatToggle(true);
    try {
      const db = createClient();
      const { error } = await db
        .from("stores")
        .update({ allow_repeat_orders_24h: nextValue })
        .eq("id", store.id)
        .eq("owner_id", user.id);
      if (error) throw error;
      await refreshStore();
      toast.success(
        nextValue
          ? "تم تفعيل السماح بتكرار الطلب خلال 24 ساعة."
          : "تم منع تكرار الطلب لنفس العميل خلال 24 ساعة."
      );
    } catch (err: unknown) {
      setAllowRepeatOrders24h(!nextValue);
      toast.error(getErrorMessage(err, "تعذر تحديث إعداد تكرار الطلبات."));
    } finally {
      setSavingRepeatToggle(false);
    }
  }

  async function saveAppearanceSettings(e: React.FormEvent) {
    e.preventDefault();

    const cleanAnnouncement = announcementText.trim();
    if (announcementEnabled && !cleanAnnouncement) {
      toast.warning("يرجى كتابة نص شريط الإعلان أو إيقاف تفعيله قبل الحفظ.");
      return;
    }

    const nextStartsAtIso =
      announcementMode === "scheduled"
        ? fromDateTimeLocalInput(announcementStartsAt)
        : null;
    const nextEndsAtIso =
      announcementMode === "scheduled"
        ? fromDateTimeLocalInput(announcementEndsAt)
        : null;

    if (announcementEnabled && announcementMode === "scheduled") {
      if (!nextEndsAtIso) {
        toast.warning(
          "يرجى تحديد تاريخ ووقت انتهاء الإعلان المؤقت أو اختيار الوضع الدائم."
        );
        return;
      }
      const endMs = new Date(nextEndsAtIso).getTime();
      const startMs = nextStartsAtIso ? new Date(nextStartsAtIso).getTime() : null;
      if (startMs !== null && endMs <= startMs) {
        toast.warning("يجب أن يكون وقت انتهاء الإعلان بعد وقت البداية.");
        return;
      }
      if (endMs <= Date.now()) {
        toast.warning(
          "وقت انتهاء الإعلان قد مضى بالفعل. اختر وقتاً مستقبلياً أو أوقف الإعلان."
        );
        return;
      }
    }

    if (pendingLogoFile && pendingLogoFile.size > MAX_UPLOAD_BYTES) {
      toast.warning("حجم الشعار يجب ألا يتجاوز 1 ميجابايت.");
      return;
    }
    if (pendingCoverFile && pendingCoverFile.size > MAX_UPLOAD_BYTES) {
      toast.warning("حجم صورة الغلاف يجب ألا يتجاوز 1 ميجابايت.");
      return;
    }

    setSavingAppearance(true);
    const db = createClient();
    const newlyUploadedPaths: string[] = [];
    const prevLogoUrl = store.logoUrl;
    const prevCoverUrl = store.coverUrl;

    try {
      let nextLogoUrl: string | null = logoUrl.trim() || null;
      let nextCoverUrl: string | null = coverUrl.trim() || null;

      if (pendingLogoFile) {
        const rawExt =
          pendingLogoFile.name.split(".").pop()?.toLowerCase() || "webp";
        const safeExt = /^[a-z0-9]{2,5}$/.test(rawExt) ? rawExt : "webp";
        const uploadPath = `${user.id}/${store.id}/logo-${Date.now()}.${safeExt}`;

        const { error: uploadErr } = await db.storage
          .from(STORE_ASSETS_BUCKET)
          .upload(uploadPath, pendingLogoFile, {
            contentType: pendingLogoFile.type || undefined,
          });
        if (uploadErr) throw uploadErr;

        newlyUploadedPaths.push(uploadPath);
        const { data: pubData } = db.storage
          .from(STORE_ASSETS_BUCKET)
          .getPublicUrl(uploadPath);
        nextLogoUrl = pubData.publicUrl;
      }

      if (pendingCoverFile) {
        const rawExt =
          pendingCoverFile.name.split(".").pop()?.toLowerCase() || "webp";
        const safeExt = /^[a-z0-9]{2,5}$/.test(rawExt) ? rawExt : "webp";
        const uploadPath = `${user.id}/${store.id}/cover-${Date.now()}.${safeExt}`;

        const { error: uploadErr } = await db.storage
          .from(STORE_ASSETS_BUCKET)
          .upload(uploadPath, pendingCoverFile, {
            contentType: pendingCoverFile.type || undefined,
          });
        if (uploadErr) throw uploadErr;

        newlyUploadedPaths.push(uploadPath);
        const { data: pubData } = db.storage
          .from(STORE_ASSETS_BUCKET)
          .getPublicUrl(uploadPath);
        nextCoverUrl = pubData.publicUrl;
      }

      const appearancePayload: Record<string, unknown> = {
        logo_url: nextLogoUrl,
      };

      if (store.allowsCoverImage) {
        appearancePayload.cover_url = nextCoverUrl;
      }
      if (store.allowsCustomTheme) {
        appearancePayload.theme_color = themeColor;
      }
      if (store.allowsAnnouncementBar) {
        appearancePayload.announcement_enabled = announcementEnabled;
        appearancePayload.announcement_text = cleanAnnouncement || null;
        appearancePayload.announcement_starts_at = nextStartsAtIso;
        appearancePayload.announcement_ends_at = nextEndsAtIso;
        appearancePayload.announcement_show_countdown =
          announcementMode === "scheduled" ? announcementShowCountdown : false;
      }

      const { error } = await db
        .from("stores")
        .update(appearancePayload)
        .eq("id", store.id)
        .eq("owner_id", user.id);

      if (error) {
        if (newlyUploadedPaths.length > 0) {
          await db.storage.from(STORE_ASSETS_BUCKET).remove(newlyUploadedPaths);
        }
        throw error;
      }

      // حذف الصور القديمة المستبدلة أو المحذوفة لتجنب تراكم الملفات في التخزين
      const pathsToDelete: string[] = [];
      if (prevLogoUrl && prevLogoUrl !== nextLogoUrl) {
        const oldLogoPath = extractStoragePathFromPublicUrl(
          prevLogoUrl,
          STORE_ASSETS_BUCKET
        );
        if (oldLogoPath && oldLogoPath.startsWith(`${user.id}/`)) {
          pathsToDelete.push(oldLogoPath);
        }
      }
      if (prevCoverUrl && prevCoverUrl !== nextCoverUrl) {
        const oldCoverPath = extractStoragePathFromPublicUrl(
          prevCoverUrl,
          STORE_ASSETS_BUCKET
        );
        if (oldCoverPath && oldCoverPath.startsWith(`${user.id}/`)) {
          pathsToDelete.push(oldCoverPath);
        }
      }
      if (pathsToDelete.length > 0) {
        await db.storage.from(STORE_ASSETS_BUCKET).remove(pathsToDelete);
      }

      if (logoPreviewRef.current) {
        URL.revokeObjectURL(logoPreviewRef.current);
        logoPreviewRef.current = null;
      }
      if (coverPreviewRef.current) {
        URL.revokeObjectURL(coverPreviewRef.current);
        coverPreviewRef.current = null;
      }
      setPendingLogoFile(null);
      setLogoPreviewUrl(null);
      setLogoNote("");
      setLogoUrl(nextLogoUrl || "");

      setPendingCoverFile(null);
      setCoverPreviewUrl(null);
      setCoverNote("");
      setCoverUrl(nextCoverUrl || "");

      await refreshStore();
      toast.success("تم حفظ تخصيص وهوية المتجر بنجاح.");
    } catch (err: unknown) {
      if (newlyUploadedPaths.length > 0) {
        await db.storage.from(STORE_ASSETS_BUCKET).remove(newlyUploadedPaths);
      }
      toast.error(getErrorMessage(err, "تعذر حفظ التخصيص والمظهر."));
    } finally {
      setSavingAppearance(false);
    }
  }

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(
        `${window.location.origin}/store/${store.slug}`
      );
      setCopiedLink(true);
      toast.success("تم نسخ رابط المتجر.");
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // تجاهل
    }
  };

  const progressPct = Math.min(
    Math.round((productCount / Math.max(store.effectiveProductLimit, 1)) * 100),
    100
  );

  const canBuyExtraSlots =
    store.allowsExtraSlots &&
    store.subscriptionStatus === "active" &&
    !store.isExpired;

  const verificationEligibility = evaluateVerificationEligibility({
    store,
    config: featuredPricing,
    completedOrdersCount,
    availableProductsCount: availableProductCount,
    nowMs: mountNowMs,
  });
  const canRequestFeatured = verificationEligibility.isEligible;
  const passedChecksCount = verificationEligibility.checks.filter(
    (c) => c.passed
  ).length;
  const totalChecksCount = verificationEligibility.checks.length;

  const selectedFeaturedPrice =
    featuredPeriod === "yearly"
      ? featuredPricing.yearly_price_sar
      : featuredPricing.monthly_price_sar;
  const selectedFeaturedDays =
    featuredPeriod === "yearly"
      ? featuredPricing.yearly_days
      : featuredPricing.monthly_days;

  const activeTheme = getStoreTheme(
    store.allowsCustomTheme ? themeColor : "emerald"
  );
  const activeLogoPreview = logoPreviewUrl || logoUrl;
  const activeCoverPreview = store.allowsCoverImage
    ? coverPreviewUrl || coverUrl
    : "";
  const storeInitial = (storeName.trim() || store.name || "م").charAt(0);

  return (
    <AppShell active="/dashboard/settings">
      <div className="mx-auto max-w-6xl p-5 pb-24 md:p-9">
        {/* رأس الصفحة + شريط رابط المتجر المباشر الدائم */}
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h1 className="text-3xl font-black text-slate-900">الإعدادات</h1>
            <p className="mt-1.5 text-sm text-slate-500">
              أدر بيانات متجرك، خصّص هويته ومظهره، وتابع اشتراكك وملفك الشخصي بسهولة.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200/80 bg-white px-3.5 py-2.5 shadow-xs">
            <div className="min-w-0 pl-2">
              <p className="text-[10px] font-bold text-slate-400">
                رابط متجرك المباشر
              </p>
              <code
                dir="ltr"
                className="block truncate text-xs font-black text-emerald-700"
              >
                /store/{store.slug}
              </code>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={copyLink}
            >
              {copiedLink ? <Check size={14} /> : <Copy size={14} />}
              {copiedLink ? "تم النسخ" : "نسخ"}
            </Button>
            <Button size="sm" asChild>
              <Link href={`/store/${store.slug}`} target="_blank">
                <ExternalLink size={14} />
                معاينة
              </Link>
            </Button>
          </div>
        </div>

        {/* شريط التبويبات الأربع — الملف الشخصي أول تبويب */}
        <div className="mt-7 flex gap-1.5 overflow-x-auto border-b border-slate-200 pb-px">
          {(
            [
              ["profile", "الملف الشخصي", User],
              ["store", "إعدادات المتجر", Store],
              ["appearance", "التخصيص والمظهر", Palette],
              ["subscription", "الاشتراك والتوثيق", CreditCard],
            ] as const
          ).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`flex shrink-0 items-center gap-2 border-b-2 px-4 py-3 text-sm font-bold transition cursor-pointer ${
                tab === key
                  ? "border-emerald-600 text-emerald-700"
                  : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-700"
              }`}
            >
              <Icon size={17} />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {/* ============================================================
            1. تبويب إعدادات المتجر (شبكة عريضة من عمودين)
           ============================================================ */}
        {tab === "store" && (
          <form
            onSubmit={saveStoreSettings}
            className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-12 xl:items-start"
          >
            {/* العمود الأيمن: البيانات الأساسية والسوق */}
            <Card className="p-6 xl:col-span-7">
              <div className="flex items-center gap-2.5 border-b border-slate-100 pb-4">
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-emerald-50 text-emerald-600">
                  <Store size={18} />
                </span>
                <div>
                  <h2 className="text-base font-black text-slate-900">
                    البيانات الأساسية والسوق المستهدف
                  </h2>
                  <p className="text-xs text-slate-400">
                    الاسم، المجال، العملة، رقم الواتساب، ووصف متجرك للعملاء.
                  </p>
                </div>
              </div>

              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <label className="text-sm font-bold">
                  اسم المتجر
                  <input
                    required
                    value={storeName}
                    onChange={(e) => setStoreName(e.target.value)}
                    className="mt-2 h-11 w-full rounded-xl border border-slate-200 px-3 font-normal outline-emerald-500"
                  />
                </label>

                <label className="text-sm font-bold">
                  مجال المتجر
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 font-normal outline-emerald-500"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="text-sm font-bold">
                  الدولة / السوق المستهدف
                  <select
                    value="YE"
                    disabled
                    className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-slate-100 px-3 font-normal text-slate-600 cursor-not-allowed"
                  >
                    {countries.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.name_ar} (+{c.dial_code}) — {c.timezone}
                      </option>
                    ))}
                  </select>
                  <span className="mt-1 block text-[11px] font-normal text-slate-400">
                    الخدمة متاحة حالياً للسوق اليمني.
                  </span>
                </label>

                <label className="text-sm font-bold">
                  عملة المتجر
                  <select
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                    className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 font-normal outline-emerald-500"
                  >
                    {CURRENCIES.map((cur) => (
                      <option key={cur.code} value={cur.code}>
                        {cur.label}
                      </option>
                    ))}
                  </select>
                  {currency === "UNSPECIFIED" && (
                    <span className="mt-1 block text-[11px] font-normal text-slate-400">
                      سيظهر خيار العملة بجانب سعر كل منتج عند إضافته أو تعديله.
                    </span>
                  )}
                </label>

                <div className="text-sm font-bold sm:col-span-2">
                  <span className="mb-2 block">رقم واتساب المتجر</span>
                  <PhoneInput
                    dialCode={whatsappDialCode}
                    localNumber={whatsappLocal}
                    onDialCodeChange={setWhatsappDialCode}
                    onLocalNumberChange={setWhatsappLocal}
                    countries={countries}
                    required
                  />
                </div>

                <label className="text-sm font-bold sm:col-span-2">
                  وصف المتجر (اختياري)
                  <textarea
                    rows={4}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="نبذة قصيرة تظهر للعملاء في واجهة المتجر..."
                    className="mt-2 w-full rounded-xl border border-slate-200 p-3 font-normal outline-emerald-500"
                  />
                </label>
              </div>
            </Card>

            {/* العمود الأيسر: الموقع وساعات العمل + حسابات التواصل */}
            <div className="space-y-6 xl:col-span-5">
              <Card className="p-6">
                <div className="flex items-center gap-2.5 border-b border-slate-100 pb-4">
                  <span className="grid h-9 w-9 place-items-center rounded-xl bg-amber-50 text-amber-600">
                    <MapPin size={18} />
                  </span>
                  <div>
                    <h2 className="text-base font-black text-slate-900">
                      الموقع وساعات العمل
                    </h2>
                    <p className="text-xs text-slate-400">
                      تظهر في الغلاف وتذييل المتجر لزيادة ثقة العملاء.
                    </p>
                  </div>
                </div>

                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <label className="text-sm font-bold">
                    المدينة / المحافظة
                    <input
                      type="text"
                      maxLength={80}
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="مثال: صنعاء، عدن، المكلا..."
                      className="mt-2 h-11 w-full rounded-xl border border-slate-200 px-3 text-sm font-normal outline-emerald-500"
                    />
                  </label>

                  <label className="text-sm font-bold">
                    <span className="inline-flex items-center gap-1.5">
                      <Clock size={14} className="text-slate-400" />
                      ساعات العمل
                    </span>
                    <input
                      type="text"
                      maxLength={120}
                      value={workingHours}
                      onChange={(e) => setWorkingHours(e.target.value)}
                      placeholder="9:00 ص - 10:00 م"
                      className="mt-2 h-11 w-full rounded-xl border border-slate-200 px-3 text-sm font-normal outline-emerald-500"
                    />
                  </label>

                  <label className="text-sm font-bold sm:col-span-2">
                    العنوان التفصيلي
                    <input
                      type="text"
                      maxLength={180}
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="مثال: شارع حدة، جوار برج..."
                      className="mt-2 h-11 w-full rounded-xl border border-slate-200 px-3 text-sm font-normal outline-emerald-500"
                    />
                  </label>
                </div>
              </Card>

              <Card className="p-6">
                <div className="flex items-center gap-2.5 border-b border-slate-100 pb-4">
                  <span className="grid h-9 w-9 place-items-center rounded-xl bg-sky-50 text-sky-600">
                    <Share2 size={18} />
                  </span>
                  <div>
                    <h2 className="text-base font-black text-slate-900">
                      حسابات التواصل الاجتماعي
                    </h2>
                    <p className="text-xs text-slate-400">
                      أدخل الرابط الكامل أو اسم المستخدم (مثل @myshop).
                    </p>
                  </div>
                </div>

                <div className="mt-4 space-y-3.5">
                  <label className="block text-sm font-bold">
                    إنستغرام (Instagram)
                    <input
                      type="text"
                      dir="ltr"
                      value={instagramUrl}
                      onChange={(e) => setInstagramUrl(e.target.value)}
                      placeholder="@username أو الرابط"
                      className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 px-3 text-left text-sm font-normal outline-emerald-500"
                    />
                  </label>

                  <label className="block text-sm font-bold">
                    تيك توك (TikTok)
                    <input
                      type="text"
                      dir="ltr"
                      value={tiktokUrl}
                      onChange={(e) => setTiktokUrl(e.target.value)}
                      placeholder="@username أو الرابط"
                      className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 px-3 text-left text-sm font-normal outline-emerald-500"
                    />
                  </label>

                  <label className="block text-sm font-bold">
                    فيسبوك (Facebook)
                    <input
                      type="text"
                      dir="ltr"
                      value={facebookUrl}
                      onChange={(e) => setFacebookUrl(e.target.value)}
                      placeholder="اسم الصفحة أو الرابط"
                      className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 px-3 text-left text-sm font-normal outline-emerald-500"
                    />
                  </label>
                </div>
              </Card>

              {/* سياسة استقبال الطلبات */}
              <Card className="p-6">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 className="text-base font-black text-slate-900">
                      السماح بتكرار الطلب خلال 24 ساعة
                    </h2>
                    <p className="mt-1 text-xs leading-6 text-slate-500">
                      الوضع الافتراضي هو الإيقاف (طلب واحد فقط لكل عميل كل 24 ساعة، وتوجيهه للتواصل معك عبر واتساب إذا أراد إضافة أصناف إلى طلبه). فعّل هذا الخيار إذا كنت ترغب بالسماح للعميل بإرسال أكثر من طلب خلال 24 ساعة.
                    </p>
                  </div>
                  <label className="relative inline-flex shrink-0 cursor-pointer items-center mt-1">
                    <input
                      type="checkbox"
                      checked={allowRepeatOrders24h}
                      disabled={savingRepeatToggle}
                      onChange={(e) =>
                        void handleToggleRepeatOrders(e.target.checked)
                      }
                      className="peer sr-only"
                    />
                    <span className="h-6 w-11 rounded-full bg-slate-200 transition peer-checked:bg-emerald-600 peer-disabled:opacity-60 after:absolute after:top-0.5 after:right-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow-xs after:transition-all peer-checked:after:-translate-x-5" />
                  </label>
                </div>
                <p
                  className={`mt-3 rounded-xl px-3 py-2 text-xs font-bold ${
                    allowRepeatOrders24h
                      ? "bg-emerald-50 text-emerald-700"
                      : "bg-amber-50 text-amber-800"
                  }`}
                >
                  {allowRepeatOrders24h
                    ? "الحالة الحالية: مسموح للعميل بإرسال أكثر من طلب خلال 24 ساعة."
                    : "الحالة الحالية: طلب واحد فقط لكل عميل كل 24 ساعة (يُستثنى الطلب الملغى)."}
                </p>
              </Card>
            </div>

            {/* شريط الحفظ السفلي بعرض كامل */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-5 py-4 shadow-xs xl:col-span-12">
              <p className="text-xs text-slate-500">
                لتعديل الشعار، صورة الغلاف، اللون الرئيسي، أو شريط الإعلان انتقل إلى تبويب{" "}
                <button
                  type="button"
                  onClick={() => setTab("appearance")}
                  className="font-black text-emerald-700 hover:underline cursor-pointer"
                >
                  التخصيص والمظهر
                </button>
                .
              </p>
              <Button type="submit" disabled={savingStore} size="lg">
                {savingStore ? "جارٍ حفظ البيانات..." : "حفظ بيانات المتجر"}
              </Button>
            </div>
          </form>
        )}

        {/* ============================================================
            2. تبويب التخصيص والمظهر (أدوات التعديل يميناً + معاينة حية ثابتة يساراً)
           ============================================================ */}
        {tab === "appearance" && (
          <form
            onSubmit={saveAppearanceSettings}
            className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-12 xl:items-start"
          >
            {/* العمود الأيمن: أدوات التخصيص */}
            <div className="space-y-6 xl:col-span-7">
              {/* الشعار وصورة الغلاف */}
              <Card className="p-6">
                <div className="flex items-center gap-2.5 border-b border-slate-100 pb-4">
                  <span className="grid h-9 w-9 place-items-center rounded-xl bg-violet-50 text-violet-600">
                    <ImageIcon size={18} />
                  </span>
                  <div>
                    <h2 className="text-base font-black text-slate-900">
                      الشعار وصورة الغلاف
                    </h2>
                    <p className="text-xs text-slate-400">
                      ارفع شعار علامتك التجارية وصورة غلاف عريضة (الحد الأقصى 1 ميجابايت مع ضغط تلقائي).
                    </p>
                  </div>
                </div>

                <div className="mt-5 grid gap-4 md:grid-cols-2">
                  {/* شعار المتجر */}
                  <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-black text-slate-800">
                          شعار المتجر (Logo)
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-400">
                          مربّع · يدعم PNG شفاف
                        </p>
                      </div>
                      {activeLogoPreview && (
                        <button
                          type="button"
                          onClick={handleRemoveLogo}
                          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                        >
                          <Trash2 size={13} />
                          إزالة
                        </button>
                      )}
                    </div>

                    <div className="mt-3.5 flex items-center gap-3">
                      <div className="relative grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-2xl border border-slate-200 bg-white">
                        {activeLogoPreview ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={activeLogoPreview}
                            alt="شعار المتجر"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <span
                            className={`grid h-full w-full place-items-center text-xl font-black text-white ${activeTheme.avatarBg}`}
                          >
                            {storeInitial}
                          </span>
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 transition">
                          {preparingLogo ? (
                            <>
                              <Loader2
                                size={14}
                                className="animate-spin text-emerald-600"
                              />
                              جارٍ التجهيز...
                            </>
                          ) : (
                            <>
                              <Upload size={14} className="text-slate-500" />
                              {activeLogoPreview ? "تغيير الشعار" : "رفع شعار"}
                            </>
                          )}
                          <input
                            type="file"
                            accept="image/png,image/webp,image/jpeg"
                            onChange={handleLogoSelect}
                            disabled={preparingLogo || savingAppearance}
                            className="hidden"
                          />
                        </label>
                        {logoNote && (
                          <p className="mt-1.5 text-[11px] font-medium text-emerald-700">
                            {logoNote}
                          </p>
                        )}
                        {pendingLogoFile && (
                          <p className="mt-1 text-[10px] font-bold text-amber-600">
                            جاهز للحفظ — اضغط «حفظ التخصيص والمظهر».
                          </p>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* صورة الغلاف (ميزة احترافية) */}
                  <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="flex flex-wrap items-center gap-1.5 text-xs font-black text-slate-800">
                          <span>صورة الغلاف (Cover Banner)</span>
                          {!store.allowsCoverImage && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-black text-amber-700 ring-1 ring-amber-200/80">
                              <Lock size={10} />
                              ميزة احترافية
                            </span>
                          )}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-400">
                          عريضة (مثل 1600×500)
                        </p>
                      </div>
                      {store.allowsCoverImage && activeCoverPreview && (
                        <button
                          type="button"
                          onClick={handleRemoveCover}
                          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                        >
                          <Trash2 size={13} />
                          إزالة
                        </button>
                      )}
                    </div>

                    {store.allowsCoverImage ? (
                      <div className="mt-3.5 flex items-center gap-3">
                        <div className="relative grid h-16 w-24 shrink-0 place-items-center overflow-hidden rounded-xl border border-slate-200 bg-white">
                          {activeCoverPreview ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={activeCoverPreview}
                              alt="صورة غلاف المتجر"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div
                              className={`grid h-full w-full place-items-center text-white/80 ${activeTheme.heroBg}`}
                            >
                              <ImageIcon size={20} />
                            </div>
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 transition">
                            {preparingCover ? (
                              <>
                                <Loader2
                                  size={14}
                                  className="animate-spin text-emerald-600"
                                />
                                جارٍ التجهيز...
                              </>
                            ) : (
                              <>
                                <Upload size={14} className="text-slate-500" />
                                {activeCoverPreview ? "تغيير الغلاف" : "رفع غلاف"}
                              </>
                            )}
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp"
                              onChange={handleCoverSelect}
                              disabled={preparingCover || savingAppearance}
                              className="hidden"
                            />
                          </label>
                          {coverNote && (
                            <p className="mt-1.5 text-[11px] font-medium text-emerald-700">
                              {coverNote}
                            </p>
                          )}
                          {pendingCoverFile && (
                            <p className="mt-1 text-[10px] font-bold text-amber-600">
                              جاهز للحفظ — اضغط «حفظ التخصيص والمظهر».
                            </p>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white px-3.5 py-2.5 text-xs">
                        <span className="text-slate-600">
                          {store.coverUrl
                            ? "صورة غلافك السابقة محفوظة وتعود للظهور تلقائياً فور الترقية."
                            : "أضف صورة غلاف عريضة لإبراز هوية متجرك مع الباقة الاحترافية."}
                        </span>
                        <button
                          type="button"
                          onClick={() => setTab("subscription")}
                          className="shrink-0 font-black text-emerald-700 hover:underline cursor-pointer"
                        >
                          الترقية ←
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </Card>

              {/* اللون الرئيسي / الثيم (ميزة احترافية للألوان الإضافية) */}
              <Card className="p-6">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
                  <div className="flex items-center gap-2.5">
                    <span className="grid h-9 w-9 place-items-center rounded-xl bg-emerald-50 text-emerald-600">
                      <Palette size={18} />
                    </span>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-base font-black text-slate-900">
                          اللون الرئيسي لهوية المتجر (الثيم)
                        </h2>
                        {!store.allowsCustomTheme && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-black text-amber-700 ring-1 ring-amber-200/80">
                            <Lock size={10} />
                            الألوان الإضافية للباقة الاحترافية
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-400">
                        {store.allowsCustomTheme
                          ? "يُطبّق تلقائياً على الغلاف، الأزرار، الأسعار، السلة، وفاتورة الطلب الرقمية."
                          : "الباقة المجانية تستخدم اللون الزمردي الافتراضي، ويمكنك فتح الألوان الـ 6 بالترقية."}
                      </p>
                    </div>
                  </div>
                  {!store.allowsCustomTheme && (
                    <button
                      type="button"
                      onClick={() => setTab("subscription")}
                      className="text-xs font-black text-emerald-700 hover:underline cursor-pointer"
                    >
                      ترقية للباقة الاحترافية ←
                    </button>
                  )}
                </div>

                <div className="mt-5 grid grid-cols-3 gap-3 sm:grid-cols-6">
                  {STORE_THEME_LIST.map((palette) => {
                    const locked =
                      !store.allowsCustomTheme && palette.key !== "emerald";
                    const isSelected = store.allowsCustomTheme
                      ? themeColor === palette.key
                      : palette.key === "emerald";
                    return (
                      <button
                        key={palette.key}
                        type="button"
                        disabled={locked}
                        onClick={() => !locked && setThemeColor(palette.key)}
                        className={`relative flex flex-col items-center gap-2 rounded-2xl border px-2 py-3 text-xs font-bold transition ${
                          locked
                            ? "cursor-not-allowed border-slate-100 bg-slate-50/70 text-slate-400 opacity-70"
                            : isSelected
                            ? "cursor-pointer border-slate-900 bg-slate-50 text-slate-900 shadow-xs"
                            : "cursor-pointer border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50/60"
                        }`}
                      >
                        {locked && (
                          <Lock
                            size={11}
                            className="absolute top-2 left-2 text-slate-400"
                          />
                        )}
                        <span
                          className={`grid h-8 w-8 place-items-center rounded-full text-white shadow-xs transition ${
                            palette.swatch
                          } ${
                            isSelected
                              ? `ring-2 ring-offset-2 ${palette.swatchRing}`
                              : ""
                          }`}
                        >
                          {isSelected && <Check size={15} strokeWidth={3} />}
                        </span>
                        <span>{palette.label}</span>
                      </button>
                    );
                  })}
                </div>
              </Card>

              {/* شريط الإعلان العلوي */}
              {(() => {
                const startIso =
                  announcementMode === "scheduled"
                    ? fromDateTimeLocalInput(announcementStartsAt)
                    : null;
                const endIso =
                  announcementMode === "scheduled"
                    ? fromDateTimeLocalInput(announcementEndsAt)
                    : null;
                const annState = getAnnouncementState(
                  {
                    enabled: announcementEnabled,
                    text: announcementText,
                    startsAt: startIso,
                    endsAt: endIso,
                  },
                  settingsNowMs
                );

                const applyQuickDuration = (hours: number) => {
                  const now = Date.now();
                  setSettingsNowMs(now);
                  const baseMs =
                    startIso && new Date(startIso).getTime() > now
                      ? new Date(startIso).getTime()
                      : now;
                  const target = new Date(baseMs + hours * 3600 * 1000);
                  setAnnouncementMode("scheduled");
                  setAnnouncementEndsAt(
                    toDateTimeLocalInput(target.toISOString())
                  );
                };

                const formatShortDateTime = (ms: number | null) => {
                  if (!ms) return "";
                  try {
                    return new Intl.DateTimeFormat("ar-YE", {
                      month: "short",
                      day: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                      timeZone: store.timezone || "Asia/Aden",
                    }).format(new Date(ms));
                  } catch {
                    return new Date(ms).toLocaleString("ar");
                  }
                };

                return (
                  <Card className="p-6">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                      <div className="flex items-center gap-2.5">
                        <span className="grid h-9 w-9 place-items-center rounded-xl bg-amber-50 text-amber-600">
                          <Megaphone size={18} />
                        </span>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h2 className="text-base font-black text-slate-900">
                              شريط الإعلان العلوي
                            </h2>
                            {!store.allowsAnnouncementBar && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-black text-amber-700 ring-1 ring-amber-200/80">
                                <Lock size={10} />
                                ميزة احترافية
                              </span>
                            )}
                            {store.allowsAnnouncementBar && annState.status === "active" && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-black text-emerald-700">
                                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                                ظاهر الآن
                              </span>
                            )}
                            {store.allowsAnnouncementBar && annState.status === "scheduled" && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-black text-sky-700">
                                <CalendarClock size={11} />
                                مجدول
                              </span>
                            )}
                            {store.allowsAnnouncementBar && annState.status === "expired" && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-black text-amber-800">
                                <Clock size={11} />
                                منتهي تلقائياً
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-400">
                            شريط خفيف في أعلى المتجر لعرض عرض سريع أو تنبيه مهم للعملاء.
                          </p>
                        </div>
                      </div>

                      {store.allowsAnnouncementBar ? (
                        <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 transition">
                          <input
                            type="checkbox"
                            checked={announcementEnabled}
                            onChange={(e) =>
                              setAnnouncementEnabled(e.target.checked)
                            }
                            className="h-4 w-4 accent-emerald-600 cursor-pointer"
                          />
                          <span>{announcementEnabled ? "مُفعّل" : "مخفي"}</span>
                        </label>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setTab("subscription")}
                          className="text-xs font-black text-emerald-700 hover:underline cursor-pointer"
                        >
                          ترقية للباقة الاحترافية ←
                        </button>
                      )}
                    </div>

                    {!store.allowsAnnouncementBar ? (
                      <div className="mt-4 rounded-2xl border border-slate-200/80 bg-slate-50/70 px-4 py-3 text-xs leading-5 text-slate-600">
                        الشريط الإعلاني المجدول مع العدّاد التنازلي متاح للباقة الاحترافية.{" "}
                        {store.announcementText
                          ? "نص وجدولة إعلانك السابق محفوظان وسيعودان للعمل تلقائياً فور الترقية."
                          : "رقِّ متجرك لعرض إعلانات العروض والخصومات أعلى واجهة متجرك."}
                      </div>
                    ) : (
                    <div className="mt-4 space-y-4">
                      <div>
                        <input
                          type="text"
                          maxLength={160}
                          value={announcementText}
                          onChange={(e) => setAnnouncementText(e.target.value)}
                          placeholder="مثال: توصيل مجاني للطلبات فوق 15,000 ر.ي 🎉"
                          className="h-11 w-full rounded-xl border border-slate-200 px-3 text-sm outline-emerald-500"
                        />
                        <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-400">
                          <span>
                            اكتب عبارة مختصرة وجذّابة تظهر في أعلى واجهة المتجر.
                          </span>
                          <span>{announcementText.length} / 160</span>
                        </div>
                      </div>

                      {/* إعداد مدة الإعلان: دائم أو مؤقت / مجدول */}
                      {announcementEnabled && (
                        <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 space-y-3.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5 text-xs font-black text-slate-700">
                              <CalendarClock
                                size={15}
                                className="text-emerald-600"
                              />
                              مدة عرض الإعلان
                            </span>

                            <div className="inline-flex rounded-xl bg-white p-1 border border-slate-200 text-xs font-bold">
                              <button
                                type="button"
                                onClick={() => setAnnouncementMode("permanent")}
                                className={`rounded-lg px-3 py-1 transition cursor-pointer ${
                                  announcementMode === "permanent"
                                    ? "bg-emerald-600 text-white shadow-xs"
                                    : "text-slate-600 hover:text-slate-900"
                                }`}
                              >
                                دائم
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setAnnouncementMode("scheduled");
                                  if (!announcementEndsAt) {
                                    applyQuickDuration(24);
                                  }
                                }}
                                className={`rounded-lg px-3 py-1 transition cursor-pointer ${
                                  announcementMode === "scheduled"
                                    ? "bg-emerald-600 text-white shadow-xs"
                                    : "text-slate-600 hover:text-slate-900"
                                }`}
                              >
                                مؤقت / مجدول
                              </button>
                            </div>
                          </div>

                          {announcementMode === "scheduled" && (
                            <>
                              {/* أزرار مدة سريعة بضغطة واحدة */}
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[11px] font-bold text-slate-500 ml-1">
                                  مدة سريعة:
                                </span>
                                {(
                                  [
                                    [24, "24 ساعة"],
                                    [72, "3 أيام"],
                                    [168, "أسبوع"],
                                    [336, "أسبوعين"],
                                  ] as const
                                ).map(([hours, label]) => (
                                  <button
                                    key={hours}
                                    type="button"
                                    onClick={() => applyQuickDuration(hours)}
                                    className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700 transition cursor-pointer"
                                  >
                                    {label}
                                  </button>
                                ))}
                              </div>

                              {/* حقول تاريخ البداية والانتهاء */}
                              <div className="grid gap-3 sm:grid-cols-2">
                                <div>
                                  <div className="mb-1 flex items-center justify-between">
                                    <label className="text-[11px] font-black text-slate-700">
                                      تاريخ البداية{" "}
                                      <span className="font-medium text-slate-400">
                                        (اختياري — فوري إذا تُرك فارغاً)
                                      </span>
                                    </label>
                                    {announcementStartsAt && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setAnnouncementStartsAt("")
                                        }
                                        className="inline-flex items-center gap-0.5 text-[10px] font-bold text-slate-400 hover:text-rose-600 cursor-pointer"
                                      >
                                        <X size={11} /> مسح
                                      </button>
                                    )}
                                  </div>
                                  <input
                                    type="datetime-local"
                                    dir="ltr"
                                    value={announcementStartsAt}
                                    onChange={(e) =>
                                      setAnnouncementStartsAt(e.target.value)
                                    }
                                    className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-800 outline-emerald-500"
                                  />
                                </div>

                                <div>
                                  <label className="mb-1 block text-[11px] font-black text-slate-700">
                                    تاريخ ووقت الانتهاء{" "}
                                    <span className="text-rose-500">*</span>
                                  </label>
                                  <input
                                    type="datetime-local"
                                    dir="ltr"
                                    value={announcementEndsAt}
                                    onChange={(e) =>
                                      setAnnouncementEndsAt(e.target.value)
                                    }
                                    className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-800 outline-emerald-500"
                                  />
                                </div>
                              </div>

                              {/* خيار إظهار العدّاد التنازلي للعملاء */}
                              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200/80 bg-white px-3 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 transition">
                                <input
                                  type="checkbox"
                                  checked={announcementShowCountdown}
                                  onChange={(e) =>
                                    setAnnouncementShowCountdown(
                                      e.target.checked
                                    )
                                  }
                                  className="h-4 w-4 accent-emerald-600 cursor-pointer"
                                />
                                <Timer
                                  size={14}
                                  className="shrink-0 text-emerald-600"
                                />
                                <span>
                                  إظهار عدّاد تنازلي للوقت المتبقي داخل شريط
                                  الإعلان للعملاء
                                </span>
                              </label>

                              {/* ملخص حالة الجدولة */}
                              {annState.status === "scheduled" &&
                                annState.startsAtMs && (
                                  <p className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-[11px] font-bold text-sky-800">
                                    سيبدأ ظهور الإعلان تلقائياً في{" "}
                                    <b>
                                      {formatShortDateTime(annState.startsAtMs)}
                                    </b>
                                    {annState.endsAtMs
                                      ? ` وينتهي في ${formatShortDateTime(
                                          annState.endsAtMs
                                        )}.`
                                      : "."}
                                  </p>
                                )}

                              {annState.status === "active" &&
                                annState.endsAtMs &&
                                annState.remainingMs !== null && (
                                  <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-bold text-emerald-800">
                                    الإعلان نشط حالياً — يتبقى{" "}
                                    <b dir="ltr" className="font-mono">
                                      {formatAnnouncementCountdown(
                                        annState.remainingMs
                                      )}
                                    </b>{" "}
                                    وسيختفي تلقائياً في{" "}
                                    {formatShortDateTime(annState.endsAtMs)}.
                                  </p>
                                )}

                              {annState.status === "expired" && (
                                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-bold text-amber-900">
                                  <span>
                                    انتهى موعد هذا الإعلان تلقائياً ولا يظهر
                                    للعملاء حالياً.
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setAnnouncementStartsAt("");
                                      applyQuickDuration(24);
                                    }}
                                    className="rounded-lg bg-amber-600 px-2.5 py-1 text-[10px] font-black text-white hover:bg-amber-700 cursor-pointer"
                                  >
                                    تمديد 24 ساعة
                                  </button>
                                </div>
                              )}
                            </>
                          )}
                        </div>
                      )}
                    </div>
                    )}
                  </Card>
                );
              })()}
            </div>

            {/* العمود الأيسر الثابت: معاينة مباشرة حية لواجهة المتجر + زر الحفظ */}
            <div className="xl:col-span-5 xl:sticky xl:top-24">
              <Card className="overflow-hidden p-5">
                <div className="mb-3 flex items-center justify-between">
                  <p className="text-xs font-black text-slate-800">
                    معاينة فورية لواجهة متجرك
                  </p>
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold text-slate-600">
                    لون: {activeTheme.label}
                  </span>
                </div>

                {/* مجسّم مصغّر لواجهة المتجر */}
                <div className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 shadow-sm">
                  {store.allowsAnnouncementBar && announcementEnabled && announcementText.trim() && (
                    <div
                      className={`flex flex-wrap items-center justify-center gap-1.5 px-3 py-1.5 text-center text-[11px] font-bold text-white ${activeTheme.announcementBg}`}
                    >
                      <Megaphone size={11} className="shrink-0" />
                      <span className="truncate">{announcementText.trim()}</span>
                      {announcementMode === "scheduled" &&
                        announcementShowCountdown &&
                        announcementEndsAt &&
                        (() => {
                          const endIso =
                            fromDateTimeLocalInput(announcementEndsAt);
                          const endMs = endIso
                            ? new Date(endIso).getTime()
                            : NaN;
                          if (Number.isNaN(endMs) || endMs <= settingsNowMs) {
                            return null;
                          }
                          return (
                            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-black text-white">
                              <Timer size={10} />
                              <span dir="ltr" className="font-mono">
                                {formatAnnouncementCountdown(
                                  endMs - settingsNowMs
                                )}
                              </span>
                            </span>
                          );
                        })()}
                    </div>
                  )}

                  {/* الهيدر المصغّر */}
                  <div className="flex items-center justify-between border-b border-slate-100 bg-white px-3.5 py-2.5">
                    <div className="flex items-center gap-2 min-w-0">
                      {activeLogoPreview ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={activeLogoPreview}
                          alt="شعار المتجر"
                          className="h-7 w-7 rounded-lg object-cover ring-1 ring-slate-200"
                        />
                      ) : (
                        <span
                          className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg text-xs font-black text-white ${activeTheme.avatarBg}`}
                        >
                          {storeInitial}
                        </span>
                      )}
                      <div className="min-w-0">
                        <p className="truncate text-xs font-black text-slate-900">
                          {storeName.trim() || store.name}
                        </p>
                        <p className={`truncate text-[10px] font-bold ${activeTheme.categoryText}`}>
                          {category}
                        </p>
                      </div>
                    </div>
                    <span className="rounded-lg bg-slate-900 px-2 py-1 text-[10px] font-bold text-white">
                      السلة (2)
                    </span>
                  </div>

                  {/* الغلاف الترحيبي المصغّر */}
                  <div
                    className={`relative overflow-hidden px-4 py-6 text-white ${
                      activeCoverPreview ? "bg-slate-900" : activeTheme.heroBg
                    }`}
                  >
                    {activeCoverPreview ? (
                      <>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={activeCoverPreview}
                          alt="معاينة غلاف المتجر"
                          className="absolute inset-0 h-full w-full object-cover"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/55 to-slate-950/35" />
                        <div
                          className={`absolute inset-0 ${activeTheme.heroTintOverlay}`}
                        />
                      </>
                    ) : (
                      <>
                        <div
                          className={`pointer-events-none absolute -top-10 -left-10 h-28 w-28 rounded-full blur-2xl ${activeTheme.heroGlowA}`}
                        />
                        <div
                          className={`pointer-events-none absolute -bottom-10 -right-10 h-28 w-28 rounded-full blur-2xl ${activeTheme.heroGlowB}`}
                        />
                      </>
                    )}

                    <div className="relative z-10">
                      <div className="flex items-center gap-2.5">
                        {activeLogoPreview && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={activeLogoPreview}
                            alt="الشعار"
                            className="h-10 w-10 rounded-xl object-cover bg-white/95 p-0.5 ring-2 ring-white/40"
                          />
                        )}
                        <div className="min-w-0">
                          <p className="truncate text-sm font-black text-white">
                            {storeName.trim() || store.name}
                          </p>
                          <p className="mt-0.5 line-clamp-1 text-[11px] text-white/80">
                            {description.trim() ||
                              "تصفّح أحدث منتجاتنا المختارة بعناية"}
                          </p>
                        </div>
                      </div>

                      <div className="mt-3 flex items-center gap-2">
                        <span
                          className={`rounded-xl px-3 py-1.5 text-[11px] font-black shadow-xs ${activeTheme.heroPrimaryBtn}`}
                        >
                          تواصل عبر واتساب
                        </span>
                        <span className="rounded-xl border border-white/25 bg-white/10 px-2.5 py-1.5 text-[11px] font-bold text-white">
                          تتبع طلبك
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* بطاقة منتج مصغّرة لمعاينة تناسق الأسعار والأزرار */}
                  <div className="grid grid-cols-2 gap-2.5 p-3">
                    {["منتج مميز ١", "منتج مميز ٢"].map((title, i) => (
                      <div
                        key={title}
                        className="rounded-xl border border-slate-200/80 bg-white p-2.5"
                      >
                        <div className="flex h-14 items-start justify-between rounded-lg bg-slate-100 p-1.5">
                          {i === 0 && (
                            <span
                              className={`rounded-full px-1.5 py-0.5 text-[9px] font-black ${activeTheme.badgeNew}`}
                            >
                              جديد
                            </span>
                          )}
                        </div>
                        <p className="mt-2 truncate text-[11px] font-black text-slate-800">
                          {title}
                        </p>
                        <div className="mt-1.5 flex items-center justify-between gap-1">
                          <span
                            className={`text-[11px] font-black ${activeTheme.priceText}`}
                          >
                            12,500 ر.ي
                          </span>
                          <span
                            className={`rounded-lg px-2 py-0.5 text-[10px] font-black ${activeTheme.primaryBtn}`}
                          >
                            + أضف
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="mt-5 space-y-2.5">
                  <Button
                    type="submit"
                    className="w-full"
                    size="lg"
                    disabled={savingAppearance || preparingLogo || preparingCover}
                  >
                    {savingAppearance
                      ? "جارٍ حفظ التخصيص والمظهر..."
                      : "حفظ التخصيص والمظهر"}
                  </Button>
                  <Button variant="outline" className="w-full" asChild>
                    <Link href={`/store/${store.slug}`} target="_blank">
                      <ExternalLink size={15} />
                      فتح صفحة المتجر للمعاينة الكاملة
                    </Link>
                  </Button>
                </div>
              </Card>
            </div>
          </form>
        )}

        {/* ============================================================
            3. تبويب الاشتراك والتوثيق (عرض كامل + شبكتان متقابلتان)
           ============================================================ */}
        {tab === "subscription" && (
          <div className="mt-6 space-y-6">
            {/* بطاقة ملخص الاشتراك وحصة المنتجات بعرض كامل مقسّمة لعمودين */}
            <Card className="p-6">
              <div className="grid gap-6 lg:grid-cols-[1.05fr_1fr] lg:items-center">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <p className="text-xs font-bold text-slate-400">
                      اشتراكك الحالي
                    </p>
                    <h2 className="mt-1 text-2xl font-black text-slate-900">
                      {store.isTrialActive
                        ? "تجربة الباقة الاحترافية (مجانية)"
                        : store.isTrialExpired
                        ? "الباقة المجانية"
                        : store.planName}
                    </h2>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-block rounded-full px-3 py-1 text-xs font-bold ${
                          store.isExpired
                            ? "bg-rose-50 text-rose-700"
                            : store.isTrialActive
                            ? "bg-sky-50 text-sky-700"
                            : store.isTrialExpired
                            ? "bg-slate-100 text-slate-700"
                            : "bg-emerald-50 text-emerald-700"
                        }`}
                      >
                        {store.isExpired
                          ? "منتهي — يلزم التجديد"
                          : store.isTrialActive && store.trialDaysRemaining !== null
                          ? `تجربة نشطة · متبقي ${store.trialDaysRemaining} ${
                              store.trialDaysRemaining === 1
                                ? "يوم"
                                : store.trialDaysRemaining <= 10
                                ? "أيام"
                                : "يوماً"
                            }`
                          : store.isTrialExpired
                          ? "انتهت فترة التجربة"
                          : "نشط"}
                      </span>
                      {store.isFeaturedActive && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-xs font-black text-sky-700">
                          <BadgeCheck size={14} />
                          متجر موثّق
                        </span>
                      )}
                      {store.subscriptionExpiresAt && !store.isTrialExpired && (
                        <span className="text-xs text-slate-500">
                          {store.isTrialActive ? "تنتهي التجربة:" : "تاريخ الانتهاء:"}{" "}
                          {new Date(
                            store.subscriptionExpiresAt
                          ).toLocaleDateString("ar-YE")}
                        </span>
                      )}
                    </div>
                  </div>

                  {(!store.isPaidProActive || store.isExpired) && (
                    <Button
                      onClick={() =>
                        setPaymentRequest({
                          kind: "plan_upgrade",
                          isRenewal: store.isExpired,
                          currentPlanCode: store.planCode,
                          currentSubscriptionStatus: store.subscriptionStatus,
                          currentSubscriptionExpiresAt:
                            store.subscriptionExpiresAt,
                          amountSar: proPlanPriceSar,
                          freeMaxProducts: freePlanMaxProducts,
                          proMaxProducts: proPlanMaxProducts,
                          extraSlotSize: proExtraSlotSize,
                          extraSlotPriceSar: proExtraSlotPriceSar,
                        })
                      }
                    >
                      <Sparkles size={16} />
                      {store.isExpired
                        ? "تجديد أو ترقية الاشتراك"
                        : store.isBasicActive
                        ? `ترقية للاحترافية (${proPlanPriceSar} ر.س)`
                        : "ترقية الباقة الآن"}
                    </Button>
                  )}
                </div>

                <div className="rounded-2xl border border-slate-100 bg-slate-50/70 p-4">
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-bold text-slate-700">
                      استهلاك حصة المنتجات
                    </span>
                    <span className="font-black text-emerald-600">
                      {productCount} / {store.effectiveProductLimit} منتج
                    </span>
                  </div>
                  <div className="mt-2.5 h-2.5 rounded-full bg-slate-200/70">
                    <div
                      className={`h-full rounded-full ${
                        progressPct >= 90 ? "bg-amber-500" : "bg-emerald-500"
                      }`}
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                  <p className="mt-2.5 text-xs leading-5 text-slate-500">
                    {store.isTrialActive
                      ? `أنت تستمتع حالياً بكامل مزايا الباقة الاحترافية مجاناً (حتى ${proPlanMaxProducts} منتجاً). عند الاشتراك المبكر تُضاف السنة المدفوعة فوق أيام تجربتك المتبقية!`
                      : store.isBasicActive
                      ? `أنت مشترك في الباقة الأساسية (حتى ${store.effectiveProductLimit} منتجاً + ألوان المتجر والغلاف وخصومات المنتجات). يمكنك الترقية للاحترافية في أي وقت مع ترحيل الأيام المتبقية تلقائياً.`
                      : !store.isProActive
                      ? `الباقة المجانية تتيح حتى ${freePlanMaxProducts} منتجات ظاهرة، ويمكنك الترقية للباقة الأساسية أو الاحترافية لفتح منتجات أكثر ومزايا المظهر والتسويق.`
                      : store.isExpired
                      ? `انتهى اشتراكك: تبقى أول ${store.effectiveProductLimit} منتجاً ظاهرة للعملاء فقط، وتتجمّد الحزم الإضافية وتُعطّل عمليات الإضافة والتعديل والحذف حتى التجديد.`
                      : `تشمل الباقة ${proPlanMaxProducts} منتجاً أساسياً${
                          store.extraProductSlots > 0
                            ? ` + ${store.extraProductSlots} منتجاً إضافياً (دائمة ما دام اشتراكك نشطاً)`
                            : ""
                        }.`}
                  </p>
                </div>
              </div>
            </Card>

            {/* بطاقة أكواد وبطاقات الهدايا / الخصم الموحّدة */}
            <GiftCodeRedeemCard
              storeId={store.id}
              canUseExtraSlots={canBuyExtraSlots}
              canRequestFeatured={canRequestFeatured}
              onRedeemed={async () => {
                await refreshStore();
                const db = createClient();
                const { data: addonsData } = await db
                  .from("store_product_addons")
                  .select("id, slots_added, price_sar, status, created_at")
                  .eq("store_id", store.id)
                  .order("created_at", { ascending: false })
                  .limit(20);
                if (addonsData) setAddons(addonsData as ProductAddonRow[]);
              }}
              onOpenDepositWithCode={(kind: DepositRequestKind, code: string) => {
                setPendingGiftCode(code);
                if (kind === "store_featured") {
                  setPaymentRequest({
                    kind: "store_featured",
                    period: featuredPeriod,
                    days: selectedFeaturedDays,
                    amountSar: selectedFeaturedPrice,
                  });
                } else if (kind === "extra_slots") {
                  setPaymentRequest({
                    kind: "extra_slots",
                    bundles,
                    slotsAdded: bundles * store.extraSlotSize,
                    amountSar: bundles * proExtraSlotPriceSar,
                  });
                } else {
                  setPaymentRequest({
                    kind: "plan_upgrade",
                    isRenewal: store.isExpired,
                    currentPlanCode: store.planCode,
                    currentSubscriptionStatus: store.subscriptionStatus,
                    currentSubscriptionExpiresAt: store.subscriptionExpiresAt,
                    amountSar: proPlanPriceSar,
                    freeMaxProducts: freePlanMaxProducts,
                    proMaxProducts: proPlanMaxProducts,
                    extraSlotSize: proExtraSlotSize,
                    extraSlotPriceSar: proExtraSlotPriceSar,
                  });
                }
              }}
            />

            {/* شبكة غير متماثلة: العمود الأيمن للخدمات التفاعلية + العمود الأيسر ثابت للسجلات */}
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 xl:items-start">
              {/* العمود الأيمن (7 أعمدة): التوثيق + زيادة حصة المنتجات (أو مزايا الترقية) */}
              <div className="space-y-6 xl:col-span-7">
                {/* بطاقة توثيق وتمييز المتجر */}
                <Card className="p-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-sky-50 text-sky-600">
                        <BadgeCheck size={22} />
                      </span>
                      <div>
                        <h3 className="text-lg font-black text-slate-900">
                          توثيق وتمييز المتجر
                        </h3>
                        <p className="mt-1 text-xs leading-5 text-slate-500">
                          احصل على <b>شارة «متجر موثّق ✓»</b> داخل صفحة متجرك، واعرض متجرك
                          ضمن المتاجر الموثّقة بالصفحة الرئيسية لمنصة سلتك.
                        </p>
                      </div>
                    </div>

                    {store.isFeaturedActive ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-xs font-black text-sky-700">
                        <BadgeCheck size={14} />
                        متجر موثّق
                      </span>
                    ) : (
                      <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-500">
                        غير موثّق
                      </span>
                    )}
                  </div>

                  {store.isFeaturedActive && (
                    <div className="mt-4 rounded-2xl border border-sky-100 bg-sky-50/70 px-4 py-3 text-xs font-bold text-sky-900">
                      {store.featuredUntil ? (
                        <>
                          متجرك موثّق ومميز حالياً حتى تاريخ{" "}
                          <b>
                            {new Date(store.featuredUntil).toLocaleDateString(
                              "ar-YE",
                              {
                                year: "numeric",
                                month: "long",
                                day: "numeric",
                              }
                            )}
                          </b>
                          . يمكنك التمديد المبكر في أي وقت وستُضاف المدة الجديدة تلقائياً.
                        </>
                      ) : (
                        "متجرك موثّق ومميز حالياً بشكل مفتوح من قِبل إدارة المنصة."
                      )}
                    </div>
                  )}

                  {/* قائمة مدمجة وأنيقة لشروط أهلية التوثيق (صف واحد لكل شرط) */}
                  {!canRequestFeatured ? (
                    <div className="mt-4 overflow-hidden rounded-2xl border border-slate-200 bg-slate-50/70">
                      <div className="flex items-center justify-between border-b border-slate-200/80 bg-white px-4 py-2.5">
                        <span className="flex items-center gap-1.5 text-xs font-black text-slate-800">
                          <Lock size={13} className="text-amber-600" />
                          شروط الأهلية للتوثيق
                        </span>
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-black text-slate-700">
                          {passedChecksCount} / {totalChecksCount} مكتمل
                        </span>
                      </div>

                      <div className="divide-y divide-slate-200/60">
                        {verificationEligibility.checks.map((item) => (
                          <div
                            key={item.id}
                            className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              {item.passed ? (
                                <CheckCircle2
                                  size={14}
                                  className="shrink-0 text-emerald-600"
                                />
                              ) : (
                                <Clock
                                  size={14}
                                  className="shrink-0 text-amber-500"
                                />
                              )}
                              <span
                                className={`font-bold ${
                                  item.passed
                                    ? "text-emerald-900"
                                    : "text-slate-700"
                                }`}
                              >
                                {item.label}
                              </span>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <span
                                className={`rounded-lg px-2 py-0.5 text-[11px] font-black ${
                                  item.passed
                                    ? "bg-emerald-50 text-emerald-700"
                                    : "bg-white text-slate-700 ring-1 ring-slate-200/80"
                                }`}
                              >
                                {item.counter}
                              </span>

                              {!item.passed &&
                                item.actionLabel &&
                                (item.actionHref ? (
                                  <Link
                                    href={item.actionHref}
                                    className="text-[11px] font-black text-emerald-700 hover:underline"
                                  >
                                    {item.actionLabel}
                                  </Link>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (item.actionTab === "upgrade") {
                                        setPaymentRequest({
                                          kind: "plan_upgrade",
                                          isRenewal: store.isExpired,
                                          amountSar: proPlanPriceSar,
                                          freeMaxProducts: freePlanMaxProducts,
                                          proMaxProducts: proPlanMaxProducts,
                                          extraSlotSize: proExtraSlotSize,
                                          extraSlotPriceSar: proExtraSlotPriceSar,
                                        });
                                      } else if (item.actionTab) {
                                        setTab(item.actionTab);
                                      }
                                    }}
                                    className="text-[11px] font-black text-emerald-700 hover:underline cursor-pointer"
                                  >
                                    {item.actionLabel}
                                  </button>
                                ))}
                            </div>
                          </div>
                        ))}
                      </div>

                      {featuredPricing.require_complete_profile &&
                        verificationEligibility.missingProfileFields.length > 0 && (
                          <div className="border-t border-amber-200/70 bg-amber-50/60 px-4 py-2 text-[11px] font-bold text-amber-900">
                            الناقص في بيانات المتجر:{" "}
                            {verificationEligibility.missingProfileFields
                              .map((f) => f.label)
                              .join("، ")}
                          </div>
                        )}
                    </div>
                  ) : (
                    <>
                      <div className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/60 px-3.5 py-2 text-xs font-black text-emerald-800">
                        <CheckCircle2
                          size={15}
                          className="shrink-0 text-emerald-600"
                        />
                        <span>
                          متجرك مؤهّل للتوثيق ({totalChecksCount} /{" "}
                          {totalChecksCount}) — اختر المدة وتابع للدفع.
                        </span>
                      </div>

                      <div className="mt-4 grid gap-3 sm:grid-cols-2">
                        <button
                          type="button"
                          onClick={() => setFeaturedPeriod("monthly")}
                          className={`rounded-2xl border-2 p-4 text-right transition cursor-pointer ${
                            featuredPeriod === "monthly"
                              ? "border-sky-500 bg-sky-50/50"
                              : "border-slate-200 bg-white hover:border-slate-300"
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-sm font-black text-slate-900">
                              توثيق شهري
                            </span>
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600">
                              {featuredPricing.monthly_days} يوماً
                            </span>
                          </div>
                          <p className="mt-2 text-2xl font-black text-sky-700">
                            {featuredPricing.monthly_price_sar} ر.س
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            الدفع بالريال السعودي
                          </p>
                        </button>

                        <button
                          type="button"
                          onClick={() => setFeaturedPeriod("yearly")}
                          className={`relative rounded-2xl border-2 p-4 text-right transition cursor-pointer ${
                            featuredPeriod === "yearly"
                              ? "border-emerald-500 bg-emerald-50/50"
                              : "border-slate-200 bg-white hover:border-slate-300"
                          }`}
                        >
                          <span className="absolute -top-2.5 left-3 rounded-full bg-emerald-600 px-2.5 py-0.5 text-[10px] font-black text-white">
                            الأوفر
                          </span>
                          <div className="flex items-center justify-between">
                            <span className="text-sm font-black text-slate-900">
                              توثيق سنوي
                            </span>
                            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                              {featuredPricing.yearly_days} يوماً
                            </span>
                          </div>
                          <p className="mt-2 text-2xl font-black text-emerald-700">
                            {featuredPricing.yearly_price_sar} ر.س
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            الدفع بالريال السعودي
                          </p>
                        </button>
                      </div>

                      <Button
                        type="button"
                        className="mt-4 w-full"
                        size="lg"
                        onClick={() =>
                          setPaymentRequest({
                            kind: "store_featured",
                            period: featuredPeriod,
                            days: selectedFeaturedDays,
                            amountSar: selectedFeaturedPrice,
                          })
                        }
                      >
                        <BadgeCheck size={17} />
                        <span>
                          متابعة للدفع والتوثيق ({selectedFeaturedPrice} ر.س)
                        </span>
                        <ArrowLeft size={16} />
                      </Button>
                    </>
                  )}
                </Card>

                {/* بطاقة زيادة حصة المنتجات (أو مزايا الباقة الاحترافية) بحجمها الطبيعي */}
                {canBuyExtraSlots ? (
                  <Card className="p-6">
                    <div className="flex items-start gap-3">
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-emerald-50 text-emerald-600">
                        <PackagePlus size={22} />
                      </span>
                      <div>
                        <h3 className="text-lg font-black text-slate-900">
                          زيادة حصة المنتجات
                        </h3>
                        <p className="mt-1 text-xs leading-5 text-slate-500">
                          أضف {store.extraSlotSize} منتجات إضافية مقابل{" "}
                          <b>{store.extraSlotPriceSar} ر.س</b> لمرة واحدة — تبقى مفعّلة مع كل تجديد سنوي.
                        </p>
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-100 bg-slate-50/80 p-4">
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => setBundles((b) => Math.max(1, b - 1))}
                          className="grid h-10 w-10 place-items-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 cursor-pointer"
                          aria-label="إنقاص حزمة"
                        >
                          <Minus size={16} />
                        </button>
                        <div className="min-w-24 text-center">
                          <p className="text-xl font-black text-emerald-700">
                            +{bundles * store.extraSlotSize} منتج
                          </p>
                          <p className="text-[11px] font-bold text-slate-400">
                            ({bundles} {bundles === 1 ? "حزمة" : "حزم"})
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setBundles((b) => Math.min(20, b + 1))}
                          className="grid h-10 w-10 place-items-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 cursor-pointer"
                          aria-label="زيادة حزمة"
                        >
                          <Plus size={16} />
                        </button>
                      </div>

                      <div className="text-left">
                        <p className="text-2xl font-black text-slate-900">
                          {bundles * store.extraSlotPriceSar} ر.س
                        </p>
                        <p className="text-[11px] font-bold text-slate-500">
                          الحد بعد الإضافة:{" "}
                          <b className="text-slate-700">
                            {store.effectiveProductLimit +
                              bundles * store.extraSlotSize}{" "}
                            منتجاً
                          </b>
                        </p>
                      </div>
                    </div>

                    <Button
                      type="button"
                      className="mt-4 w-full"
                      size="lg"
                      onClick={() =>
                        setPaymentRequest({
                          kind: "extra_slots",
                          bundles,
                          slotsAdded: bundles * store.extraSlotSize,
                          amountSar: bundles * store.extraSlotPriceSar,
                        })
                      }
                    >
                      <PackagePlus size={17} />
                      <span>
                        متابعة للدفع وإضافة +{bundles * store.extraSlotSize} منتج (
                        {bundles * store.extraSlotPriceSar} ر.س)
                      </span>
                      <ArrowLeft size={16} />
                    </Button>
                  </Card>
                ) : (
                  <Card className="p-6">
                    <div className="flex items-start gap-3">
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-emerald-50 text-emerald-600">
                        <Sparkles size={20} />
                      </span>
                      <div>
                        <h3 className="text-lg font-black text-slate-900">
                          مزايا الباقة الاحترافية السنوية
                        </h3>
                        <p className="mt-1 text-xs leading-5 text-slate-500">
                          وسّع متجرك واحصل على طاقة استيعابية أكبر وأدوات نمو إضافية.
                        </p>
                      </div>
                    </div>

                    <ul className="mt-4 space-y-2 text-sm text-slate-600">
                      <li className="flex items-center gap-2">
                        <CheckCircle2
                          size={16}
                          className="shrink-0 text-emerald-500"
                        />
                        <span>
                          حتى {proPlanMaxProducts} منتجاً أساسياً بدلاً من{" "}
                          {freePlanMaxProducts} منتجاً
                        </span>
                      </li>
                      <li className="flex items-center gap-2">
                        <CheckCircle2
                          size={16}
                          className="shrink-0 text-emerald-500"
                        />
                        <span>
                          إمكانية شراء حزم إضافية (+{proExtraSlotSize} منتجات مقابل{" "}
                          {proExtraSlotPriceSar} ر.س لمرة واحدة)
                        </span>
                      </li>
                      <li className="flex items-center gap-2">
                        <CheckCircle2
                          size={16}
                          className="shrink-0 text-emerald-500"
                        />
                        <span>
                          أهلية طلب توثيق وتمييز المتجر بشارة «متجر موثّق ✓»
                        </span>
                      </li>
                    </ul>

                    <Button
                      type="button"
                      className="mt-5 w-full"
                      size="lg"
                      onClick={() =>
                        setPaymentRequest({
                          kind: "plan_upgrade",
                          isRenewal: store.isExpired,
                          currentPlanCode: store.planCode,
                          currentSubscriptionStatus: store.subscriptionStatus,
                          currentSubscriptionExpiresAt:
                            store.subscriptionExpiresAt,
                          amountSar: proPlanPriceSar,
                          freeMaxProducts: freePlanMaxProducts,
                          proMaxProducts: proPlanMaxProducts,
                          extraSlotSize: proExtraSlotSize,
                          extraSlotPriceSar: proExtraSlotPriceSar,
                        })
                      }
                    >
                      <Sparkles size={16} />
                      <span>
                        {store.isExpired
                          ? "متابعة لتجديد الباقة الاحترافية"
                          : "متابعة للترقية للباقة الاحترافية"}
                      </span>
                      <ArrowLeft size={16} />
                    </Button>
                  </Card>
                )}
              </div>

              {/* العمود الأيسر الثابت (5 أعمدة): سجل الإيداعات + حزم المنتجات الإضافية فوق بعض */}
              <div className="space-y-6 xl:col-span-5 xl:sticky xl:top-24">
                <Card className="p-5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-black text-slate-900">
                      سجل طلبات الترقية والإيداع
                    </h3>
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-600">
                      {deposits.length}
                    </span>
                  </div>

                  {deposits.length === 0 ? (
                    <p className="mt-4 rounded-xl bg-slate-50 px-4 py-6 text-center text-xs font-bold text-slate-400">
                      لا توجد طلبات مسجّلة حتى الآن.
                    </p>
                  ) : (
                    <div className="mt-3.5 max-h-[340px] space-y-2 overflow-y-auto pl-1">
                      {deposits.map((d) => (
                        <div
                          key={d.id}
                          className="flex items-start justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/50 p-3 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-bold text-slate-800">
                              {d.request_type === "extra_slots"
                                ? `زيادة +${d.requested_extra_slots} منتج`
                                : d.request_type === "store_featured"
                                ? `توثيق المتجر (${
                                    d.featured_period === "yearly"
                                      ? "سنوي"
                                      : "شهري"
                                  }${
                                    d.requested_featured_days
                                      ? ` · ${d.requested_featured_days} يوماً`
                                      : ""
                                  })`
                                : "الباقة الاحترافية السنوية"}
                            </p>
                            <p className="mt-0.5 text-[11px] text-slate-400">
                              {new Date(d.created_at).toLocaleDateString(
                                "ar-YE"
                              )}{" "}
                              · {d.amount} ر.س
                              {d.payment_method === "whatsapp_request" && (
                                <span className="mr-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                                  واتساب
                                </span>
                              )}
                              {d.gift_code && (d.discount_amount ?? 0) > 0 && (
                                <span className="mr-1 font-bold text-amber-700">
                                  (خصم {d.discount_amount} ر.س بكود{" "}
                                  <span dir="ltr" className="font-mono">
                                    {d.gift_code}
                                  </span>
                                  )
                                </span>
                              )}
                            </p>
                            {d.transfer_reference && (
                              <p className="mt-0.5 text-[11px] text-slate-500">
                                المرجع:{" "}
                                <span
                                  dir="ltr"
                                  className="font-mono font-bold text-slate-700"
                                >
                                  {d.transfer_reference}
                                </span>
                              </p>
                            )}
                            {d.note && (
                              <p className="mt-1 text-[11px] text-slate-500">
                                ملاحظة: {d.note}
                              </p>
                            )}
                          </div>
                          <span
                            className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                              d.status === "approved"
                                ? "bg-emerald-50 text-emerald-700"
                                : d.status === "rejected"
                                ? "bg-rose-50 text-rose-700"
                                : "bg-amber-50 text-amber-700"
                            }`}
                          >
                            {d.status === "approved"
                              ? "معتمد"
                              : d.status === "rejected"
                              ? "مرفوض"
                              : "قيد المراجعة"}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>

                <Card className="p-5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-black text-slate-900">
                      حزم المنتجات الإضافية
                    </h3>
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-600">
                      {addons.length}
                    </span>
                  </div>

                  {addons.length === 0 ? (
                    <p className="mt-4 rounded-xl bg-slate-50 px-4 py-5 text-center text-xs font-bold text-slate-400">
                      لم تقم بشراء حزم منتجات إضافية بعد.
                    </p>
                  ) : (
                    <div className="mt-3.5 max-h-[260px] space-y-2 overflow-y-auto pl-1">
                      {addons.map((a) => (
                        <div
                          key={a.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/50 p-3 text-xs"
                        >
                          <div>
                            <p className="font-bold text-slate-800">
                              +{a.slots_added} منتج إضافي
                            </p>
                            <p className="mt-0.5 text-[11px] text-slate-400">
                              {new Date(a.created_at).toLocaleDateString(
                                "ar-YE"
                              )}{" "}
                              · {a.price_sar} ر.س
                            </p>
                          </div>
                          <span
                            className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                              a.status === "active" && store.isExpired
                                ? "bg-amber-50 text-amber-700"
                                : a.status === "active"
                                ? "bg-emerald-50 text-emerald-700"
                                : "bg-slate-100 text-slate-500"
                            }`}
                          >
                            {a.status === "active" && store.isExpired
                              ? "مجمّدة لحين التجديد"
                              : a.status === "active"
                              ? "مفعّلة"
                              : a.status === "expired"
                              ? "منتهية"
                              : "ملغاة"}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              </div>
            </div>
          </div>
        )}

        {/* ============================================================
            4. تبويب الملف الشخصي (عمودان متوازنان)
           ============================================================ */}
        {tab === "profile" && (
          <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
            <Card className="p-6 lg:col-span-7">
              <div className="flex items-center gap-2.5 border-b border-slate-100 pb-4">
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-slate-100 text-slate-700">
                  <User size={18} />
                </span>
                <div>
                  <h2 className="text-base font-black text-slate-900">
                    بيانات الحساب الشخصي
                  </h2>
                  <p className="text-xs text-slate-400">
                    البيانات المرتبطة بتسجيل دخولك وإدارة متجرك.
                  </p>
                </div>
              </div>

              <form onSubmit={saveProfile} className="mt-5 space-y-4">
                <label className="block text-sm font-bold">
                  الاسم الكامل
                  <input
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="mt-2 h-11 w-full rounded-xl border border-slate-200 px-3 font-normal outline-emerald-500"
                  />
                </label>

                <label className="block text-sm font-bold">
                  البريد الإلكتروني
                  <input
                    disabled
                    value={user.email}
                    dir="ltr"
                    className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-left font-normal text-slate-400"
                  />
                  <span className="mt-1 block text-xs font-normal text-slate-400">
                    لا يمكن تعديل البريد الإلكتروني المرتبط بالحساب من هنا.
                  </span>
                </label>

                <div className="pt-2">
                  <Button type="submit" disabled={savingProfile}>
                    {savingProfile ? "جارٍ الحفظ..." : "حفظ التعديلات"}
                  </Button>
                </div>
              </form>
            </Card>

            <Card className="p-6 lg:col-span-5">
              <div className="flex items-center gap-3">
                {activeLogoPreview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={activeLogoPreview}
                    alt={store.name}
                    className="h-14 w-14 rounded-2xl object-cover ring-1 ring-slate-200"
                  />
                ) : (
                  <span
                    className={`grid h-14 w-14 shrink-0 place-items-center rounded-2xl text-xl font-black text-white ${activeTheme.avatarBg}`}
                  >
                    {storeInitial}
                  </span>
                )}
                <div className="min-w-0">
                  <p className="truncate text-base font-black text-slate-900">
                    {store.name}
                  </p>
                  <p className="text-xs font-bold text-slate-500">
                    {store.category} · {store.planName}
                  </p>
                </div>
              </div>

              <div className="mt-5 space-y-2.5 border-t border-slate-100 pt-4 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">حالة المتجر</span>
                  <span className="font-black text-emerald-700">
                    {store.status === "active"
                      ? "نشط ومفتوح"
                      : store.status === "suspended"
                      ? "موقوف مؤقتاً"
                      : "غير نشط"}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">حالة التوثيق</span>
                  <span className="font-black text-slate-800">
                    {store.isFeaturedActive ? "متجر موثّق ✓" : "غير موثّق"}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">اللون الرئيسي</span>
                  <span className="inline-flex items-center gap-1.5 font-black text-slate-800">
                    <span
                      className={`h-3 w-3 rounded-full ${activeTheme.swatch}`}
                    />
                    {activeTheme.label}
                  </span>
                </div>
              </div>

              <div className="mt-5 grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setTab("store")}
                >
                  <Store size={14} />
                  بيانات المتجر
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setTab("appearance")}
                >
                  <Palette size={14} />
                  تخصيص المظهر
                </Button>
              </div>
            </Card>
          </div>
        )}
      </div>

      <UnifiedDepositModal
        request={paymentRequest}
        initialGiftCode={pendingGiftCode}
        onClose={() => {
          setPaymentRequest(null);
          setPendingGiftCode("");
        }}
        userId={user.id}
        storeId={store.id}
        storeName={store.name}
        defaultSenderName={user.fullName}
        defaultSenderPhone={store.whatsapp}
        onSuccess={(created) => {
          setDeposits((prev) => [created, ...prev]);
          setPendingGiftCode("");
          toast.success(
            created.payment_method === "whatsapp_request"
              ? "تم استلام طلبك بنجاح؛ يمكنك إتمام الدفع الآن عبر واتساب المنصة."
              : "تم إرسال سند الإيداع بنجاح، وستتم مراجعته والرد خلال 24 ساعة كحد أقصى."
          );
        }}
        onGiftRedeemed={async () => {
          await refreshStore();
          const db = createClient();
          const { data: addonsData } = await db
            .from("store_product_addons")
            .select("id, slots_added, price_sar, status, created_at")
            .eq("store_id", store.id)
            .order("created_at", { ascending: false })
            .limit(20);
          if (addonsData) setAddons(addonsData as ProductAddonRow[]);
        }}
      />
    </AppShell>
  );
}

export default function SettingsPage() {
  return (
    <Suspense fallback={null}>
      <SettingsContent />
    </Suspense>
  );
}
