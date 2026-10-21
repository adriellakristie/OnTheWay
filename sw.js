// OnTheWay service worker
// - App files: network-first, so new deploys show up on the next launch,
//   with the cached copy as an offline fallback.
// - Versioned CDN libraries (Mapbox GL, Turf, fonts): cache-first.
// - Live data (Mapbox APIs, map tiles, OpenStreetMap, MTA live arrivals): never cached here —
//   routes and restaurants must be fresh, and Mapbox's terms restrict caching.
// Bump CACHE_VERSION when the list of app files changes.
const CACHE_VERSION = 'v4';
const APP_CACHE = `ontheway-app-${CACHE_VERSION}`;
const LIB_CACHE = `ontheway-libs-${CACHE_VERSION}`;

const APP_SHELL = [
    '/',
    '/index.html',
    '/manifest.webmanifest',
    '/css/styles.css',
    '/intro.css',
    '/app.js',
    '/js/config.js',
    '/js/trip-options.js',
    '/js/nyc-borough-geojson.js',
    '/js/borough-utils.js',
    '/js/mapbox-api.js',
    '/js/mta-live.js',
    '/js/subway-router.js',
    '/data/subway-graph.json',
    '/js/map-manager.js',
    '/js/ui-manager.js',
    '/js/autocomplete.js',
    '/js/restaurant-sources.js',
    '/logo-runner.png',
    '/logo-runner2.png',
    '/logo-burger.png',
    '/icons/icon-192.png',
    '/icons/apple-touch-icon.png'
];

// Fetched during install, so even the second launch doesn't re-download
// ~500KB of libraries (otherwise they'd only be cached once a page load
// goes through this worker — i.e. on the third launch).
const LIBS = [
    'https://api.mapbox.com/mapbox-gl-js/v3.3.0/mapbox-gl.js',
    'https://api.mapbox.com/mapbox-gl-js/v3.3.0/mapbox-gl.css',
    'https://unpkg.com/@turf/turf@6.5.0/turf.min.js'
];

const LIB_HOSTS = ['unpkg.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];
const isMapboxLibrary = url => url.host === 'api.mapbox.com' && url.pathname.startsWith('/mapbox-gl-js/');

self.addEventListener('install', event => {
    event.waitUntil(Promise.all([
        caches.open(APP_CACHE).then(cache => cache.addAll(APP_SHELL)),
        // Best effort: a CDN hiccup shouldn't stop the app from installing
        caches.open(LIB_CACHE).then(cache => cache.addAll(LIBS)).catch(() => {})
    ]));
    self.skipWaiting();
});

self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys()
            .then(keys => Promise.all(
                keys.filter(k => k.startsWith('ontheway-') && k !== APP_CACHE && k !== LIB_CACHE)
                    .map(k => caches.delete(k))
            ))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', event => {
    const { request } = event;
    if (request.method !== 'GET') return;
    const url = new URL(request.url);

    if (url.origin === self.location.origin) {
        event.respondWith(networkFirst(request));
    } else if (LIB_HOSTS.includes(url.host) || isMapboxLibrary(url)) {
        event.respondWith(cacheFirst(request));
    }
    // Everything else (APIs, tiles) goes straight to the network.
});

async function networkFirst(request) {
    const cache = await caches.open(APP_CACHE);
    try {
        const response = await fetch(request);
        if (response.ok) cache.put(request, response.clone());
        return response;
    } catch (error) {
        const cached = await cache.match(request, { ignoreSearch: true });
        if (cached) return cached;
        if (request.mode === 'navigate') return cache.match('/index.html');
        throw error;
    }
}

async function cacheFirst(request) {
    const cache = await caches.open(LIB_CACHE);
    const cached = await cache.match(request);
    if (cached) return cached;
    const response = await fetch(request);
    if (response.ok || response.type === 'opaque') cache.put(request, response.clone());
    return response;
}
