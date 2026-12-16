import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  createR2PresignedPutUrl,
  isR2ServerConfigured,
} from "@/lib/r2-server";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ALLOWED_FOLDERS = new Set(["product-images", "store-assets"]);
const ALLOWED_EXTS = new Set(["webp", "jpg", "jpeg", "png", "gif"]);
const ALLOWED_PREFIXES = new Set(["logo", "cover"]);

async function resolveAuthenticatedUser(
  req: Request
): Promise<{ id: string } | null> {
  const authHeader = req.headers.get("authorization") || "";
  if (authHeader.toLowerCase().startsWith("bearer ")) {
    const jwt = authHeader.slice(7).trim();
    const adminDb = createAdminClient();
    if (jwt.length > 20 && adminDb) {
      const { data, error } = await adminDb.auth.getUser(jwt);
      if (!error && data.user) {
        return { id: data.user.id };
      }
    }
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user ? { id: user.id } : null;
}

export async function POST(req: Request) {
  if (!isR2ServerConfigured()) {
    return NextResponse.json({ configured: false });
  }

  const user = await resolveAuthenticatedUser(req);
  if (!user) {
    return NextResponse.json({ error: "يجب تسجيل الدخول أولاً." }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as {
    folder?: unknown;
    storeId?: unknown;
    extension?: unknown;
    contentType?: unknown;
    prefix?: unknown;
  } | null;

  const folder = typeof body?.folder === "string" ? body.folder.trim() : "";
  const storeId = typeof body?.storeId === "string" ? body.storeId.trim() : "";
  const rawExt =
    typeof body?.extension === "string"
      ? body.extension.trim().toLowerCase().replace(/^\./, "")
      : "webp";
  const contentType =
    typeof body?.contentType === "string" ? body.contentType.trim().toLowerCase() : "";
  const prefix =
    typeof body?.prefix === "string" ? body.prefix.trim().toLowerCase() : "";

  if (!ALLOWED_FOLDERS.has(folder)) {
    return NextResponse.json({ error: "مجلد التخزين غير مدعوم." }, { status: 400 });
  }

  if (!UUID_REGEX.test(storeId)) {
    return NextResponse.json({ error: "معرّف المتجر غير صالح." }, { status: 400 });
  }

  if (!ALLOWED_EXTS.has(rawExt)) {
    return NextResponse.json({ error: "صيغة الصورة غير مدعومة." }, { status: 400 });
  }

  if (contentType && !contentType.startsWith("image/")) {
    return NextResponse.json({ error: "نوع الملف غير مدعوم." }, { status: 400 });
  }

  // التحقق أن المستخدم يملك هذا المتجر فعلياً
  const adminDb = createAdminClient();
  if (adminDb) {
    const { data: storeRow } = await adminDb
      .from("stores")
      .select("id, owner_id")
      .eq("id", storeId)
      .maybeSingle();

    if (!storeRow || storeRow.owner_id !== user.id) {
      return NextResponse.json(
        { error: "غير مصرح برفع ملفات لهذا المتجر." },
        { status: 403 }
      );
    }
  } else {
    const supabase = await createClient();
    const { data: storeRow } = await supabase
      .from("stores")
      .select("id")
      .eq("id", storeId)
      .eq("owner_id", user.id)
      .maybeSingle();

    if (!storeRow) {
      return NextResponse.json(
        { error: "غير مصرح برفع ملفات لهذا المتجر." },
        { status: 403 }
      );
    }
  }

  const rand = crypto.randomBytes(4).toString("hex");
  const safePrefix =
    folder === "store-assets" && ALLOWED_PREFIXES.has(prefix)
      ? `${prefix}-`
      : "";
  const key = `${folder}/${user.id}/${storeId}/${safePrefix}${Date.now()}-${rand}.${rawExt}`;

  try {
    const presigned = createR2PresignedPutUrl({
      key,
      expiresInSeconds: 120,
    });
    return NextResponse.json({
      configured: true,
      ...presigned,
    });
  } catch (err: unknown) {
    console.error("R2 presign error:", err);
    return NextResponse.json(
      { error: "تعذر تجهيز رابط الرفع لخدمة التخزين." },
      { status: 500 }
    );
  }
}
