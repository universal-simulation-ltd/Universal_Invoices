// The app's words in the suite's languages. The English sentence IS the key:
//
//   tr('Delete {number}?', { number })
//   trn(count, '{n} line', '{n} lines')
//   rich('Sign in on {link}', { link: <a…/> })
//   msg('Your companies')     marks a constant; tr(theConstant) where it shows
//
// A translation is `<lang>.json`: { "English": "translation" }, or a pair
// [one, other] under the plural English for trn. Anything missing shows in
// English. `tr.test.ts` reads every call in the source and fails when a
// language lacks one, keeps one nobody uses, or drops a {placeholder}.
//
// The words on a PDF are not these: a document has its own language
// (@unisim/doc). Nor are a spreadsheet's headings, which are read back in.
//
// Pure, so lib code and its tests can use it; `I18nRoot.tsx` sets the language.

import { createElement, Fragment, type ReactNode } from 'react';
import { formatDate } from '@unisim/doc';

export type Words = Record<string, string | [string, string]>;
type Vars = Record<string, string | number | null | undefined | false>;

let words: Words = {};
let language = 'en';

export function setWords(lang: string, next: Words) {
  language = lang;
  words = next;
}

/** For Intl: dates and lists in the language on screen. English is British. */
export const locale = () => (language === 'en' ? 'en-GB' : language);

const fill = (text: string, vars?: Vars) => (vars ? text.replace(/\{(\w+)\}/g, (all, k: string) => (k in vars ? String(vars[k] || (vars[k] === 0 ? 0 : '')) : all)) : text);
const find = (english: string) => {
  const hit = words[english];
  return typeof hit === 'string' ? hit : english;
};

export const tr = (english: string, vars?: Vars): string => fill(find(english), vars);

/** One or many: `{n}` is the number. */
export function trn(n: number, one: string, other: string, vars?: Vars): string {
  const pair = words[other];
  const single = new Intl.PluralRules(locale()).select(n) === 'one';
  return fill(Array.isArray(pair) ? pair[single ? 0 : 1] : single ? one : other, { n, ...vars });
}

/** A sentence with elements in it. */
export function rich(english: string, parts: Record<string, ReactNode>): ReactNode {
  return find(english)
    .split(/(\{\w+\})/)
    .map((piece, i) => {
      const name = /^\{(\w+)\}$/.exec(piece)?.[1];
      return createElement(Fragment, { key: i }, name && name in parts ? parts[name] : piece);
    });
}

/** Marks an English constant for translation; `tr` it where it is shown. */
export const msg = (english: string) => english;

/** A name in the middle of a sentence: small, except in German, where nouns keep their capital. */
export const inSentence = (name: string) => (language === 'de' ? name : name.charAt(0).toLocaleLowerCase(locale()) + name.slice(1));

/** A YYYY-MM-DD day on screen: "01/10/2026", "01.10.2026". */
export const showDate = (iso: string) =>
  language === 'en' ? formatDate(iso) : new Intl.DateTimeFormat(language, { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`));
