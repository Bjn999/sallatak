import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  deleteR2Objects,
  extractR2KeyFromPublicUrl,
  isR2ServerConfigured,
} from "@/lib/r2-server";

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
    return NextResponse.json({ ok: true, deleted: 0, skipped: "not_configured" });
  }

  const user = await resolveAuthenticatedUser(req);
  if (!user) {
    return NextResponse.json({ error: "غير مصرح." }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as {
    urls?: unknown;
  } | null;

  const rawUrls = Array.isArray(body?.urls)
    ? body.urls.filter((u): u is string => typeof u === "string" && u.trim().length > 0)
    : [];

  if (rawUrls.length === 0) {
    return NextResponse.json({ ok: true, deleted: 0 });
  }

  const allowedPrefixes = [
    `product-images/${user.id}/`,
    `store-assets/${user.id}/`,
  ];

  // حماية أمنية: لا يُسمح إلا بحذف الملفات التي تخص هذا المستخدم فقط
  const keysToDelete = Array.from(
    new Set(
      rawUrls
        .map((url) => extractR2KeyFromPublicUrl(url))
        .filter(
          (key): key is string =>
            typeof key === "string" &&
            allowedPrefixes.some((prefix) => key.startsWith(prefix))
        )
    )
  ).slice(0, 30);

  if (keysToDelete.length === 0) {
    return NextResponse.json({ ok: true, deleted: 0 });
  }

  try {
    const result = await deleteR2Objects(keysToDelete);
    return NextResponse.json({ ok: true, ...result });
  } catch (err: unknown) {
    console.error("R2 delete error:", err);
    return NextResponse.json(
      { ok: false, error: "تعذر حذف الملفات من التخزين." },
      { status: 500 }
    );
  }
}
