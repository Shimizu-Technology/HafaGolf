import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'icon-512.png', 'icon-192.png'],
      manifest: {
        name: 'HafaGolf',
        short_name: 'HafaGolf',
        description: 'Online registration, sponsorships, check-in, digital raffles, and live leaderboards for golf tournaments.',
        theme_color: '#0f766e',
        background_color: '#0f172a',
        display: 'standalone',
        orientation: 'portrait',
        scope: '/',
        start_url: '/',
        id: '/',
        categories: ['charity', 'events', 'golf'],
        lang: 'en',
        dir: 'ltr',
        icons: [
          {
            src: '/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: '/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: '/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable'
          }
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
        // These two are answered per address by a Netlify edge function, not by the app.
        navigateFallbackDenylist: [/^\/(?:robots\.txt|sitemap\.xml)$/],
        globIgnores: ['**/AdminRoutesApp-*.js', '**/admin-*.js'],
        runtimeCaching: [
          {
            // Keep checked ticket numbers and results out of the service worker cache.
            urlPattern: ({ url }) => /^\/api\/v1\/tournaments\/[^/]+\/raffle\/check_ticket(?:\.[^/]+)?\/?$/.test(url.pathname),
            handler: 'NetworkOnly',
          },
          {
            // A read that asks for the server's own answer must fail when the server can't be reached.
            urlPattern: ({ url }) => url.searchParams.has('fresh'),
            handler: 'NetworkOnly',
          },
          {
            urlPattern: /^https:\/\/.*\.onrender\.com\/api\/.*/i,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'api-cache',
              expiration: {
                maxEntries: 50,
                maxAgeSeconds: 60 * 60 // 1 hour
              },
              cacheableResponse: {
                statuses: [0, 200]
              }
            }
          }
        ]
      }
    })
  ],
  build: {
    // Serve the crest hero face with the CSS so the heading needs no request
    // after the app resolves the tenant and the event.
    assetsInlineLimit(file) {
      if (file.endsWith('/assets/fonts/crest/barlow-condensed-700.woff2')) return true;
      return undefined;
    },
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/@clerk/')) {
            return 'admin-clerk';
          }
          if (
            id.includes('node_modules/react/') ||
            id.includes('node_modules/react-dom/') ||
            id.includes('node_modules/scheduler/')
          ) {
            return 'vendor-react';
          }
          return undefined;
        },
      },
    },
  },
  optimizeDeps: {
    exclude: ['lucide-react'],
  },
});
