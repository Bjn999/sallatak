import { NextRequest, NextResponse } from "next/server";

export function middleware(request: NextRequest) {
  const host = request.headers.get("host") || "";
  const url = request.nextUrl.clone();

  // استخراج الـ subdomain من الـ host
  // أمثلة:
  //   bjn-store.localhost:3000  → subdomain = "bjn-store"
  //   bjn-store.mydomain.com    → subdomain = "bjn-store"
  //   localhost:3000            → لا subdomain
  //   mydomain.com              → لا subdomain

  const hostname = host.split(":")[0]; // إزالة البورت: "bjn-store.localhost"
  const parts = hostname.split(".");   // ["bjn-store", "localhost"]

  // إذا كان هناك subdomain حقيقي (أكثر من جزء)
  // ونستبعد "www" و أي subdomain من www.domain.com شكل ثلاثي
  const isLocalhost = parts[parts.length - 1] === "localhost";
  const isProduction = parts.length >= 3 && !isLocalhost; // e.g. bjn.mydomain.com
  const isLocalhostSubdomain = parts.length >= 2 && isLocalhost; // e.g. bjn.localhost

  if (isLocalhostSubdomain || isProduction) {
    const subdomain = parts[0];

    // تجنّب إعادة الكتابة إذا كنا بالفعل في مسار /tenant/
    if (!url.pathname.startsWith("/tenant/")) {
      url.pathname = `/tenant/${subdomain}${url.pathname}`;
      return NextResponse.rewrite(url);
    }
  }

  return NextResponse.next();
}

export const config = {
  // تطبيق الـ middleware على كل المسارات عدا _next والملفات الثابتة
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
