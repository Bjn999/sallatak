export const MAX_UPLOAD_BYTES = 1024 * 1024; // 1 MB
export const MAX_RAW_IMAGE_BYTES = 15 * 1024 * 1024; // 15 MB pre-compression safety cap
export const MAX_PRODUCT_IMAGES = 5;

export const PRODUCT_IMAGES_BUCKET = "product-images";
export const BANK_RECEIPTS_BUCKET = "bank-receipts";
export const STORE_ASSETS_BUCKET = "store-assets";

const PRODUCT_IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);

const DEPOSIT_IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 ك.ب";
  if (bytes < 1024) return `${bytes} بايت`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} ك.ب`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} م.ب`;
}

export function normalizeProductImages(
  images?: unknown,
  fallbackImageUrl?: string | null
): string[] {
  const result: string[] = [];
  const seen = new Set<string>();

  const pushUrl = (raw: unknown) => {
    if (typeof raw !== "string") return;
    const trimmed = raw.trim();
    if (!trimmed || seen.has(trimmed)) return;
    seen.add(trimmed);
    result.push(trimmed);
  };

  if (Array.isArray(images)) {
    for (const item of images) {
      pushUrl(item);
      if (result.length >= MAX_PRODUCT_IMAGES) break;
    }
  }

  if (result.length === 0 && fallbackImageUrl) {
    pushUrl(fallbackImageUrl);
  }

  return result.slice(0, MAX_PRODUCT_IMAGES);
}

export function extractStoragePathFromPublicUrl(
  url: string,
  bucket: string
): string | null {
  if (!url) return null;
  const marker = `/storage/v1/object/public/${bucket}/`;
  const idx = url.indexOf(marker);
  if (idx === -1) return null;
  const rawPath = url.slice(idx + marker.length).split("?")[0];
  if (!rawPath) return null;
  try {
    return decodeURIComponent(rawPath);
  } catch {
    return rawPath;
  }
}

function inferMimeType(file: File): string {
  if (file.type) return file.type.toLowerCase();
  const ext = file.name.split(".").pop()?.toLowerCase() || "";
  switch (ext) {
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    case "png":
      return "image/png";
    case "webp":
      return "image/webp";
    case "gif":
      return "image/gif";
    case "pdf":
      return "application/pdf";
    default:
      return "";
  }
}

function replaceExtension(filename: string, newExt: string): string {
  const base = filename.replace(/\.[^.]+$/, "") || "image";
  return `${base}.${newExt}`;
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("تعذر قراءة ملف الصورة. تأكد أنه صورة صالحة غير تالفة."));
    };
    img.src = objectUrl;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

async function compressImageToUnderLimit(
  file: File,
  {
    maxBytes = MAX_UPLOAD_BYTES,
    maxDimension = 1400,
    preferSkipThresholdBytes = 350 * 1024,
    preserveAlpha = false,
  }: {
    maxBytes?: number;
    maxDimension?: number;
    preferSkipThresholdBytes?: number;
    preserveAlpha?: boolean;
  } = {}
): Promise<{ file: File; wasCompressed: boolean }> {
  const mime = inferMimeType(file);

  // Preserve animated GIFs without canvas re-encoding
  if (mime === "image/gif") {
    if (file.size > maxBytes) {
      throw new Error(
        `حجم صورة GIF (${formatFileSize(file.size)}) يتجاوز الحد الأقصى المسموح به (1 ميجابايت).`
      );
    }
    return { file, wasCompressed: false };
  }

  const img = await loadImageElement(file);
  const naturalW = img.naturalWidth || img.width;
  const naturalH = img.naturalHeight || img.height;

  // Already small & within max dimension — keep original file untouched
  if (
    file.size <= maxBytes &&
    file.size <= preferSkipThresholdBytes &&
    naturalW <= maxDimension &&
    naturalH <= maxDimension
  ) {
    return { file, wasCompressed: false };
  }

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    if (file.size <= maxBytes) return { file, wasCompressed: false };
    throw new Error(
      "تعذر ضغط الصورة في هذا المتصفح. يرجى اختيار صورة أصغر من 1 ميجابايت."
    );
  }

  const dimensionSteps = [maxDimension, Math.round(maxDimension * 0.72), 800];
  const qualitySteps = [0.84, 0.72, 0.6, 0.48, 0.36];
  const targetMaxBytes = Math.floor(maxBytes * 0.96); // leave tiny headroom below 1 MB

  let bestBlob: Blob | null = null;
  let bestExt = "webp";

  for (const dimCap of dimensionSteps) {
    const scale = Math.min(1, dimCap / Math.max(naturalW, naturalH, 1));
    const width = Math.max(1, Math.round(naturalW * scale));
    const height = Math.max(1, Math.round(naturalH * scale));

    canvas.width = width;
    canvas.height = height;
    if (preserveAlpha) {
      ctx.clearRect(0, 0, width, height);
    } else {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
    }
    ctx.drawImage(img, 0, 0, width, height);

    for (const quality of qualitySteps) {
      let blob = await canvasToBlob(canvas, "image/webp", quality);
      let ext = "webp";

      // Fallback if browser didn't encode WebP
      if (!blob || blob.type !== "image/webp") {
        if (preserveAlpha) {
          blob = await canvasToBlob(canvas, "image/png", 1);
          ext = "png";
        } else {
          blob = await canvasToBlob(canvas, "image/jpeg", quality);
          ext = "jpg";
        }
      }

      if (!blob) continue;

      if (!bestBlob || blob.size < bestBlob.size) {
        bestBlob = blob;
        bestExt = ext;
      }

      if (blob.size <= targetMaxBytes) {
        // If original was already valid & smaller than compressed output, keep original
        if (file.size <= maxBytes && file.size <= blob.size) {
          return { file, wasCompressed: false };
        }
        const compressedFile = new File(
          [blob],
          replaceExtension(file.name, ext),
          {
            type:
              blob.type ||
              (ext === "webp"
                ? "image/webp"
                : ext === "png"
                ? "image/png"
                : "image/jpeg"),
            lastModified: Date.now(),
          }
        );
        return { file: compressedFile, wasCompressed: true };
      }
    }
  }

  if (bestBlob && bestBlob.size <= maxBytes) {
    const compressedFile = new File(
      [bestBlob],
      replaceExtension(file.name, bestExt),
      {
        type:
          bestBlob.type ||
          (bestExt === "webp"
            ? "image/webp"
            : bestExt === "png"
            ? "image/png"
            : "image/jpeg"),
        lastModified: Date.now(),
      }
    );
    return { file: compressedFile, wasCompressed: true };
  }

  if (file.size <= maxBytes) {
    return { file, wasCompressed: false };
  }

  throw new Error(
    `حجم الصورة كبير جداً (${formatFileSize(file.size)}) وتعذر ضغطها تحت 1 ميجابايت. يرجى اختيار صورة أصغر.`
  );
}

