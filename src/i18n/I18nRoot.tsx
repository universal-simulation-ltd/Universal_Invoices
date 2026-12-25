import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { useLanguage } from '@unisim/sdk';
import { locale, setWords, type Words } from './tr';

// One file per language, fetched when it is needed; the service worker keeps
// them all, so a change of language works offline.
const files: Record<string, () => Promise<{ default: unknown }>> = {
  fr: () => import('./fr.json'),
  es: () => import('./es.json'),
  it: () => import('./it.json'),
  de: () => import('./de.json'),
  'pt-BR': () => import('./pt-BR.json'),
  'pt-PT': () => import('./pt-PT.json'),
  tr: () => import('./tr.json'),
};

/** How long a first paint waits for its language before showing English. */
const PATIENCE_MS = 4000;

/**
 * Loads the words for the language picked in Tune this app, then draws the
 * app. `tr` is a plain function, so a new language draws everything below
 * again: `children` is a function, so it is a new element each time. Never a
 * `key`: that would throw away what is being typed.
 */
export default function I18nRoot({ children }: { children: () => ReactNode }) {
  const { language } = useLanguage();
  const wanted = files[language] ? language : 'en';
  const [ready, setReady] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    const show = (words: Words) => {
      if (!live) return;
      setWords(wanted, words);
      setReady(wanted);
    };
    if (wanted === 'en') {
      show({});
      return () => {
        live = false;
      };
    }
    // Only ever for the first paint: a later change keeps the old words on screen while the new ones load.
    const late = setTimeout(() => live && setReady((r) => r ?? 'en'), PATIENCE_MS);
    files[wanted]()
      .then((m) => show(m.default as Words))
      .catch(() => live && setReady((r) => r ?? 'en'));
    return () => {
      live = false;
      clearTimeout(late);
    };
  }, [wanted]);

  useLayoutEffect(() => {
    if (ready) document.documentElement.lang = locale();
  }, [ready]);

  return ready === null ? null : <>{children()}</>;
}
