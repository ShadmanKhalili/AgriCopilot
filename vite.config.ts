import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(({mode}) => {
  return {
    // SECURITY: Never inline GEMINI_API_KEY (or any server secret) into the client
    // bundle. AI calls go through /api/ai-proxy and the ephemeral Live token route,
    // which read process.env.GEMINI_API_KEY at runtime on the server only.
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['icon.svg', 'apple-touch-icon.png', 'pwa-192x192.png', 'pwa-512x512.png'],
        manifest: {
          id: '/',
          name: "Agri-Copilot Bangladesh",
          short_name: 'AgriCopilot',
          description: "Crop doctor, weather and market prices for farmers across Bangladesh",
          theme_color: '#064e3b',
          background_color: '#064e3b',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          // In production only precache the static assets. Precaching every vendor
          // chunk previously made the service worker download ~2.8 MB before the
          // app was usable, which is a serious problem for farmers on slow rural
          // connections. Hashed assets are cached on demand at runtime instead.
          // In dev the output dir contains no built assets, so keep the full glob
          // there (otherwise workbox warns about an unmatched pattern).
          //
          // NOTE: `index.html` is deliberately NOT precached. Workbox registers
          // the precache route BEFORE the runtime routes, and its
          // `directoryIndex` mapping makes a navigation to `/` match the
          // precached `/index.html`. The precached copy is served cache-first,
          // so right after a deploy the browser hands the farmer the OLD
          // index.html — which points at hashed chunks the deploy already
          // deleted. The browser then asks for a chunk that no longer exists,
          // the app never boots, and the farmer is stuck on the "app has been
          // updated" screen with no way forward. With `navigateFallback: null`
          // the navigate runtime route below (network-first) is the only thing
          // that answers `/`, and it always returns the HTML that matches the
          // deployed chunks. Offline still works: the same route caches the
          // navigation response in `agri-app-shell` and serves it when the
          // network is gone.
          globPatterns: mode === 'production'
            ? ['**/*.{css,ico,png,svg,woff,woff2}']
            : ['**/*.{js,css,ico,png,svg,woff,woff2}'],
          globIgnores: ['**/node_modules/**'],
          maximumFileSizeToCacheInBytes: 2 * 1024 * 1024,
          // NOTE: `navigateFallback` is deliberately disabled (vite-plugin-pwa
          // defaults it to 'index.html'). It registers a cache-first
          // NavigationRoute, so after a deploy the service worker keeps
          // serving the *old* index.html from its precache — and that old HTML
          // points at hashed chunks that the deploy has already deleted. The
          // browser then asks for a chunk that no longer exists, Netlify's SPA
          // fallback answers with `index.html` and `text/html`, and the browser
          // tries to execute HTML as JavaScript: a blank white screen, no
          // error, for the farmer. Navigations are handled network-first
          // below, so a farmer always gets the HTML that matches the deployed
          // chunks.
          navigateFallback: null,
          cleanupOutdatedCaches: true,
          // Phone notifications (push and tap handlers) live in public/push-sw.js.
          importScripts: ['push-sw.js'],
          runtimeCaching: [
            {
              // App-shell navigations: always prefer the fresh HTML from the
              // network, and fall back to the cached copy when the farmer is
              // offline or the network is too slow. A generous timeout keeps
              // a slow rural connection on the *fresh* shell rather than
              // falling back to a stale one.
              // Only the app's own pages: robots.txt or an /api address opened in the
              // browser must not take the place of the kept page.
              urlPattern: ({ request, url }) =>
                request.mode === 'navigate' && !url.pathname.startsWith('/api/') && !/\.[a-z0-9]+$/i.test(url.pathname),
              handler: 'NetworkFirst',
              options: {
                cacheName: 'agri-app-shell',
                matchOptions: { ignoreVary: true },
                // One page answers every address, with or without a query, so it is
                // kept under one name. Kept per address, an old copy from a shared
                // link could be the one that opens when there is no internet.
                plugins: [{ cacheKeyWillBeUsed: async () => '/' }],
                networkTimeoutSeconds: 10,
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              // Hashed build assets (index-BI9RNHtI.js) are immutable, so cache them
              // on first use. This keeps the app offline-capable without making the
              // service worker precache megabytes of vendor JS up front.
              // Vite emits dash-separated, base64url-style hashes
              // (`index-BI9RNHtI.js`), so the pattern must allow `-` in the hash
              // and must not assume a dot before it. The previous pattern
              // (`\.[0-9a-f]{8}\.`) matched no real asset at all, which left the
              // installed PWA with zero JavaScript in the cache and no way to
              // boot offline.
              urlPattern: /\/assets\/.*-[A-Za-z0-9_-]{8,}\.(js|css)$/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'agri-build-assets',
                // The name holds a hash of the content, so any stored copy is right,
                // whatever request headers the server says its answer depends on.
                matchOptions: { ignoreVary: true },
                expiration: {
                  // All of one release's files, and some of the one before. No age limit:
                  // after a month without a new release the app must still open offline.
                  maxEntries: 160,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              // Real-time dynamic weather forecasts must NEVER be hijacked by stale Service Worker cache
              // Workbox tests a RegExp against the full URL (https://…), so a
              // pattern anchored at `^/api/` never matched. Match the path.
              urlPattern: ({ url }) => /^\/api\/(daily-forecast|weathernext-3|weather-next)/i.test(url.pathname),
              handler: 'NetworkOnly',
            },
            {
              // Historical climate multi-year archives can be cached safely for 7 days
              urlPattern: ({ url }) => /^\/api\/historical-data/i.test(url.pathname),
              handler: 'NetworkFirst',
              options: {
                cacheName: 'agri-climate-archive-cache',
                networkTimeoutSeconds: 6,
                expiration: {
                  maxEntries: 50,
                  maxAgeSeconds: 60 * 60 * 24 * 7, // 7 days
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            'vendor-react': ['react', 'react-dom'],
            'vendor-motion': ['motion/react'],
            // NOTE: recharts is deliberately NOT pinned to a manual chunk. Pinning it
            // made the entry statically import it, pulling ~109 KB gzip of charting
            // library into the initial load even though only lazy tool screens draw
            // charts. Rollup now emits a shared chunk that lazy screens load on demand.
            'vendor-icons': ['lucide-react'],
            'vendor-markdown': ['react-markdown'],
            // Auth only. `firebase/firestore` is intentionally NOT pinned here:
            // pinning it forced the Firestore SDK into the eagerly-loaded chunk even
            // after all its consumers became dynamic imports.
            'vendor-firebase': ['firebase/app', 'firebase/auth']
          }
        }
      }
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
    },
  };
});
