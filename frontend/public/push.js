const CACHE = 'medicinemap-shell-1'
const offlineFiles = [
  '/offline.html',
  '/medicine-192.png',
  '/medicine-512.png',
  '/medicine-mask.png',
]
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(offlineFiles)),
  )
})
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith('medicinemap-shell-') && key !== CACHE)
          await caches.delete(key)
      await self.clients.claim()
    })(),
  )
})
self.addEventListener('message', (event) => {
  if (event.data === 'activate-update') event.waitUntil(self.skipWaiting())
})
self.addEventListener('fetch', (event) => {
  const req = event.request
  const url = new URL(req.url)
  if (
    req.method !== 'GET' ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/api/')
  )
    return
  if (offlineFiles.includes(url.pathname) && !url.search) {
    event.respondWith(caches.match(req).then((cached) => cached || fetch(req)))
  } else if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req, { cache: 'no-store' }).catch(() =>
        caches.match('/offline.html'),
      ),
    )
  }
})
self.addEventListener('push', (event) => {
  event.waitUntil(
    self.registration.showNotification('MedicineMap', {
      body: 'An availability report changed. Open MedicineMap to review it.',
      tag: 'availability',
      icon: '/medicine-192.png',
    }),
  )
})
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(self.clients.openWindow('/saved'))
})
