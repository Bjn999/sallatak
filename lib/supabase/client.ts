import { createBrowserClient } from "@supabase/ssr";

function getCookieDomain() {
  if (typeof window !== "undefined") {
    const hostname = window.location.hostname;
    if (hostname.includes("localhost")) return "localhost";
    const parts = hostname.split(".");
    return parts.length >= 2 ? `.${parts.slice(-2).join(".")}` : hostname;
  }
  return undefined;
}

export function createClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("Supabase غير مهيأ. أضف مفاتيح البيئة أولاً.");
  
  return createBrowserClient(url, key, {
    cookieOptions: {
      domain: getCookieDomain(),
      path: "/",
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
    }
  });
}
