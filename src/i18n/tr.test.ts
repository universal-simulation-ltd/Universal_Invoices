import ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import { inSentence, rich, setWords, showDate, tr, trn, type Words } from './tr';

const sources = import.meta.glob<string>('../**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true });
const dictionaries = import.meta.glob<Words>('./*.json', { import: 'default', eager: true });
const LANGUAGES = ['fr', 'es', 'it', 'de', 'pt-BR', 'pt-PT', 'tr'];

/** Every sentence the source asks for: one for tr, rich and msg, a pair under the plural for trn. */
function asked(): { single: Set<string>; plural: Set<string> } {
  const single = new Set<string>();
  const plural = new Set<string>();
  for (const [file, text] of Object.entries(sources)) {
    if (/\.test\.tsx?$/.test(file)) continue;
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
        const text = (i: number) => (node.arguments[i] && ts.isStringLiteralLike(node.arguments[i]) ? (node.arguments[i] as ts.StringLiteralLike).text : undefined);
        const name = node.expression.text;
        if (name === 'tr' || name === 'rich' || name === 'msg') {
          const t = text(0);
          if (t !== undefined) single.add(t);
        }
        if (name === 'trn') {
          const t = text(2);
          if (t === undefined) throw new Error(`${file}: trn needs its two sentences written out`);
          plural.add(t);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return { single, plural };
}

const holes = (text: string): string[] => [...(text.match(/\{\w+\}/g) ?? [])].sort();

describe('the languages', () => {
  const { single, plural } = asked();
  it('are read from the source', () => {
    expect(single.size).toBeGreaterThan(400);
    expect([...single, ...plural].filter((t: string) => t.includes('—'))).toEqual([]);
  });
  it.each(LANGUAGES)('%s has every sentence, and no other', (lang) => {
    const words = dictionaries[`./${lang}.json`];
    const keys = new Set([...single, ...plural]);
    expect([...keys].filter((k) => !(k in words))).toEqual([]);
    expect(Object.keys(words).filter((k) => !keys.has(k))).toEqual([]);
    const wrong: string[] = [];
    for (const [english, words_] of Object.entries(words)) {
      if (Array.isArray(words_) !== plural.has(english)) wrong.push(`${english}: ${plural.has(english) ? 'needs one and other' : 'needs one sentence'}`);
      for (const [i, text] of [words_].flat().entries()) {
        const want = holes(english);
        const got = holes(text);
        // "One" may say the number in words.
        const same = Array.isArray(words_) && i === 0 ? got.every((h) => want.includes(h)) : got.join() === want.join();
        if (!text.trim() || !same) wrong.push(`${english} -> ${text}`);
        if (text.includes('—')) wrong.push(`long dash: ${text}`);
      }
    }
    expect(wrong).toEqual([]);
  });
});

describe('tr', () => {
  afterEach(() => setWords('en', {}));

  it('says English with nothing loaded', () => {
    expect(tr('Delete {name}?', { name: 'X' })).toBe('Delete X?');
    expect(trn(1, '{n} line', '{n} lines')).toBe('1 line');
    expect(trn(0, '{n} line', '{n} lines')).toBe('0 lines');
    expect(tr('Rate {n}', { n: 0 })).toBe('Rate 0');
  });

  it('takes one or many as the language counts', () => {
    setWords('fr', { '{n} lines': ['{n} ligne', '{n} lignes'] });
    expect(trn(0, '{n} line', '{n} lines')).toBe('0 ligne');
    expect(trn(2, '{n} line', '{n} lines')).toBe('2 lignes');
  });

  it('keeps what a name holds as it is, braces and all', () => {
    expect(tr('Delete {name}?', { name: '{n} & Co' })).toBe('Delete {n} & Co?');
  });

  it('puts elements where the translation wants them', () => {
    setWords('de', { 'Read {file} now': 'Jetzt {file} lesen' });
    const parts = rich('Read {file} now', { file: 'a.pdf' }) as { props: { children: string } }[];
    expect(parts.map((p) => p.props.children).join('')).toBe('Jetzt a.pdf lesen');
  });

  it('makes names small in a sentence, except in German', () => {
    expect(inSentence('Credit note')).toBe('credit note');
    setWords('de', {});
    expect(inSentence('Gutschrift')).toBe('Gutschrift');
    setWords('tr', {});
    expect(inSentence('İrsaliye')).toBe('irsaliye');
  });

  it('writes days as the language does', () => {
    expect(showDate('2026-10-01')).toBe('01/10/2026');
    setWords('de', {});
    expect(showDate('2026-10-01')).toBe('01.10.2026');
  });
});
