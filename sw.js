const CACHE = 'sajada-shell-v11';
// Quran text never changes, so it lives in its own cache that survives app updates.
const QURAN_CACHE = 'sajada-quran-v1';
const KEEP = [CACHE, QURAN_CACHE];
const SHELL = ['/', '/index.html', '/baca.html', '/styles.css', '/app.js', '/prayer-calc.js', '/quran.js', '/manifest.webmanifest', '/icon.svg'];
const QURAN_ORIGIN = 'https://api.alquran.cloud';
// Keep in sync with surahUrl in quran.js: Al-Kahfi (18) and Yasin (36).
const QURAN_URLS = [18, 36].map((surah) => `${QURAN_ORIGIN}/v1/surah/${surah}/editions/quran-uthmani,en.transliteration,id.indonesian`);

// Some hosts (Cloudflare Pages) redirect /index.html to / and /baca.html to /baca.
// A redirected response cannot answer a page navigation, so store a plain copy.
async function storable(response) {
  if (!response.redirected) return response;
  return new Response(await response.blob(), { status: response.status, statusText: response.statusText, headers: response.headers });
}

async function precacheShell() {
  const cache = await caches.open(CACHE);
  await Promise.all(SHELL.map(async (url) => {
    const response = await fetch(url, { cache: 'reload' });
    if (!response.ok) throw new Error(`Precache failed: ${url}`);
    await cache.put(url, await storable(response));
  }));
}

// Best effort: if the Quran API is unreachable now, the reader saves each surah when it is opened.
async function precacheQuran() {
  const cache = await caches.open(QURAN_CACHE);
  await Promise.all(QURAN_URLS.map(async (url) => {
    if (await cache.match(url)) return;
    try {
      const response = await fetch(url);
      if (!response.ok) return;
      const body = await response.clone().json();
      if (body?.code === 200 && Array.isArray(body.data) && body.data.length >= 3) await cache.put(url, response);
    } catch { /* offline during install */ }
  }));
}

self.addEventListener('install', (event) => {
  event.waitUntil(Promise.all([precacheShell(), precacheQuran()]).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => !KEEP.includes(key)).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

async function quranResponse(request) {
  const cache = await caches.open(QURAN_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) cache.put(request, response.clone());
  return response;
}

async function appResponse(request, url) {
  // Query strings (?surah=18, ?v=2) do not change these static files.
  const cached = await caches.match(request, { ignoreSearch: true })
    || (!/\.[a-z0-9]+$/i.test(url.pathname) && url.pathname !== '/' ? await caches.match(`${url.pathname.replace(/\/$/, '')}.html`) : undefined);
  if (cached) return cached;
  try {
    const response = await fetch(request);
    if (response.ok) {
      const copy = await storable(response.clone());
      caches.open(CACHE).then((cache) => cache.put(request, copy));
    }
    return response;
  } catch (error) {
    if (request.mode === 'navigate') return caches.match('/');
    throw error;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin === QURAN_ORIGIN && QURAN_URLS.includes(url.href)) { event.respondWith(quranResponse(request)); return; }
  if (url.origin !== self.location.origin) return;
  event.respondWith(appResponse(request, url));
});
