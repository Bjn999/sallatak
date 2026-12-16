import { createClient } from "@/lib/supabase/client";
import {
  PRODUCT_IMAGES_BUCKET,
  STORE_ASSETS_BUCKET,
  extractStoragePathFromPublicUrl,
} from "@/lib/upload";

export type MediaFolder =
  | typeof PRODUCT_IMAGES_BUCKET
  | typeof STORE_ASSETS_BUCKET;

export async function uploadMediaFile({
  file,
  folder,
  storeId,
  userId,
  prefix,
}: {
  file: File;
  folder: MediaFolder;
  storeId: string;
  userId: string;
  prefix?: "logo" | "cover";
}): Promise<{ publicUrl: string; storage: "r2" | "supabase" }> {
  const rawExt = file.name.split(".").pop()?.toLowerCase() || "webp";
  const safeExt = /^[a-z0-9]{2,5}$/.test(rawExt) ? rawExt : "webp";
  const contentType = file.type || (safeExt === "png" ? "image/png" : safeExt === "jpg" || safeExt === "jpeg" ? "image/jpeg" : "image/webp");

  // 1) المحاولة الأولى: Cloudflare R2 عبر رابط موقّع مؤقت (أسرع + مساحة وباندويث أكبر)
  const presignRes = await fetch("/api/storage/r2/presign", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      folder,
      storeId,
      extension: safeExt,
      contentType,
      prefix,
    }),
  });

  if (presignRes.ok) {
    const presignJson = (await presignRes.json().catch(() => null)) as {
      configured?: boolean;
      uploadUrl?: string;
      publicUrl?: string;
      error?: string;
    } | null;

    if (presignJson?.configured && presignJson.uploadUrl && presignJson.publicUrl) {
      const putRes = await fetch(presignJson.uploadUrl, {
        method: "PUT",
        headers: {
          "Content-Type": contentType,
        },
        body: file,
      });

      if (!putRes.ok) {
        throw new Error(
          "تعذر رفع الصورة إلى خادم الصور (Cloudflare R2). تأكد من إعدادات CORS في الـ Bucket."
        );
      }

      return { publicUrl: presignJson.publicUrl, storage: "r2" };
    }
  } else if (presignRes.status === 401 || presignRes.status === 403) {
    const errJson = (await presignRes.json().catch(() => null)) as {
      error?: string;
    } | null;
    throw new Error(errJson?.error || "غير مصرح برفع الصورة.");
  }

  // 2) الخيار الاحتياطي التلقائي: Supabase Storage إذا لم تُهيّأ مفاتيح R2 بعد
  const supabase = createClient();
  const randomPart = Math.random().toString(36).slice(2, 8);
  const safePrefix = folder === STORE_ASSETS_BUCKET && prefix ? `${prefix}-` : "";
  const storagePath = `${userId}/${storeId}/${safePrefix}${Date.now()}-${randomPart}.${safeExt}`;

  const { error: uploadErr } = await supabase.storage
    .from(folder)
    .upload(storagePath, file, {
      contentType,
      upsert: false,
    });

  if (uploadErr) throw uploadErr;

  const { data: pub } = supabase.storage.from(folder).getPublicUrl(storagePath);
  if (!pub?.publicUrl) {
    throw new Error("تعذر الحصول على رابط الصورة المرفوعة.");
  }

  return { publicUrl: pub.publicUrl, storage: "supabase" };
}

/**
 * يحذف الصور سواء كانت مخزّنة في Cloudflare R2 أو في Supabase Storage (للصور القديمة).
 */
export async function deleteMediaByUrls({
  urls,
  bucket,
  userId,
}: {
  urls: string[];
  bucket: MediaFolder;
  userId: string;
}): Promise<void> {
  const cleanUrls = urls
    .map((u) => (typeof u === "string" ? u.trim() : ""))
    .filter(Boolean);
  if (cleanUrls.length === 0) return;

  const supabasePaths: string[] = [];
  const otherUrls: string[] = [];

  for (const url of cleanUrls) {
    const sbPath = extractStoragePathFromPublicUrl(url, bucket);
    if (sbPath) {
      if (sbPath.startsWith(`${userId}/`)) {
        supabasePaths.push(sbPath);
      }
    } else {
      otherUrls.push(url);
    }
  }

  const tasks: Promise<unknown>[] = [];

  if (supabasePaths.length > 0) {
    const supabase = createClient();
    tasks.push(supabase.storage.from(bucket).remove(supabasePaths));
  }

  if (otherUrls.length > 0) {
    tasks.push(
      fetch("/api/storage/r2/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ urls: otherUrls }),
        keepalive: true,
      }).catch(() => {})
    );
  }

  await Promise.allSettled(tasks);
}
