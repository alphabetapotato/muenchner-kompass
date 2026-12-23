// Change VERSION with every upload. Phones then offer the update.
const VERSION = '0.12.0';
const SHELL = `mkapp-${VERSION}`;
const TILES = 'mktiles-1';
const PICS = 'mkpics-1', PHOTOS = 'https://upload.wikimedia.org/', MAX_PICS = 800;
const MAX_AGE = 30 * 864e5, MAX_TILES = 3000;
const FILES = ['./', './index.html', './manifest.json', './icon-192.png', './icon-512.png', './icon-maskable-512.png',
  ...['app.css', 'maplibre-gl.css', 'maplibre-gl.js', 'mvt.js', 'icons.js', 'geo.js', 'store.js', 'tiles.js', 'match.js', 'route.js', 'extra.js', 'guide.js', 'kindl.js', 'explore.js', 'map.js', 'ui.js', 'pics.js', 'learn.js', 'walk.js', 'main.js',
    'districts.json', 'transit.json', 'places.json', 'pics.json', 'open-sans-400.woff2', 'open-sans-600.woff2', 'roboto-condensed-700.woff2'].map((f) => `./core/${f}`)];
const SHELL_URLS = new Set(FILES.map((f) => new URL(f, self.location).href));

// Districts that were downloaded on request are refreshed with every new version.
async function packs() {
  const c = await caches.open('mkpacks-1');
  for (const k of await c.keys()) try { const r = await fetch(k.url, { cache: 'reload' }); if (r.ok) await c.put(k.url, r); } catch {}
}
self.addEventListener('install', (e) => e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(packs)));
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('mkapp-') && k !== SHELL) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('message', (e) => e.data === 'SKIP_WAITING' && self.skipWaiting());

const stamp = async (r) => { const h = new Headers(r.headers); h.delete('content-encoding'); h.set('x-saved', Date.now()); return new Response(r.status === 204 ? null : await r.blob(), { status: r.status, headers: h }); };

async function mapFile(req) {
  const c = await caches.open(TILES);
  // The tile address contains a data date that changes weekly; store by position instead.
  const m = req.url.match(/\/(\d+)\/(\d+)\/(\d+)\.pbf/);
  const font = req.url.includes('/fonts/');
  const key = m && !font ? `https://tiles.local/${m[1]}/${m[2]}/${m[3]}` : req.url;
  const old = await c.match(key);
  if (old && (font || (m && Date.now() - old.headers.get('x-saved') < MAX_AGE))) return old;
  try {
    const r = await fetch(req);
    if (r.ok) { await c.put(key, await stamp(r.clone())); trim(c); }
    return r.ok || !old ? r : old;
  } catch (err) { if (old) return old; throw err; }
}
let n = 0;
async function trim(c) {
  if (++n % 100) return;
  const k = await c.keys();
  if (k.length > MAX_TILES) await Promise.all(k.slice(0, k.length - MAX_TILES + 300).map((x) => c.delete(x)));
}

// Photos never change under the same address, so the first copy is kept.
async function photo(url) {
  const c = await caches.open(PICS), old = await c.match(url);
  if (old) return old;
  const r = await fetch(url, { mode: 'cors', credentials: 'omit' });
  if (r.ok) { await c.put(url, r.clone()); const k = await c.keys(); if (k.length > MAX_PICS) await Promise.all(k.slice(0, 50).map((x) => c.delete(x))); }
  return r;
}

self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (e.request.url.startsWith(PHOTOS) && e.request.mode === 'cors') return e.respondWith(photo(e.request.url));
  if (u.hostname === 'tiles.openfreemap.org') return e.respondWith(mapFile(e.request));
  u.search = ''; u.hash = '';
  if (SHELL_URLS.has(u.href)) e.respondWith(caches.open(SHELL).then((c) => c.match(u.href)).then((r) => r || fetch(e.request)));
});
