// no-cache: a böngésző mindig rákérdez az új változatra, így nem keveredhet régi és új fájl.
// Az alkalmazás fájljait tárolja, adatot soha. Hálózat az első, a tár csak kapcsolat nélkül szolgál ki.
const C = 'en-v2', F = ['./', 'app.css', 'app.js', 'tax.js', 'num.js', 'merge.js', 'store.js', 'xlsx.js', 'icon.svg', '../config.js', '../fonts/fonts.css'];
self.addEventListener('install', e => e.waitUntil(caches.open(C).then(c => c.addAll(F)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('en-') && x !== C).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  const key = e.request.mode === 'navigate' ? './' : e.request;
  e.respondWith(fetch(e.request, e.request.mode === 'navigate' ? {} : { cache: 'no-cache' }).then(r => { if (r.ok && !u.search) { const k = r.clone(); e.waitUntil(caches.open(C).then(c => c.put(key, k))); } return r; }).catch(async () => (await caches.match(key)) ?? Response.error()));
});
