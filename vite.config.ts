import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import pkg from './package.json' with { type: 'json' };

// Served at opensource.unisim.co.uk/invoices/ behind the portal Worker, so
// production assets live under /invoices/. Everything — your companies,
// clients, catalogue and documents, and the PDF itself — is made in the
// browser, so the PWA shell is the whole app and it works offline.
export default defineConfig(({ mode }) => {
  // `--mode native` is Universal Business, the phone app (src/native/): served
  // from the app's own local origin, so a relative base and no service worker.
  const NATIVE = mode === 'native';
  const BASE_PATH = NATIVE ? './' : mode === 'production' ? '/invoices/' : '/';
  return {
    base: BASE_PATH,
    build: NATIVE ? { outDir: 'dist-native' } : undefined,
    define: { __APP_VERSION__: JSON.stringify(pkg.version) },
    resolve: { dedupe: ['react', 'react-dom'] },
    // "Import PDF"'s pdf.js worker as a classic script: iOS Safari cannot
    // start a module worker from a blob (as in Universal PDF).
    worker: { format: 'iife' },
    optimizeDeps: {
      exclude: ['@unisim/sdk'],
      // ⚠️ Dev only, and REQUIRED — see Universal_PalsPayIn's vite.config.ts.
      // The SDK's QR component reaches qr-code-styling (UMD, no ESM build)
      // through a dynamic import; with the SDK excluded above, Vite serves it
      // raw and the plate silently never draws.
      include: ['qr-code-styling'],
    },
    plugins: [
      react(),
      tailwindcss(),
      !NATIVE && VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['favicon.svg', 'unisim-icon.png', 'icon-180.png', 'icon-192.png', 'icon-512.png'],
        manifest: {
          name: 'Universal Invoices',
          short_name: 'Invoices',
          description: 'Quotes, proformas, invoices and delivery notes as clean PDFs. No account, nothing uploaded.',
          theme_color: '#ffffff',
          background_color: '#f8fafc',
          display: 'standalone',
          start_url: BASE_PATH,
          scope: BASE_PATH,
          icons: [
            { src: 'favicon.svg', sizes: 'any', type: 'image/svg+xml' },
            { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
            { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
            { src: 'unisim-icon.png', sizes: '128x128', type: 'image/png' },
          ],
        },
        workbox: {
          navigateFallback: `${BASE_PATH}index.html`,
        },
        devOptions: { enabled: false },
      }),
    ],
  };
});
