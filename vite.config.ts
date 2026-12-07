import { defineConfig, type Plugin } from 'vite';
import tailwindcss from '@tailwindcss/vite';

/** Hash determinista FNV-1a de 32 bits sin dependencias de Node para versionar el caché PWA. */
function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function buildServiceWorkerSource(cacheName: string, precacheUrls: readonly string[]): string {
  const serializedUrls = JSON.stringify(precacheUrls, null, 2);
  return `/* Mapa Interactivo ITSCe · Service Worker Offline-First (${cacheName}) */
const CACHE_NAME = ${JSON.stringify(cacheName)};
const CACHE_PREFIX = 'itsce-pwa-';
const PRECACHE_URLS = ${serializedUrls};

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

function isCacheFirstAsset(pathname) {
  return (
    pathname === '/imagenes/mapa.webp' ||
    pathname.startsWith('/imagenes/') ||
    pathname.startsWith('/assets/')
  );
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response && response.ok) {
    cache.put(request, response.clone());
  }
  return response;
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  const networkPromise = fetch(request)
    .then((response) => {
      if (response && response.ok) {
        cache.put(request, response.clone());
      }
      return response;
    })
    .catch(() => null);
  if (cached) return cached;
  const fresh = await networkPromise;
  if (fresh) return fresh;
  return new Response('Sin conexión', { status: 503 });
}

async function navigationNetworkFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      cache.put('/index.html', response.clone());
    }
    return response;
  } catch {
    const fallback = (await cache.match('/index.html')) || (await cache.match('/'));
    return fallback || new Response('Aplicación sin conexión', { status: 503 });
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Imágenes públicas de Supabase Storage: Stale-While-Revalidate para carga rápida/offline
  if (
    url.hostname.endsWith('.supabase.co') &&
    url.pathname.startsWith('/storage/v1/object/public/')
  ) {
    event.respondWith(staleWhileRevalidate(request));
    return;
  }

  // Network-Only estricto para endpoints Serverless (/api/*), Supabase REST/Auth o dominios externos:
  // jamás cachear respuestas dinámicas o de IA encima de CampusRepository / Supabase Auth.
  if (
    url.pathname.startsWith('/api/') ||
    url.hostname.endsWith('.supabase.co') ||
    url.origin !== self.location.origin
  ) {
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(navigationNetworkFirst(request));
    return;
  }

  if (isCacheFirstAsset(url.pathname)) {
    event.respondWith(cacheFirst(request));
    return;
  }

  event.respondWith(staleWhileRevalidate(request));
});
`;
}

function itscePwaPlugin(): Plugin {
  return {
    name: 'itsce-pwa-sw',
    apply: 'build',
    generateBundle(_options, bundle) {
      const bundleAssets = Object.keys(bundle)
        .filter((file) => /\.(?:js|css|html)$/i.test(file) && file !== 'sw.js')
        .sort()
        .map((file) => `/${file}`);

      const staticPublicAssets = [
        '/',
        '/index.html',
        '/manifest.webmanifest',
        '/imagenes/mapa.webp',
        '/imagenes/mascota1.webp',
        '/imagenes/mascota2.webp',
        '/iconos/favicon.svg',
        '/iconos/icon-192.png',
        '/iconos/icon-512.png',
        '/iconos/icon-maskable-512.png',
        '/iconos/apple-touch-icon.png',
      ];

      const precacheUrls = Array.from(new Set([...staticPublicAssets, ...bundleAssets]));
      const versionHash = fnv1aHex(precacheUrls.join('|'));
      const cacheName = `itsce-pwa-${versionHash}`;

      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: buildServiceWorkerSource(cacheName, precacheUrls),
      });
    },
  };
}

export default defineConfig({
  plugins: [tailwindcss(), itscePwaPlugin()],
});
