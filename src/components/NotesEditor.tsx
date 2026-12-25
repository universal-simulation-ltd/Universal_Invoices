import { useEffect, useId, useRef, useState } from 'react';
import { notesMarkupOf, parseNotesMarkup, type NotesRun } from '@unisim/doc';
import { inputCls, labelCls } from './ui';
import { tr } from '../i18n/tr';

/**
 * The notes, with basic formatting (James, 2026-11-30: "Have basic formatting
 * for notes - bold, italic, underline"). What you see is what prints: the box
 * is editable rich text, kept as @unisim/doc's notes markup (**bold**,
 * *italic*, __underline__), which the PDF draws in Helvetica's bold and italic
 * with a rule under underlined words. Notes from before the editor are plain
 * text (`markup` false) and print exactly as typed until they are edited here.
 * Pasting brings the words in, not the formatting of wherever they came from.
 */
export default function NotesEditor({ label, value, markup, onChange }: { label: string; value: string; markup: boolean; onChange: (markup: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const labelId = useId();
  // What the box last said, so its own edits coming back as `value` don't redraw it under the cursor.
  const said = useRef<string | null>(null);
  const [on, setOn] = useState({ bold: false, italic: false, underline: false });

  useEffect(() => {
    const el = box.current;
    if (!el || said.current === value) return;
    el.innerHTML = toHtml(value, markup);
    said.current = value;
  }, [value, markup]);

  const changed = () => {
    const el = box.current;
    if (!el) return;
    const next = notesMarkupOf(readRuns(el));
    said.current = next;
    onChange(next);
  };

  // B, I and U light up for the formatting where the cursor is.
  useEffect(() => {
    const update = () => {
      const el = box.current;
      if (!el || !el.contains(document.getSelection()?.anchorNode ?? null)) return;
      setOn({ bold: document.queryCommandState('bold'), italic: document.queryCommandState('italic'), underline: document.queryCommandState('underline') });
    };
    document.addEventListener('selectionchange', update);
    return () => document.removeEventListener('selectionchange', update);
  }, []);

  const format = (command: 'bold' | 'italic' | 'underline') => {
    box.current?.focus();
    document.execCommand(command);
    changed();
    setOn((o) => ({ ...o, [command]: document.queryCommandState(command) }));
  };

  const tool = (command: 'bold' | 'italic' | 'underline', name: string, glyph: React.ReactNode, keys: string) => (
    <button
      type="button"
      aria-label={name}
      aria-pressed={on[command]}
      title={`${name} (${keys})`}
      // Pressing keeps the cursor and the selection in the box.
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => format(command)}
      className={`flex h-8 w-8 items-center justify-center rounded-md text-sm text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 ${on[command] ? 'bg-orange-100 text-orange-900 dark:bg-orange-950 dark:text-orange-200' : ''}`}
    >
      {glyph}
    </button>
  );
  const mod = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+';

  return (
    <div className="min-w-0">
      <div className="mb-1 flex items-end justify-between gap-2">
        <span id={labelId} className={`${labelCls} mb-0`}>
          {label}
        </span>
        <div role="toolbar" aria-label={tr('Formatting')} className="flex gap-0.5">
          {tool('bold', tr('Bold'), <b>B</b>, `${mod}B`)}
          {tool('italic', tr('Italic'), <i className="font-serif">I</i>, `${mod}I`)}
          {tool('underline', tr('Underline'), <u>U</u>, `${mod}U`)}
        </div>
      </div>
      <div
        ref={box}
        role="textbox"
        aria-multiline="true"
        aria-labelledby={labelId}
        contentEditable
        suppressContentEditableWarning
        spellCheck
        onInput={changed}
        onPaste={(e) => {
          e.preventDefault();
          document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
        }}
        onDrop={(e) => e.preventDefault()}
        className={`${inputCls} min-h-[4.75rem] whitespace-pre-wrap break-words [overflow-wrap:anywhere]`}
      />
    </div>
  );
}

const escapeHtml = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The stored notes as the box's HTML. */
function toHtml(value: string, markup: boolean): string {
  const runs: NotesRun[] = markup ? parseNotesMarkup(value) : [{ text: value }];
  let html = runs
    .map((r) => {
      let h = escapeHtml(r.text).replace(/\n/g, '<br>');
      if (r.underline) h = `<u>${h}</u>`;
      if (r.italic) h = `<i>${h}</i>`;
      if (r.bold) h = `<b>${h}</b>`;
      return h;
    })
    .join('');
  // A last line break shows only with something after it.
  if (/<br>(<\/[biu]>)*$/.test(html)) html += '<br>';
  return html;
}

const BLOCKS = new Set(['DIV', 'P', 'LI', 'UL', 'OL', 'BLOCKQUOTE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6']);

type Style = { bold: boolean; italic: boolean; underline: boolean };

/**
 * The box's contents as runs: <b>/<strong>, <i>/<em>, <u> and the inline
 * styles a browser may write instead; each <div> or <p> a line, each <br> a
 * break — except the placeholder <br> a browser keeps at the end of a line,
 * which is not one.
 */
function readRuns(root: HTMLElement): NotesRun[] {
  const lines: NotesRun[][] = [];
  let line: NotesRun[] = [];
  let lastWasBreak = false;
  const breakLine = () => {
    lines.push(line);
    line = [];
  };
  const walk = (node: Node, style: Style) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = (node.textContent ?? '').replace(/\u00a0/g, ' ').replace(/\u200b/g, '');
      if (text) {
        line.push({ text, ...(style.bold ? { bold: true } : {}), ...(style.italic ? { italic: true } : {}), ...(style.underline ? { underline: true } : {}) });
        lastWasBreak = false;
      }
      return;
    }
    if (!(node instanceof HTMLElement)) return;
    if (node.tagName === 'BR') {
      if (lastInBlock(node, root)) return;
      breakLine();
      lastWasBreak = true;
      return;
    }
    const next = styleOf(node, style);
    const block = BLOCKS.has(node.tagName);
    if (block && line.length) breakLine();
    node.childNodes.forEach((c) => walk(c, next));
    if (block) {
      breakLine();
      lastWasBreak = false;
    }
  };
  root.childNodes.forEach((c) => walk(c, { bold: false, italic: false, underline: false }));
  if (line.length || lastWasBreak) breakLine();
  const runs: NotesRun[] = [];
  lines.forEach((l, i) => {
    if (i) runs.push({ text: '\n' });
    runs.push(...l);
  });
  return runs;
}

function styleOf(el: HTMLElement, style: Style): Style {
  const out = { ...style };
  const tag = el.tagName;
  if (tag === 'B' || tag === 'STRONG') out.bold = true;
  if (tag === 'I' || tag === 'EM') out.italic = true;
  if (tag === 'U') out.underline = true;
  const { fontWeight, fontStyle, textDecoration, textDecorationLine } = el.style;
  if (fontWeight) out.bold = fontWeight === 'bold' || fontWeight === 'bolder' || Number(fontWeight) >= 600;
  if (fontStyle) out.italic = fontStyle === 'italic' || fontStyle === 'oblique';
  if (/underline/.test(`${textDecoration} ${textDecorationLine}`)) out.underline = true;
  return out;
}

/** Nothing after this node before the end of its line's block: the placeholder <br>. */
function lastInBlock(node: Node, root: HTMLElement): boolean {
  let n: Node | null = node;
  while (n && n !== root && !(n instanceof HTMLElement && BLOCKS.has(n.tagName) && n !== node)) {
    for (let s = n.nextSibling; s; s = s.nextSibling) {
      if (s.nodeType === Node.TEXT_NODE ? (s.textContent ?? '') !== '' : true) return false;
    }
    n = n.parentNode;
  }
  return true;
}
