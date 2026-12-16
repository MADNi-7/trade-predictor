// Keeps a copy of everything seen, so the app still opens with the last prices when there is no internet.
const STORE = "bhaav";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", event => {
  if (event.request.method !== "GET" || !event.request.url.startsWith(self.location.origin)) return;
  event.respondWith(fetch(event.request).then(reply => {
    if (reply.ok) {
      const copy = reply.clone();
      event.waitUntil(caches.open(STORE).then(store => store.put(event.request, copy)));
    }
    return reply;
  }).catch(async problem => {
    const copy = await caches.match(event.request);
    if (copy) return copy;
    throw problem;
  }));
});
