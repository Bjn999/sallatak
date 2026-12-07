import { NextResponse } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";

function resolveBaseUrl(request: Request, fallbackOrigin: string): string {
  const isLocalEnv = process.env.NODE_ENV === "development";
  if (isLocalEnv) return fallbackOrigin;

  const forwardedHost = request.headers.get("x-forwarded-host");
  const forwardedProto = request.headers.get("x-forwarded-proto") || "https";
  if (forwardedHost) {
    return `${forwardedProto}://${forwardedHost}`;
  }
  return fallbackOrigin;
}

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const authError = searchParams.get("error");
  const rawNext = searchParams.get("next") ?? "/";

  // حماية ضد ثغرة Open Redirect: السماح فقط بالمسارات الداخلية النسبية
  const safeNext =
    rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : "/";

  const baseUrl = resolveBaseUrl(request, origin);

  if (authError) {
    return NextResponse.redirect(`${baseUrl}/auth/auth-code-error`);
  }

  const supabase = await createClient();

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      // في حالة توثيق البريد الجديد، نُنهي الجلسة المؤقتة حتى يسجل المستخدم دخوله بنفسه من صفحة الدخول
      if (safeNext === "/auth/verified") {
        await supabase.auth.signOut();
      }
      return NextResponse.redirect(`${baseUrl}${safeNext}`);
    }

    // في حال فتح رابط التفعيل من جهاز أو متصفح آخر (بدون PKCE verifier):
    // يكون Supabase قد وثّق البريد فعلاً قبل التحويل، فنوجّه المستخدم لصفحة نجاح التوثيق ليسجّل دخوله
    const msg = (error.message || "").toLowerCase();
    if (
      safeNext === "/auth/verified" &&
      (msg.includes("code verifier") || msg.includes("flow state"))
    ) {
      return NextResponse.redirect(`${baseUrl}/auth/verified`);
    }
  } else if (tokenHash && type) {
    const { error } = await supabase.auth.verifyOtp({
      type,
      token_hash: tokenHash,
    });
    if (!error) {
      if (safeNext === "/auth/verified") {
        await supabase.auth.signOut();
      }
      return NextResponse.redirect(`${baseUrl}${safeNext}`);
    }
  }

  return NextResponse.redirect(`${baseUrl}/auth/auth-code-error`);
}
