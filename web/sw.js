const CACHE = 'mmrv-shell-__VERSION__'
const FILES = __FILES__
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)))
})
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith('mmrv-shell-') && key !== CACHE) await caches.delete(key)
      }
      await self.clients.claim()
    })()
  )
})
self.addEventListener('fetch', (event) => {
  const req = event.request,
    url = new URL(req.url)
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return
  const cached = async (path) => (await caches.open(CACHE)).match(path)
  if (req.mode === 'navigate' && ['/', '/owner'].includes(url.pathname)) {
    // An explicit Access denial or login redirect always goes to the browser.
    event.respondWith(fetch(req).catch(() => cached(url.pathname === '/owner' ? '/truck.html' : '/index.html')))
  } else if (FILES.includes(url.pathname) && !url.search) {
    event.respondWith(cached(url.pathname).then((hit) => hit || fetch(req)))
  }
})
