/**
 * يعيد الـ base host بدون أي subdomain
 * مثال: "bjn-store.localhost:3001" → "localhost:3001"
 * مثال: "bjn-store.mydomain.com" → "mydomain:com"
 */
export function getBaseHost(): string {
  if (typeof window === "undefined") return "";
  const host = window.location.host; // e.g. "bjn-store.localhost:3001"
  const parts = host.split(".");
  // إذا كان localhost:PORT (جزءان بعد الفصل)
  // localhost:3001 → ["localhost:3001"] → جزء واحد → لا subdomain
  // bjn-store.localhost:3001 → ["bjn-store", "localhost:3001"] → جزءان
  // bjn-store.mydomain.com → ["bjn-store", "mydomain", "com"] → ثلاثة
  if (parts.length <= 1) return host; // already base
  return parts.slice(1).join(".");
}

/**
 * يبني رابط الـ dashboard للمتجر مع الـ subdomain الصحيح
 */
export function buildTenantDashboardUrl(slug: string, path = "/dashboard"): string {
  if (typeof window === "undefined") return path;
  const baseHost = getBaseHost();
  return `${window.location.protocol}//${slug}.${baseHost}${path}`;
}
