// The phone's own document scanner, through the app's `DocumentScanner`
// plugin. Copied from Universal PDF (src/lib/documentScanner.ts), the suite's
// reference copy. Only the iPhone and Android apps have one; in a browser
// "Scan a paper" stays the photo picker.
//
//   iOS      VisionKit's document camera   ios/App/App/DocumentScanner.swift
//   Android  Google's ML Kit Document Scanner (Play services)
//            android/app/src/main/java/uk/co/unisim/business/DocumentScannerPlugin.java
//
// Both find the page edges, flatten the page, take several pages in one go and
// let you retake one, and both run on the phone. Each writes the pages as
// JPEGs to the app's own temporary storage and answers with their file URLs;
// they are read here and deleted straight after.
//
// The plugin lives in THIS repository's native projects, not in a package, so
// `npx cap sync` neither adds nor removes it: on iOS it is registered by
// `MainViewController`, on Android by `MainActivity`.

interface ScanResult {
  /** File URLs of the scanned pages, in order. Empty when cancelled. */
  pages: string[];
  cancelled?: boolean;
}

interface DocumentScannerPlugin {
  isAvailable(): Promise<{ available: boolean }>;
  scan(): Promise<ScanResult>;
  cleanup(options: { pages: string[] }): Promise<void>;
}

/** True inside the phone app's shell. Reads the global the native runtime injects. */
export function inPhoneShell(): boolean {
  const cap = (globalThis as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return !!cap?.isNativePlatform?.();
}

// NEVER RESOLVE A PROMISE WITH A CAPACITOR PLUGIN. The object `registerPlugin`
// returns is a Proxy that answers every property with a call into native code,
// `then` included, so a promise resolved with it is treated as a thenable and
// fails with "X.then() is not implemented". It is held in a plain box instead.
let plugin: Promise<{ p: DocumentScannerPlugin }> | null = null;
function getPlugin(): Promise<{ p: DocumentScannerPlugin }> {
  plugin ??= import('@capacitor/core').then(({ registerPlugin }) => ({
    p: registerPlugin<DocumentScannerPlugin>('DocumentScanner'),
  }));
  return plugin;
}

/** Can this device scan with its camera? False in a browser, in the Simulator, and on Android without Google Play services. */
export async function canScanWithCamera(): Promise<boolean> {
  if (!inPhoneShell()) return false;
  try {
    const { available } = await (await getPlugin()).p.isAvailable();
    return available === true;
  } catch {
    return false;
  }
}

/** Open the scanner. Each page comes back as a JPEG file, already flattened; `null` when backed out of. */
export async function scanWithCamera(): Promise<File[] | null> {
  const { p } = await getPlugin();
  const result = await p.scan();
  if (result.cancelled || result.pages.length === 0) return null;
  const { Capacitor } = await import('@capacitor/core');
  try {
    const pages: File[] = [];
    for (const [i, url] of result.pages.entries()) {
      const res = await fetch(Capacitor.convertFileSrc(url));
      if (!res.ok) throw new Error(`Could not read scanned page (${res.status})`);
      pages.push(new File([await res.arrayBuffer()], `page-${i + 1}.jpg`, { type: 'image/jpeg' }));
    }
    return pages;
  } finally {
    // The pages are in memory now; the copies on disk go whatever happened above.
    p.cleanup({ pages: result.pages }).catch(() => {});
  }
}
