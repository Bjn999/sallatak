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
  UpgradePlanModal,
  type SubmittedDeposit,
} from "@/components/dashboard/UpgradePlanModal";
import { PaymentAccountsBox } from "@/components/dashboard/PaymentAccountsBox";
import {
  BadgeCheck,
  Check,
  Clock,
  Copy,
  CreditCard,
  Image as ImageIcon,
  Loader2,
  Lock,
  MapPin,
  Megaphone,
  Minus,
  Palette,
  Plus,
  Share2,
  Sparkles,
  Store,
  Trash2,
  Upload,
  User,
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
  BANK_RECEIPTS_BUCKET,
  extractStoragePathFromPublicUrl,
  formatFileSize,
  MAX_UPLOAD_BYTES,
  prepareDepositReceiptFile,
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
  normalizeSocialUrl,
  parseFeaturedPricing,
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

type TabKey = "profile" | "store" | "subscription";

function SettingsContent() {
  const searchParams = useSearchParams();
  const { user, store, refreshStore } = useMerchantStore();
  const toast = useToast();

  const initialTab = (() => {
    const t = searchParams.get("tab");
    if (t === "subscription" || t === "profile" || t === "store") return t;
    return "profile";
  })();

  const [tab, setTab] = useState<TabKey>(initialTab);
  const [upgradeModalOpen, setUpgradeModalOpen] = useState(
    () => searchParams.get("upgrade") === "1"
  );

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
  const [workingHours, setWorkingHours] = useState(store.workingHours);
  const [city, setCity] = useState(store.city);
  const [address, setAddress] = useState(store.address);
  const [instagramUrl, setInstagramUrl] = useState(store.instagramUrl);
  const [tiktokUrl, setTiktokUrl] = useState(store.tiktokUrl);
  const [facebookUrl, setFacebookUrl] = useState(store.facebookUrl);
  const [currency, setCurrency] = useState<CurrencyCode>(store.currency);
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
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    return () => {
      if (logoPreviewRef.current) URL.revokeObjectURL(logoPreviewRef.current);
      if (coverPreviewRef.current) URL.revokeObjectURL(coverPreviewRef.current);
    };
  }, []);

  // بيانات الاشتراك وحصص المنتجات
  const [productCount, setProductCount] = useState(0);
  const [addons, setAddons] = useState<ProductAddonRow[]>([]);
  const [deposits, setDeposits] = useState<DepositRow[]>([]);
  const [bundles, setBundles] = useState(1);
  const [slotSenderName, setSlotSenderName] = useState(user.fullName);
  const [slotSenderPhone, setSlotSenderPhone] = useState(store.whatsapp);
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [preparingReceipt, setPreparingReceipt] = useState(false);
  const [receiptNote, setReceiptNote] = useState("");
  const [sendingSlots, setSendingSlots] = useState(false);

  // بيانات توثيق وتمييز المتجر (شهري / سنوي — لمشتركي الباقة المدفوعة فقط)
  const [featuredPricing, setFeaturedPricing] =
    useState<FeaturedPricingConfig>(DEFAULT_FEATURED_PRICING);
  const [featuredPeriod, setFeaturedPeriod] = useState<"monthly" | "yearly">(
    "monthly"
  );
  const [featuredSenderName, setFeaturedSenderName] = useState(user.fullName);
  const [featuredSenderPhone, setFeaturedSenderPhone] = useState(store.whatsapp);
  const [featuredReceiptFile, setFeaturedReceiptFile] = useState<File | null>(
    null
  );
  const [preparingFeaturedReceipt, setPreparingFeaturedReceipt] =
    useState(false);
  const [featuredReceiptNote, setFeaturedReceiptNote] = useState("");
  const [sendingFeatured, setSendingFeatured] = useState(false);

  useEffect(() => {
    const db = createClient();
    async function loadAuxiliary() {
      const [
        { data: countriesData },
        { count },
        { data: addonsData },
        { data: depositsData },
        { data: featuredSettingsData },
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
          .from("store_product_addons")
          .select("id, slots_added, price_sar, status, created_at")
          .eq("store_id", store.id)
          .order("created_at", { ascending: false })
          .limit(20),
        db
          .from("deposit_requests")
          .select(
            "id, request_type, requested_extra_slots, featured_period, requested_featured_days, amount, currency, sender_name, sender_phone, status, note, created_at"
          )
          .eq("store_id", store.id)
          .order("created_at", { ascending: false })
          .limit(15),
        db
          .from("platform_settings")
          .select("value")
          .eq("key", "featured_pricing")
          .maybeSingle(),
      ]);

      if (countriesData && countriesData.length > 0) {
        setCountries(countriesData as CountryPhoneOption[]);
      }
      setProductCount(count || 0);
      if (addonsData) setAddons(addonsData as ProductAddonRow[]);
      if (depositsData) setDeposits(depositsData as DepositRow[]);
      if (featuredSettingsData?.value) {
        setFeaturedPricing(parseFeaturedPricing(featuredSettingsData.value));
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

    const cleanAnnouncement = announcementText.trim();
    if (announcementEnabled && !cleanAnnouncement) {
      toast.warning("يرجى كتابة نص شريط الإعلان أو إيقاف تفعيله قبل الحفظ.");
      return;
    }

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

    if (pendingLogoFile && pendingLogoFile.size > MAX_UPLOAD_BYTES) {
      toast.warning("حجم الشعار يجب ألا يتجاوز 1 ميجابايت.");
      return;
    }
    if (pendingCoverFile && pendingCoverFile.size > MAX_UPLOAD_BYTES) {
      toast.warning("حجم صورة الغلاف يجب ألا يتجاوز 1 ميجابايت.");
      return;
    }

    setSavingStore(true);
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

      const { error } = await db
        .from("stores")
        .update({
          name: storeName.trim(),
          category,
          whatsapp: normalizedWhatsapp,
          description: description.trim() || null,
          logo_url: nextLogoUrl,
          cover_url: nextCoverUrl,
          theme_color: themeColor,
          announcement_enabled: announcementEnabled,
          announcement_text: cleanAnnouncement || null,
          working_hours: workingHours.trim() || null,
          city: city.trim() || null,
          address: address.trim() || null,
          instagram_url: normInstagram,
          tiktok_url: normTiktok,
          facebook_url: normFacebook,
          country_code: "YE",
          currency,
        })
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

      if (normInstagram) setInstagramUrl(normInstagram);
      if (normTiktok) setTiktokUrl(normTiktok);
      if (normFacebook) setFacebookUrl(normFacebook);
      await refreshStore();
      toast.success("تم تحديث إعدادات وهوية المتجر بنجاح.");
    } catch (err: unknown) {
      if (newlyUploadedPaths.length > 0) {
        await db.storage.from(STORE_ASSETS_BUCKET).remove(newlyUploadedPaths);
      }
      toast.error(getErrorMessage(err, "تعذر تحديث إعدادات المتجر."));
    } finally {
      setSavingStore(false);
    }
  }

  async function handleSlotReceiptSelect(
    e: React.ChangeEvent<HTMLInputElement>
  ) {
    const raw = e.target.files?.[0];
    e.target.value = "";
    if (!raw) return;

    setPreparingReceipt(true);
    setReceiptNote("");
    try {
      const { file: readyFile, wasCompressed } =
        await prepareDepositReceiptFile(raw);
      setReceiptFile(readyFile);
      if (wasCompressed) {
        setReceiptNote(
          `تم ضغط الصورة تلقائياً إلى ${formatFileSize(readyFile.size)} لتسريع الرفع.`
        );
      }
    } catch (err: unknown) {
      setReceiptFile(null);
      toast.warning(
        getErrorMessage(
          err,
          "يرجى اختيار صورة أو ملف PDF بحجم لا يتجاوز 1 ميجابايت."
        )
      );
    } finally {
      setPreparingReceipt(false);
    }
  }

  async function submitExtraSlotsRequest(e: React.FormEvent) {
    e.preventDefault();

    if (slotSenderName.trim().length < 2) {
      toast.warning("يرجى إدخال اسم المُودِع أو صاحب الحوالة.");
      return;
    }

    if (slotSenderPhone.trim().length < 6) {
      toast.warning("يرجى إدخال رقم الهاتف أو المحفظة المُحوَّل منها.");
      return;
    }

    if (!receiptFile) {
      toast.warning("يرجى رفع صورة أو ملف PDF لسند الإيداع أولاً.");
      return;
    }

    if (receiptFile.size > MAX_UPLOAD_BYTES) {
      toast.warning("حجم سند الإيداع يجب ألا يتجاوز 1 ميجابايت.");
      return;
    }

    setSendingSlots(true);
    const db = createClient();
    let uploadedPath: string | null = null;

    try {
      const rawExt = receiptFile.name.split(".").pop()?.toLowerCase() || "jpg";
      const safeExt = /^[a-z0-9]{2,5}$/.test(rawExt) ? rawExt : "jpg";
      uploadedPath = `${user.id}/${Date.now()}-slots.${safeExt}`;

      const { error: uploadErr } = await db.storage
        .from(BANK_RECEIPTS_BUCKET)
        .upload(uploadedPath, receiptFile, {
          contentType: receiptFile.type || undefined,
        });
      if (uploadErr) throw uploadErr;

      const requestedSlots = bundles * store.extraSlotSize;
      const amountSar = bundles * store.extraSlotPriceSar;

      const { data: created, error: insertErr } = await db
        .from("deposit_requests")
        .insert({
          store_id: store.id,
          request_type: "extra_slots",
          requested_extra_slots: requestedSlots,
          amount: amountSar,
          currency: "SAR",
          sender_name: slotSenderName.trim(),
          sender_phone: slotSenderPhone.trim(),
          receipt_path: uploadedPath,
        })
        .select(
          "id, request_type, requested_extra_slots, amount, currency, sender_name, sender_phone, status, note, created_at"
        )
        .single();

      if (insertErr) {
        await db.storage.from("bank-receipts").remove([uploadedPath]);
        throw insertErr;
      }

      if (created) {
        setDeposits((prev) => [created as DepositRow, ...prev]);
      }
      setReceiptFile(null);
      setReceiptNote("");
      toast.success(
        `تم إرسال طلب إضافة ${requestedSlots} منتجاً إضافياً للمراجعة بنجاح.`
      );
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, "تعذر إرسال الطلب."));
    } finally {
      setSendingSlots(false);
    }
  }

  async function handleFeaturedReceiptSelect(
    e: React.ChangeEvent<HTMLInputElement>
  ) {
    const raw = e.target.files?.[0];
    e.target.value = "";
    if (!raw) return;

    setPreparingFeaturedReceipt(true);
    setFeaturedReceiptNote("");
    try {
      const { file: readyFile, wasCompressed } =
        await prepareDepositReceiptFile(raw);
      setFeaturedReceiptFile(readyFile);
      if (wasCompressed) {
        setFeaturedReceiptNote(
          `تم ضغط الصورة تلقائياً إلى ${formatFileSize(readyFile.size)} لتسريع الرفع.`
        );
      }
    } catch (err: unknown) {
      setFeaturedReceiptFile(null);
      toast.warning(
        getErrorMessage(
          err,
          "يرجى اختيار صورة أو ملف PDF بحجم لا يتجاوز 1 ميجابايت."
        )
      );
    } finally {
      setPreparingFeaturedReceipt(false);
    }
  }

  async function submitFeaturedRequest(e: React.FormEvent) {
    e.preventDefault();

    if (featuredSenderName.trim().length < 2) {
      toast.warning("يرجى إدخال اسم المُودِع أو صاحب الحوالة.");
      return;
    }

    if (featuredSenderPhone.trim().length < 6) {
      toast.warning("يرجى إدخال رقم الهاتف أو المحفظة المُحوَّل منها.");
      return;
    }

    if (!featuredReceiptFile) {
      toast.warning("يرجى رفع صورة أو ملف PDF لسند الإيداع أولاً.");
      return;
    }

    if (featuredReceiptFile.size > MAX_UPLOAD_BYTES) {
      toast.warning("حجم سند الإيداع يجب ألا يتجاوز 1 ميجابايت.");
      return;
    }

    setSendingFeatured(true);
    const db = createClient();
    let uploadedPath: string | null = null;

    try {
      const rawExt =
        featuredReceiptFile.name.split(".").pop()?.toLowerCase() || "jpg";
      const safeExt = /^[a-z0-9]{2,5}$/.test(rawExt) ? rawExt : "jpg";
      uploadedPath = `${user.id}/${Date.now()}-featured-${featuredPeriod}.${safeExt}`;

      const { error: uploadErr } = await db.storage
        .from(BANK_RECEIPTS_BUCKET)
        .upload(uploadedPath, featuredReceiptFile, {
          contentType: featuredReceiptFile.type || undefined,
        });
      if (uploadErr) throw uploadErr;

      const selectedPrice =
        featuredPeriod === "yearly"
          ? featuredPricing.yearly_price_sar
          : featuredPricing.monthly_price_sar;
      const selectedDays =
        featuredPeriod === "yearly"
          ? featuredPricing.yearly_days
          : featuredPricing.monthly_days;

      const { data: created, error: insertErr } = await db
        .from("deposit_requests")
        .insert({
          store_id: store.id,
          request_type: "store_featured",
          featured_period: featuredPeriod,
          requested_featured_days: selectedDays,
          requested_extra_slots: 0,
          amount: selectedPrice,
          currency: "SAR",
          sender_name: featuredSenderName.trim(),
          sender_phone: featuredSenderPhone.trim(),
          receipt_path: uploadedPath,
        })
        .select(
          "id, request_type, requested_extra_slots, featured_period, requested_featured_days, amount, currency, sender_name, sender_phone, status, note, created_at"
        )
        .single();

      if (insertErr) {
        await db.storage.from(BANK_RECEIPTS_BUCKET).remove([uploadedPath]);
        throw insertErr;
      }

      if (created) {
        setDeposits((prev) => [created as DepositRow, ...prev]);
      }
      setFeaturedReceiptFile(null);
      setFeaturedReceiptNote("");
      toast.success(
        `تم إرسال طلب توثيق وتمييز المتجر (${
          featuredPeriod === "yearly" ? "سنوي" : "شهري"
        }) للمراجعة بنجاح.`
      );
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, "تعذر إرسال طلب التوثيق."));
    } finally {
      setSendingFeatured(false);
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

  const canRequestFeatured =
    store.planCode !== "free" &&
    store.subscriptionStatus === "active" &&
    !store.isExpired;

  const selectedFeaturedPrice =
    featuredPeriod === "yearly"
      ? featuredPricing.yearly_price_sar
      : featuredPricing.monthly_price_sar;
  const selectedFeaturedDays =
    featuredPeriod === "yearly"
      ? featuredPricing.yearly_days
      : featuredPricing.monthly_days;

  const activeTheme = getStoreTheme(themeColor);
  const activeLogoPreview = logoPreviewUrl || logoUrl;
  const activeCoverPreview = coverPreviewUrl || coverUrl;
  const storeInitial = (storeName.trim() || store.name || "م").charAt(0);

  return (
    <AppShell active="/dashboard/settings">
      <div className="p-5 pb-24 md:p-9">
        <h1 className="text-3xl font-black">الإعدادات</h1>
        <p className="mt-2 text-sm text-slate-500">
          أدر ملفك الشخصي، بيانات متجرك، السوق المستهدف، العملة، واشتراكك.
        </p>

        <div className="mt-7 flex flex-wrap gap-2 border-b border-slate-200">
          {(
            [
              ["profile", "الملف الشخصي", User],
              ["store", "إعدادات المتجر", Store],
              ["subscription", "الاشتراك", CreditCard],
            ] as const
          ).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-bold transition cursor-pointer ${
                tab === key
                  ? "border-emerald-600 text-emerald-700"
                  : "border-transparent text-slate-400 hover:text-slate-600"
              }`}
            >
              <Icon size={17} />
              {label}
            </button>
          ))}
        </div>

        {/* تبويب إعدادات المتجر */}
        {tab === "store" && (
          <div className="mt-6 max-w-3xl space-y-5">
            <Card className="p-5">
              <p className="text-xs font-bold text-slate-400">رابط متجرك المباشر</p>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 px-4 py-3">
                <code dir="ltr" className="text-sm font-bold text-emerald-700">
                  /store/{store.slug}
                </code>
                <div className="flex items-center gap-2">
                  <Button type="button" size="sm" variant="outline" onClick={copyLink}>
                    {copiedLink ? <Check size={14} /> : <Copy size={14} />}
                    {copiedLink ? "تم النسخ" : "نسخ الرابط"}
                  </Button>
                  <Button size="sm" asChild>
                    <Link href={`/store/${store.slug}`} target="_blank">
                      معاينة المتجر
                    </Link>
                  </Button>
                </div>
              </div>
            </Card>

            <Card className="p-6">
              <h2 className="font-black text-slate-900">
                بيانات المتجر والسوق المستهدف
              </h2>
              <form
                onSubmit={saveStoreSettings}
                className="mt-5 grid gap-4 md:grid-cols-2"
              >
                <label className="text-sm font-bold">
                  اسم المتجر
                  <input
                    required
                    value={storeName}
                    onChange={(e) => setStoreName(e.target.value)}
                    className="mt-2 h-11 w-full rounded-xl border border-slate-200 px-3 outline-emerald-500"
                  />
                </label>

                <label className="text-sm font-bold">
                  مجال المتجر
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 outline-emerald-500"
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
                    className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-slate-100 px-3 text-slate-600 cursor-not-allowed"
                  >
                    {countries.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.name_ar} (+{c.dial_code}) — {c.timezone}
                      </option>
                    ))}
                  </select>
                  <span className="mt-1 block text-[11px] font-normal text-slate-400">
                    مبدئياً، الخدمة متاحة حالياً للسوق اليمني فقط.
                  </span>
                </label>

                <label className="text-sm font-bold">
                  عملة المتجر
                  <select
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                    className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 outline-emerald-500"
                  >
                    {CURRENCIES.map((cur) => (
                      <option key={cur.code} value={cur.code}>
                        {cur.label}
                      </option>
                    ))}
                  </select>
                  {currency === "UNSPECIFIED" && (
                    <span className="mt-1 block text-[11px] font-normal text-slate-400">
                      سيظهر حقل اختيار العملة بجانب السعر عند إضافة أو تعديل كل منتج.
                    </span>
                  )}
                </label>

                <div className="text-sm font-bold md:col-span-2">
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

                <label className="text-sm font-bold md:col-span-2">
                  وصف المتجر (اختياري)
                  <textarea
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="نبذة قصيرة تظهر للعملاء في واجهة المتجر..."
                    className="mt-2 w-full rounded-xl border border-slate-200 p-3 outline-emerald-500"
                  />
                </label>

                {/* هوية المتجر (الشعار، الغلاف، واللون الرئيسي) */}
                <div className="md:col-span-2 mt-2 border-t border-slate-100 pt-5">
                  <div className="flex items-center gap-2 mb-4">
                    <span className="grid h-8 w-8 place-items-center rounded-xl bg-violet-50 text-violet-600">
                      <Palette size={16} />
                    </span>
                    <div>
                      <h3 className="text-sm font-black text-slate-900">
                        هوية المتجر (الشعار، الغلاف، واللون الرئيسي)
                      </h3>
                      <p className="text-[11px] text-slate-400">
                        خصّص مظهر متجرك بشعارك الخاص وصورة غلاف ولون هوية فريد يميّز علامتك التجارية.
                      </p>
                    </div>
                  </div>

                  {/* معاينة مصغّرة مباشرة لواجهة المتجر */}
                  <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
                    {announcementEnabled && announcementText.trim() && (
                      <div
                        className={`flex items-center justify-center gap-1.5 px-3 py-1.5 text-center text-[11px] font-bold text-white ${activeTheme.announcementBg}`}
                      >
                        <Megaphone size={12} className="shrink-0" />
                        <span className="truncate">{announcementText.trim()}</span>
                      </div>
                    )}

                    <div
                      className={`relative overflow-hidden px-4 py-5 text-white sm:px-5 ${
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
                            className={`pointer-events-none absolute -top-10 -left-10 h-32 w-32 rounded-full blur-2xl ${activeTheme.heroGlowA}`}
                          />
                          <div
                            className={`pointer-events-none absolute -bottom-10 -right-10 h-32 w-32 rounded-full blur-2xl ${activeTheme.heroGlowB}`}
                          />
                        </>
                      )}

                      <div className="relative z-10 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          {activeLogoPreview ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={activeLogoPreview}
                              alt="معاينة شعار المتجر"
                              className="h-12 w-12 rounded-2xl object-cover bg-white/95 p-0.5 ring-2 ring-white/40 shadow-md"
                            />
                          ) : (
                            <span
                              className={`grid h-12 w-12 shrink-0 place-items-center rounded-2xl text-lg font-black text-white ring-2 ring-white/30 shadow-md ${activeTheme.avatarBg}`}
                            >
                              {storeInitial}
                            </span>
                          )}
                          <div>
                            <p className="text-sm font-black text-white leading-tight">
                              {storeName.trim() || store.name}
                            </p>
                            <p className="mt-0.5 text-[11px] font-medium text-white/80">
                              {category}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <span
                            className={`rounded-xl px-3 py-1.5 text-[11px] font-bold shadow-xs ${activeTheme.heroPrimaryBtn}`}
                          >
                            تسوّق الآن
                          </span>
                          <span className="rounded-full bg-white/15 px-2.5 py-1 text-[10px] font-bold text-white/90 backdrop-blur-xs">
                            معاينة فورية
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* رفع الشعار والغلاف */}
                  <div className="mt-4 grid gap-4 md:grid-cols-2">
                    {/* شعار المتجر */}
                    <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-black text-slate-800">
                            شعار المتجر (Logo)
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-400">
                            مربّع مثالي (PNG شفاف أو WebP/JPG · حتى 1 م.ب)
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

                      <div className="mt-3 flex items-center gap-3">
                        <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-2xl border border-slate-200 bg-white grid place-items-center">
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
                                <Loader2 size={14} className="animate-spin text-emerald-600" />
                                جارٍ تجهيز الشعار...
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
                              disabled={preparingLogo || savingStore}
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
                              سيتم اعتماد الشعار الجديد بعد الضغط على «حفظ إعدادات المتجر».
                            </p>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* صورة الغلاف */}
                    <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-black text-slate-800">
                            صورة الغلاف (Cover Banner)
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-400">
                            صورة عريضة (مثل 1600×500 · حتى 1 م.ب)
                          </p>
                        </div>
                        {activeCoverPreview && (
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

                      <div className="mt-3 flex items-center gap-3">
                        <div className="relative h-16 w-24 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-white grid place-items-center">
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
                                <Loader2 size={14} className="animate-spin text-emerald-600" />
                                جارٍ تجهيز الغلاف...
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
                              disabled={preparingCover || savingStore}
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
                              سيتم اعتماد الغلاف الجديد بعد الضغط على «حفظ إعدادات المتجر».
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* اختيار اللون الرئيسي */}
                  <div className="mt-4">
                    <p className="text-xs font-black text-slate-800">
                      اللون الرئيسي لهوية المتجر
                    </p>
                    <div className="mt-2.5 grid grid-cols-3 gap-2.5 sm:grid-cols-6">
                      {STORE_THEME_LIST.map((palette) => {
                        const isSelected = themeColor === palette.key;
                        return (
                          <button
                            key={palette.key}
                            type="button"
                            onClick={() => setThemeColor(palette.key)}
                            className={`flex flex-col items-center gap-1.5 rounded-xl border px-2 py-2.5 text-xs font-bold transition cursor-pointer ${
                              isSelected
                                ? "border-slate-900 bg-slate-50 text-slate-900 shadow-xs"
                                : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50/60"
                            }`}
                          >
                            <span
                              className={`grid h-7 w-7 place-items-center rounded-full text-white shadow-xs transition ${
                                palette.swatch
                              } ${
                                isSelected
                                  ? `ring-2 ring-offset-2 ${palette.swatchRing}`
                                  : ""
                              }`}
                            >
                              {isSelected && <Check size={14} strokeWidth={3} />}
                            </span>
                            <span>{palette.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* شريط الإعلان العلوي للمتجر */}
                <div className="md:col-span-2 mt-2 border-t border-slate-100 pt-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <span className="grid h-8 w-8 place-items-center rounded-xl bg-emerald-50 text-emerald-600">
                        <Megaphone size={16} />
                      </span>
                      <div>
                        <h3 className="text-sm font-black text-slate-900">
                          شريط الإعلان العلوي للمتجر
                        </h3>
                        <p className="text-[11px] text-slate-400">
                          شريط خفيف يظهر في أعلى صفحة متجرك لعرض خصم أو تنبيه سريع للعملاء.
                        </p>
                      </div>
                    </div>

                    <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 transition">
                      <input
                        type="checkbox"
                        checked={announcementEnabled}
                        onChange={(e) => setAnnouncementEnabled(e.target.checked)}
                        className="h-4 w-4 accent-emerald-600 cursor-pointer"
                      />
                      <span>{announcementEnabled ? "مُفعّل" : "مخفي"}</span>
                    </label>
                  </div>

                  <div className="mt-3">
                    <input
                      type="text"
                      maxLength={160}
                      value={announcementText}
                      onChange={(e) => setAnnouncementText(e.target.value)}
                      placeholder="مثال: توصيل مجاني للطلبات فوق 15,000 ر.ي 🎉"
                      className="h-11 w-full rounded-xl border border-slate-200 px-3 text-sm outline-emerald-500"
                    />
                    <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400">
                      <span>اكتب عبارة مختصرة وواضحة لجذب انتباه الزوار.</span>
                      <span>{announcementText.length} / 160</span>
                    </div>
                  </div>

                  {announcementEnabled && announcementText.trim() && (
                    <div className="mt-3 overflow-hidden rounded-xl border border-slate-200">
                      <p className="bg-slate-50 px-3 py-1 text-[10px] font-bold text-slate-400">
                        معاينة الشريط في المتجر:
                      </p>
                      <div
                        className={`flex items-center justify-center gap-2 px-4 py-2 text-center text-xs font-bold text-white ${activeTheme.announcementBg}`}
                      >
                        <Megaphone size={13} className="shrink-0" />
                        <span>{announcementText.trim()}</span>
                      </div>
                    </div>
                  )}
                </div>

                {/* ساعات العمل والموقع */}
                <div className="md:col-span-2 mt-2 border-t border-slate-100 pt-5">
                  <div className="flex items-center gap-2 mb-4">
                    <span className="grid h-8 w-8 place-items-center rounded-xl bg-amber-50 text-amber-600">
                      <MapPin size={16} />
                    </span>
                    <div>
                      <h3 className="text-sm font-black text-slate-900">
                        الموقع وساعات العمل (اختياري)
                      </h3>
                      <p className="text-[11px] text-slate-400">
                        تظهر في واجهة المتجر والتذييل لزيادة ثقة العملاء.
                      </p>
                    </div>
                  </div>

                  <div className="grid gap-4 md:grid-cols-2">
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
                        placeholder="مثال: يومياً 9:00 صباحاً - 10:00 مساءً"
                        className="mt-2 h-11 w-full rounded-xl border border-slate-200 px-3 text-sm font-normal outline-emerald-500"
                      />
                    </label>

                    <label className="text-sm font-bold md:col-span-2">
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
                </div>

                {/* حسابات التواصل الاجتماعي */}
                <div className="md:col-span-2 mt-2 border-t border-slate-100 pt-5">
                  <div className="flex items-center gap-2 mb-4">
                    <span className="grid h-8 w-8 place-items-center rounded-xl bg-sky-50 text-sky-600">
                      <Share2 size={16} />
                    </span>
                    <div>
                      <h3 className="text-sm font-black text-slate-900">
                        حسابات التواصل الاجتماعي (اختياري)
                      </h3>
                      <p className="text-[11px] text-slate-400">
                        أدخل الرابط الكامل أو اسم المستخدم (مثل @myshop) لتظهر أيقوناتها في تذييل متجرك.
                      </p>
                    </div>
                  </div>

                  <div className="grid gap-4 md:grid-cols-3">
                    <label className="text-sm font-bold">
                      إنستغرام (Instagram)
                      <input
                        type="text"
                        dir="ltr"
                        value={instagramUrl}
                        onChange={(e) => setInstagramUrl(e.target.value)}
                        placeholder="@username أو الرابط"
                        className="mt-2 h-11 w-full rounded-xl border border-slate-200 px-3 text-left text-sm font-normal outline-emerald-500"
                      />
                    </label>

                    <label className="text-sm font-bold">
                      تيك توك (TikTok)
                      <input
                        type="text"
                        dir="ltr"
                        value={tiktokUrl}
                        onChange={(e) => setTiktokUrl(e.target.value)}
                        placeholder="@username أو الرابط"
                        className="mt-2 h-11 w-full rounded-xl border border-slate-200 px-3 text-left text-sm font-normal outline-emerald-500"
                      />
                    </label>

                    <label className="text-sm font-bold">
                      فيسبوك (Facebook)
                      <input
                        type="text"
                        dir="ltr"
                        value={facebookUrl}
                        onChange={(e) => setFacebookUrl(e.target.value)}
                        placeholder="اسم الصفحة أو الرابط"
                        className="mt-2 h-11 w-full rounded-xl border border-slate-200 px-3 text-left text-sm font-normal outline-emerald-500"
                      />
                    </label>
                  </div>
                </div>

                <div className="md:col-span-2 pt-2">
                  <Button
                    type="submit"
                    disabled={savingStore || preparingLogo || preparingCover}
                  >
                    {savingStore ? "جارٍ الحفظ..." : "حفظ إعدادات المتجر"}
                  </Button>
                </div>
              </form>
            </Card>
          </div>
        )}

        {/* تبويب الاشتراك وحصة المنتجات */}
        {tab === "subscription" && (
          <div className="mt-6 max-w-3xl space-y-5">
            <Card className="p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-sm text-slate-500">اشتراكك الحالي</p>
                  <h2 className="mt-1 text-2xl font-black text-slate-900">
                    {store.planName}
                  </h2>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-block rounded-full px-3 py-1 text-xs font-bold ${
                        store.isExpired
                          ? "bg-rose-50 text-rose-700"
                          : "bg-emerald-50 text-emerald-700"
                      }`}
                    >
                      {store.isExpired ? "منتهي — يلزم التجديد" : "نشط"}
                    </span>
                    {store.subscriptionExpiresAt && (
                      <span className="text-xs text-slate-500">
                        تاريخ الانتهاء:{" "}
                        {new Date(store.subscriptionExpiresAt).toLocaleDateString(
                          "ar-YE"
                        )}
                      </span>
                    )}
                  </div>
                </div>

                {(store.planCode === "free" || store.isExpired) && (
                  <Button onClick={() => setUpgradeModalOpen(true)}>
                    <Sparkles size={16} />
                    {store.isExpired
                      ? "تجديد الاشتراك (100 ر.س / سنوياً)"
                      : "ترقية للباقة السنوية (100 ر.س)"}
                  </Button>
                )}
              </div>

              <div className="mt-6 border-t border-slate-100 pt-5">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-bold text-slate-700">
                    استهلاك حصة المنتجات
                  </span>
                  <span className="font-black text-emerald-600">
                    {productCount} / {store.effectiveProductLimit} منتج
                  </span>
                </div>
                <div className="mt-2 h-2.5 rounded-full bg-slate-100">
                  <div
                    className={`h-full rounded-full ${
                      progressPct >= 90 ? "bg-amber-500" : "bg-emerald-500"
                    }`}
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <p className="mt-2 text-xs text-slate-500">
                  {store.planCode === "free"
                    ? "الباقة المجانية محدودة بـ 10 منتجات فقط، ولا يمكن الزيادة إلا بالاشتراك في الباقة المدفوعة السنوية (100 ر.س أو ما يعادله بالعملة المحلية)."
                    : store.isExpired
                    ? "انتهى اشتراكك: تبقى أول 50 منتجاً ظاهرة للعملاء فقط، وتتجمّد الحزم الإضافية وتُعطّل عمليات الإضافة والتعديل والحذف حتى التجديد (وتعود حزمك الإضافية تلقائياً فور التجديد)."
                    : `تشمل الباقة 50 منتجاً أساسياً${
                        store.extraProductSlots > 0
                          ? ` + ${store.extraProductSlots} منتجاً إضافياً (دائمة ما دام اشتراكك نشطاً)`
                          : ""
                      }.`}
                </p>
              </div>
            </Card>

            {/* توثيق وتمييز المتجر (حصرية لمشتركي الباقة المدفوعة) */}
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
                      احصل على <b>شارة «متجر موثّق ✓»</b> داخل صفحة متجرك، واعرض متجرك في
                      الشريط المتحرك للمتاجر الموثّقة بالصفحة الرئيسية لمنصة سلتك.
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
                        {new Date(store.featuredUntil).toLocaleDateString("ar-YE", {
                          year: "numeric",
                          month: "long",
                          day: "numeric",
                        })}
                      </b>
                      . يمكنك التمديد المبكر في أي وقت وستُضاف المدة الجديدة تلقائياً.
                    </>
                  ) : (
                    "متجرك موثّق ومميز حالياً بشكل مفتوح من قِبل إدارة المنصة."
                  )}
                </div>
              )}

              {!canRequestFeatured ? (
                <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/80 p-4">
                  <div className="flex items-start gap-2.5 text-xs font-bold text-amber-900">
                    <Lock size={16} className="mt-0.5 shrink-0 text-amber-600" />
                    <span>
                      ميزة توثيق وتمييز المتجر حصرية لمشتركي <b>الباقة المدفوعة السارية</b>. قم
                      بالترقية أو التجديد أولاً للاستفادة منها.
                    </span>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => setUpgradeModalOpen(true)}
                  >
                    <Sparkles size={14} />
                    {store.isExpired ? "تجديد الاشتراك" : "ترقية للباقة السنوية"}
                  </Button>
                </div>
              ) : (
                <form
                  onSubmit={submitFeaturedRequest}
                  className="mt-5 space-y-4 border-t border-slate-100 pt-5"
                >
                  {/* اختيار المدة (شهري / سنوي) */}
                  <div className="grid gap-3 sm:grid-cols-2">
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
                        أو ما يعادله بالعملة المحلية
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
                        أو ما يعادله بالعملة المحلية
                      </p>
                    </button>
                  </div>

                  <PaymentAccountsBox amountSar={selectedFeaturedPrice} />

                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="text-xs font-bold text-slate-700">
                      اسم المُودِع / صاحب الحوالة
                      <input
                        type="text"
                        required
                        value={featuredSenderName}
                        onChange={(e) => setFeaturedSenderName(e.target.value)}
                        placeholder="الاسم الثلاثي كما في السند"
                        className="mt-1.5 h-11 w-full rounded-xl border border-slate-200 px-3 text-sm outline-emerald-500"
                      />
                    </label>
                    <label className="text-xs font-bold text-slate-700">
                      رقم الهاتف / المحفظة
                      <input
                        type="tel"
                        required
                        dir="ltr"
                        value={featuredSenderPhone}
                        onChange={(e) => setFeaturedSenderPhone(e.target.value)}
                        placeholder="777000000"
                        className="mt-1.5 h-11 w-full rounded-xl border border-slate-200 px-3 text-left text-sm outline-emerald-500"
                      />
                    </label>
                  </div>

                  <div>
                    <label
                      className={`flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-slate-200 p-4 text-center text-sm font-bold text-slate-500 hover:border-sky-400 hover:bg-sky-50/30 transition ${
                        preparingFeaturedReceipt
                          ? "pointer-events-none opacity-70"
                          : ""
                      }`}
                    >
                      <div className="flex items-center gap-2 max-w-full">
                        {preparingFeaturedReceipt ? (
                          <Loader2
                            size={17}
                            className="animate-spin text-sky-600"
                          />
                        ) : (
                          <Upload size={17} className="shrink-0" />
                        )}
                        <span className="truncate">
                          {preparingFeaturedReceipt
                            ? "جارٍ تجهيز وضغط الملف..."
                            : featuredReceiptFile
                            ? `${featuredReceiptFile.name} (${formatFileSize(
                                featuredReceiptFile.size
                              )})`
                            : "ارفع صورة أو PDF لسند إيداع التوثيق"}
                        </span>
                      </div>
                      <span className="text-[11px] font-normal text-slate-400">
                        الحد الأقصى 1 ميجابايت (يتم ضغط الصور الكبيرة تلقائياً)
                      </span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp,.pdf"
                        disabled={preparingFeaturedReceipt || sendingFeatured}
                        className="hidden"
                        onChange={handleFeaturedReceiptSelect}
                      />
                    </label>
                    {featuredReceiptNote && (
                      <p className="mt-1.5 text-[11px] font-bold text-emerald-700">
                        {featuredReceiptNote}
                      </p>
                    )}
                  </div>

                  <Button
                    type="submit"
                    className="w-full"
                    disabled={sendingFeatured || preparingFeaturedReceipt}
                  >
                    <BadgeCheck size={17} />
                    {sendingFeatured
                      ? "جارٍ إرسال طلب التوثيق..."
                      : `إرسال طلب توثيق المتجر (${
                          featuredPeriod === "yearly" ? "سنوي" : "شهري"
                        } · ${selectedFeaturedDays} يوماً — ${selectedFeaturedPrice} ر.س)`}
                  </Button>
                </form>
              )}
            </Card>

            {/* زيادة عدد المنتجات للمشتركين في الباقة المدفوعة */}
            {canBuyExtraSlots && (
              <Card className="p-6">
                <h3 className="text-lg font-black text-slate-900">
                  زيادة حصة المنتجات
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  أضف {store.extraSlotSize} منتجات إضافية مقابل{" "}
                  <b>{store.extraSlotPriceSar} ر.س</b> لمرة واحدة (أو ما يعادله بالعملة المحلية) لكل حزمة — تبقى مفعّلة مع كل تجديد سنوي.
                </p>

                <form onSubmit={submitExtraSlotsRequest} className="mt-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-slate-50 p-4">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setBundles((b) => Math.max(1, b - 1))}
                        className="grid h-9 w-9 place-items-center rounded-xl border bg-white text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        <Minus size={16} />
                      </button>
                      <div className="text-center">
                        <p className="text-lg font-black text-emerald-700">
                          +{bundles * store.extraSlotSize} منتج
                        </p>
                        <p className="text-[11px] text-slate-400">
                          ({bundles} {bundles === 1 ? "حزمة" : "حزم"})
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setBundles((b) => Math.min(20, b + 1))}
                        className="grid h-9 w-9 place-items-center rounded-xl border bg-white text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        <Plus size={16} />
                      </button>
                    </div>

                    <div className="text-left">
                      <p className="text-xl font-black text-slate-900">
                        {bundles * store.extraSlotPriceSar} ر.س
                      </p>
                      <p className="text-[11px] font-bold text-slate-500">
                        أو ما يعادله بالعملة المحلية
                      </p>
                    </div>
                  </div>

                  <PaymentAccountsBox amountSar={bundles * store.extraSlotPriceSar} />

                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="text-xs font-bold text-slate-700">
                      اسم المُودِع / صاحب الحوالة
                      <input
                        type="text"
                        required
                        value={slotSenderName}
                        onChange={(e) => setSlotSenderName(e.target.value)}
                        placeholder="الاسم الثلاثي كما في السند"
                        className="mt-1.5 h-11 w-full rounded-xl border border-slate-200 px-3 text-sm outline-emerald-500"
                      />
                    </label>
                    <label className="text-xs font-bold text-slate-700">
                      رقم الهاتف / المحفظة
                      <input
                        type="tel"
                        required
                        dir="ltr"
                        value={slotSenderPhone}
                        onChange={(e) => setSlotSenderPhone(e.target.value)}
                        placeholder="777000000"
                        className="mt-1.5 h-11 w-full rounded-xl border border-slate-200 px-3 text-left text-sm outline-emerald-500"
                      />
                    </label>
                  </div>

                  <div>
                    <label
                      className={`flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-slate-200 p-4 text-center text-sm font-bold text-slate-500 hover:border-emerald-400 hover:bg-emerald-50/30 transition ${
                        preparingReceipt ? "pointer-events-none opacity-70" : ""
                      }`}
                    >
                      <div className="flex items-center gap-2 max-w-full">
                        {preparingReceipt ? (
                          <Loader2
                            size={17}
                            className="animate-spin text-emerald-600"
                          />
                        ) : (
                          <Upload size={17} className="shrink-0" />
                        )}
                        <span className="truncate">
                          {preparingReceipt
                            ? "جارٍ تجهيز وضغط الملف..."
                            : receiptFile
                            ? `${receiptFile.name} (${formatFileSize(
                                receiptFile.size
                              )})`
                            : "ارفع صورة أو PDF لسند الإيداع"}
                        </span>
                      </div>
                      <span className="text-[11px] font-normal text-slate-400">
                        الحد الأقصى 1 ميجابايت (يتم ضغط الصور الكبيرة تلقائياً)
                      </span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp,.pdf"
                        disabled={preparingReceipt || sendingSlots}
                        className="hidden"
                        onChange={handleSlotReceiptSelect}
                      />
                    </label>
                    {receiptNote && (
                      <p className="mt-1.5 text-[11px] font-bold text-emerald-700">
                        {receiptNote}
                      </p>
                    )}
                  </div>

                  <Button
                    type="submit"
                    className="w-full"
                    disabled={sendingSlots || preparingReceipt}
                  >
                    {sendingSlots
                      ? "جارٍ إرسال الطلب..."
                      : `إرسال سند إضافة +${bundles * store.extraSlotSize} منتج للمراجعة`}
                  </Button>
                </form>
              </Card>
            )}

            {/* سجل حزم المنتجات الإضافية المفعلة */}
            {addons.length > 0 && (
              <Card className="p-6">
                <h3 className="font-black text-slate-900">
                  حزم المنتجات الإضافية
                </h3>
                <div className="mt-4 space-y-2.5">
                  {addons.map((a) => (
                    <div
                      key={a.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 p-3 text-xs"
                    >
                      <div>
                        <p className="font-bold text-slate-800">
                          +{a.slots_added} منتج إضافي
                        </p>
                        <p className="mt-0.5 text-slate-400">
                          {new Date(a.created_at).toLocaleDateString("ar-YE")} ·{" "}
                          {a.price_sar} ر.س
                        </p>
                      </div>
                      <span
                        className={`rounded-full px-3 py-1 font-bold ${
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
              </Card>
            )}

            {/* سجل طلبات الإيداع */}
            {deposits.length > 0 && (
              <Card className="p-6">
                <h3 className="font-black text-slate-900">سجل طلبات الإيداع</h3>
                <div className="mt-4 space-y-2.5">
                  {deposits.map((d) => (
                    <div
                      key={d.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 p-3 text-xs"
                    >
                      <div>
                        <p className="font-bold text-slate-800">
                          {d.request_type === "extra_slots"
                            ? `زيادة +${d.requested_extra_slots} منتج`
                            : d.request_type === "store_featured"
                            ? `توثيق وتمييز المتجر (${
                                d.featured_period === "yearly" ? "سنوي" : "شهري"
                              }${
                                d.requested_featured_days
                                  ? ` · ${d.requested_featured_days} يوماً`
                                  : ""
                              })`
                            : "تفعيل / تجديد الباقة السنوية"}
                        </p>
                        <p className="mt-0.5 text-slate-400">
                          {new Date(d.created_at).toLocaleDateString("ar-YE")} ·{" "}
                          {d.amount} ر.س (أو ما يعادله بالعملة المحلية)
                        </p>
                        {(d.sender_name || d.sender_phone) && (
                          <p className="mt-0.5 text-slate-500">
                            المُودِع: {d.sender_name || "—"} ({d.sender_phone || "—"})
                          </p>
                        )}
                        {d.note && (
                          <p className="mt-1 text-slate-500">ملاحظة: {d.note}</p>
                        )}
                      </div>
                      <span
                        className={`rounded-full px-3 py-1 font-bold ${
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
              </Card>
            )}
          </div>
        )}

        {/* تبويب الملف الشخصي */}
        {tab === "profile" && (
          <Card className="mt-6 max-w-2xl p-6">
            <h2 className="font-black">بيانات الحساب</h2>
            <form onSubmit={saveProfile}>
              <label className="mt-6 block text-sm font-bold">
                الاسم الكامل
                <input
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="mt-2 h-11 w-full rounded-xl border border-slate-200 px-3 outline-emerald-500"
                />
              </label>
              <label className="mt-4 block text-sm font-bold">
                البريد الإلكتروني
                <input
                  disabled
                  value={user.email}
                  dir="ltr"
                  className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-left text-slate-400"
                />
              </label>
              <p className="mt-2 text-xs text-slate-400">
                لا يمكن تعديل البريد الإلكتروني من هنا.
              </p>
              <Button type="submit" disabled={savingProfile} className="mt-6">
                {savingProfile ? "جارٍ الحفظ..." : "حفظ التعديلات"}
              </Button>
            </form>
          </Card>
        )}
      </div>

      <UpgradePlanModal
        isOpen={upgradeModalOpen}
        onClose={() => setUpgradeModalOpen(false)}
        userId={user.id}
        storeId={store.id}
        isRenewal={store.isExpired}
        defaultSenderName={user.fullName}
        defaultSenderPhone={store.whatsapp}
        onSuccess={(created) => {
          setDeposits((prev) => [created, ...prev]);
          toast.success("تم إرسال سند الإيداع بنجاح للمراجعة.");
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
