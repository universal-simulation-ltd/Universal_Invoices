import type { CapacitorConfig } from '@capacitor/cli';

// Universal Business, the phone app built on this code base (src/native/,
// Docs_UNI_SIM/plan-business.md). The website is not wrapped: `webDir` is the
// phone build (`npm run build:native`: base `./`, no service worker), which
// Capacitor serves from its own local origin. Always go through
// `npm run cap:sync`, never a plain build and sync.
const config: CapacitorConfig = {
  appId: 'uk.co.unisim.business',
  appName: 'Universal Business',
  webDir: 'dist-native',
  plugins: {
    SystemBars: {
      // Dark glyphs at launch, for the app's paper background.
      style: 'LIGHT',
      // index.html says cover; saying so here spares a layout jump on start.
      initialViewportFitValueHint: 'cover',
    },
  },
};

export default config;
