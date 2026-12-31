// shell.ts: does this run the phone app's screens (`src/native/`)?
//
// Universal Business, the phone app (Docs_UNI_SIM/plan-business.md), is built
// on this code base the way Workplace Assess was built on WFH Assess: its own
// screens over the same engine. The website keeps App.tsx and never downloads
// this folder (it is lazy-loaded from main.tsx).
//
// The phone build is `vite build --mode native`. In `npm run dev`, `?app`
// shows the phone screens in a browser (it sticks for the tab; `?app=0` turns
// it off). Never on the hosted website.

const DEV_KEY = 'business:dev-phone-screens';

let cached: boolean | null = null;

export function phoneScreens(): boolean {
  if (cached !== null) return cached;
  cached = decide();
  return cached;
}

function decide(): boolean {
  if (typeof window === 'undefined') return false;
  if (import.meta.env.MODE === 'native') return true;
  if (!import.meta.env.DEV) return false;
  try {
    const q = new URLSearchParams(window.location.search).get('app');
    if (q !== null) sessionStorage.setItem(DEV_KEY, q === '0' ? '0' : '1');
    return sessionStorage.getItem(DEV_KEY) === '1';
  } catch {
    return false;
  }
}
