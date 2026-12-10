// Sallatak (سلتك) PWA Service Worker (Offline Cache + Web Push Notifications)
const CACHE_NAME = "sallatak-pwa-v2";
const OFFLINE_URL = "/offline.html";
const DEFAULT_ICON = "/brand-logos/icon-png/sallatak-icon-192x192.png";

const PRECACHE_ASSETS = [
  OFFLINE_URL,
  DEFAULT_ICON,
  "/brand-logos/icon-png/sallatak-icon-512x512.png",
  "/brand-logos/icon-png/sallatak-icon-180x180.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((oldKey) => caches.delete(oldKey))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;

  // Ignore non-GET requests (mutations, uploads, RPC calls)
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // Only handle same-origin requests; never intercept Supabase/external APIs
  if (url.origin !== self.location.origin) return;

  // Never cache auth callback or API endpoints
  if (url.pathname.startsWith("/auth/") || url.pathname.startsWith("/api/")) {
    return;
  }

  // Page navigations: Network-First with graceful Arabic offline fallback
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => {
        const cachedOffline = await caches.match(OFFLINE_URL);
        if (cachedOffline) return cachedOffline;
        return new Response("أنت غير متصل بالإنترنت حالياً.", {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        });
      })
    );
    return;
  }

  // Static Next.js assets & brand logos: Stale-While-Revalidate
  const isStaticAsset =
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/brand-logos/") ||
    /\.(?:png|jpg|jpeg|webp|svg|ico|woff2?)$/i.test(url.pathname);

  if (isStaticAsset) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request);
        const networkPromise = fetch(request)
          .then((response) => {
            if (response && response.status === 200) {
              cache.put(request, response.clone());
            }
            return response;
          })
          .catch(() => undefined);

        return cached || (await networkPromise) || Response.error();
      })
    );
  }
});

// ============================================================================
// Web Push Notifications (Background Alerts for Merchants & Admins)
// ============================================================================
self.addEventListener("push", (event) => {
  let payload = {
    title: "سلتك",
    body: "لديك إشعار جديد في سلتك.",
    url: "/dashboard",
    tag: "sallatak-notification",
    icon: DEFAULT_ICON,
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === "object") {
        payload = {
          title: typeof parsed.title === "string" && parsed.title ? parsed.title : payload.title,
          body: typeof parsed.body === "string" && parsed.body ? parsed.body : payload.body,
          url: typeof parsed.url === "string" && parsed.url ? parsed.url : payload.url,
          tag: typeof parsed.tag === "string" && parsed.tag ? parsed.tag : payload.tag,
          icon: typeof parsed.icon === "string" && parsed.icon ? parsed.icon : DEFAULT_ICON,
        };
      }
    } catch {
      const text = event.data.text();
      if (text) payload.body = text;
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: payload.icon,
      badge: DEFAULT_ICON,
      dir: "rtl",
      lang: "ar",
      tag: payload.tag,
      renotify: true,
      vibrate: [160, 80, 160],
      data: { url: payload.url },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const targetPath =
    (event.notification.data && event.notification.data.url) || "/dashboard";
  const targetUrl = new URL(targetPath, self.location.origin).href;

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then(async (clientList) => {
        for (const client of clientList) {
          if (client.url.startsWith(self.location.origin) && "focus" in client) {
            await client.focus();
            if ("navigate" in client && client.url !== targetUrl) {
              try {
                await client.navigate(targetUrl);
              } catch {
                // تجاهل إذا لم يدعم المتصفح التنقل البرمجي
              }
            }
            return;
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
      })
  );
});