export async function prepareProductImageFile(
  file: File
): Promise<{ file: File; wasCompressed: boolean }> {
  const mime = inferMimeType(file);
  if (!PRODUCT_IMAGE_MIMES.has(mime)) {
    throw new Error(
      "صيغة الصورة غير مدعومة. الصيغ المسموحة: JPG، PNG، WebP، GIF."
    );
  }

  if (file.size > MAX_RAW_IMAGE_BYTES) {
    throw new Error(
      `حجم الصورة الأصلي كبير جداً (${formatFileSize(file.size)}). يرجى اختيار صورة أصغر من 15 ميجابايت.`
    );
  }

  return compressImageToUnderLimit(file, {
    maxBytes: MAX_UPLOAD_BYTES,
    maxDimension: 1400,
    preferSkipThresholdBytes: 350 * 1024,
  });
}

export async function prepareDepositReceiptFile(
  file: File
): Promise<{ file: File; wasCompressed: boolean }> {
  const mime = inferMimeType(file);

  if (mime === "application/pdf") {
    if (file.size > MAX_UPLOAD_BYTES) {
      throw new Error(
        `حجم ملف PDF (${formatFileSize(file.size)}) يتجاوز الحد الأقصى المسموح به (1 ميجابايت). يرجى ضغط الملف أو رفع صورة واضحة للسند.`
      );
    }
    return { file, wasCompressed: false };
  }

  if (!DEPOSIT_IMAGE_MIMES.has(mime)) {
    throw new Error(
      "صيغة الملف غير مدعومة. يرجى رفع صورة (JPG، PNG، WebP) أو ملف PDF بحجم لا يتجاوز 1 ميجابايت."
    );
  }

  if (file.size > MAX_RAW_IMAGE_BYTES) {
    throw new Error(
      `حجم الصورة الأصلي كبير جداً (${formatFileSize(file.size)}). يرجى اختيار صورة أصغر.`
    );
  }

  // Keep higher resolution (1600px) so receipt text & numbers remain sharp
  return compressImageToUnderLimit(file, {
    maxBytes: MAX_UPLOAD_BYTES,
    maxDimension: 1600,
    preferSkipThresholdBytes: 500 * 1024,
  });
}

export async function prepareStoreLogoFile(
  file: File
): Promise<{ file: File; wasCompressed: boolean }> {
  const mime = inferMimeType(file);
  if (!DEPOSIT_IMAGE_MIMES.has(mime)) {
    throw new Error(
      "صيغة الشعار غير مدعومة. الصيغ المسموحة: PNG، WebP، JPG."
    );
  }

  if (file.size > MAX_RAW_IMAGE_BYTES) {
    throw new Error(
      `حجم صورة الشعار كبير جداً (${formatFileSize(file.size)}). يرجى اختيار صورة أصغر من 15 ميجابايت.`
    );
  }

  return compressImageToUnderLimit(file, {
    maxBytes: MAX_UPLOAD_BYTES,
    maxDimension: 800,
    preferSkipThresholdBytes: 350 * 1024,
    preserveAlpha: true,
  });
}

export async function prepareStoreCoverFile(
  file: File
): Promise<{ file: File; wasCompressed: boolean }> {
  const mime = inferMimeType(file);
  if (!DEPOSIT_IMAGE_MIMES.has(mime)) {
    throw new Error(
      "صيغة صورة الغلاف غير مدعومة. الصيغ المسموحة: JPG، PNG، WebP."
    );
  }

  if (file.size > MAX_RAW_IMAGE_BYTES) {
    throw new Error(
      `حجم صورة الغلاف كبير جداً (${formatFileSize(file.size)}). يرجى اختيار صورة أصغر من 15 ميجابايت.`
    );
  }

  return compressImageToUnderLimit(file, {
    maxBytes: MAX_UPLOAD_BYTES,
    maxDimension: 1800,
    preferSkipThresholdBytes: 450 * 1024,
  });
}
