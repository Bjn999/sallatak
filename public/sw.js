// This is an empty service worker to prevent 404 errors in development.
// It will unregister any previous service workers (from other projects on localhost:3000)

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', () => {
  self.registration.unregister()
    .then(() => self.clients.matchAll())
    .then((clients) => {
      clients.forEach((client) => client.navigate(client.url));
    });
});
