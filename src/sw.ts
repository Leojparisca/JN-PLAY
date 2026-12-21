/// <reference lib="webworker" />
import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching';

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: Array<{ url: string; revision?: string | null }> };

precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

function safeUrl(value: unknown): string {
  try {
    const url = new URL(typeof value === 'string' ? value : './', self.registration.scope);
    return url.origin === self.location.origin && url.href.startsWith(self.registration.scope)
      ? url.href : self.registration.scope;
  } catch { return self.registration.scope; }
}

self.addEventListener('push', event => {
  let payload: Record<string, unknown> = {};
  try { payload = event.data?.json() ?? {}; } catch { /* use safe defaults */ }
  event.waitUntil(self.registration.showNotification(
    typeof payload.title === 'string' ? payload.title : 'JN PLAY',
    {
      body: typeof payload.body === 'string' ? payload.body : 'Tienes una nueva notificación.',
      icon: new URL('icons/icon-192x192.png', self.registration.scope).href,
      badge: new URL('icons/icon-192x192.png', self.registration.scope).href,
      tag: typeof payload.tag === 'string' ? payload.tag : undefined,
      data: { url: safeUrl(payload.url) },
    },
  ));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = safeUrl(event.notification.data?.url);
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const existing = windows.find(client => client.url.startsWith(self.registration.scope));
    if (existing) { await existing.navigate(url); await existing.focus(); }
    else await self.clients.openWindow(url);
  })());
});
