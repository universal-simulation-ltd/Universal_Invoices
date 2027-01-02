// Practice mode (SDK 0.274.0+): must run before anything reads storage.
import '@unisim/sdk/practice-boot';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { UniversalProvider, UsageTracker, installBoxStyles, installButtonStyles, installTabStyles } from '@unisim/sdk';
import { installAndroidBack } from './native/androidBack';
import App from './App';
import I18nRoot from './i18n/I18nRoot';
import { phoneScreens } from './native/shell';
import './index.css';

// `product` exists in all three places a product code must (migration 0317,
// the SDK's `ProductCode`, and `SuiteProductId` + the catalogue, SDK 0.208.0).
// Never `as unknown as ProductCode` — if the type fights you, the enum is
// missing a value and the fix is a migration, not a cast.
//
// Accounts ON (James, 2026-10-30): Invoices is a Business Admin app, and that
// family uses the welcoming pill ("Howdy James") with Sign in as the first
// row — signing in brings the company's details and branding in from the hub
// (My Company → Business details, platform 0318). Signing in is never
// required: documents, clients and the catalogue still live in this browser
// either way, and a backup file is how they move.
const universalConfig = {
  supabaseUrl: import.meta.env.VITE_PLATFORM_SUPABASE_URL || 'https://rygfxgalojojppxmhddo.supabase.co',
  supabaseAnonKey:
    import.meta.env.VITE_PLATFORM_SUPABASE_ANON_KEY ||
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InJ5Z2Z4Z2Fsb2pvanBweG1oZGRvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzg3NTY4MjUsImV4cCI6MjA5NDMzMjgyNX0.hLy_vt9vY_rdPKF3nL32yAuMCD604E3CH5VM7D7CaNE',
  product: 'invoices' as const,
  // The SDK's free Universal ID card after two minutes: not for a client who was sent an
  // invoice or a company link, and never in the phone app, where sign-in lives
  // in Tune and at "Send to be signed" only.
  guestPrompt: () => !phoneScreens() && !/[?&](share|company)=/.test(window.location.search),
  // The phone app is served from its own local origin: no shared cookie there.
  cookieDomain: import.meta.env.PROD && import.meta.env.MODE !== 'native' ? '.unisim.co.uk' : undefined,
};

// Universal Business, the phone app built on this code base (src/native/,
// Docs_UNI_SIM/plan-business.md): its own screens, downloaded only there.
const BusinessApp = React.lazy(() => import('./native/BusinessApp'));

// The suite's key buttons and tray tabs, used as class strings (ui.tsx, TabBar).
installButtonStyles();
installTabStyles();
// The suite's box marks (BRANDING.md → Boxes), also as class strings
// (u-box u-box--orbit / --key / --frame): the sheet goes in once.
installBoxStyles();

installAndroidBack();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <UniversalProvider config={universalConfig}>
      <UsageTracker />
      <I18nRoot>
        {() =>
          phoneScreens() ? (
            <React.Suspense fallback={null}>
              <BusinessApp />
            </React.Suspense>
          ) : (
            <App />
          )
        }
      </I18nRoot>
    </UniversalProvider>
  </React.StrictMode>,
);
