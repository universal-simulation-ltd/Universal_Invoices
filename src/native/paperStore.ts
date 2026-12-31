// Papers kept with a job: a scanned contract, a signed form, a PDF the client
// sent. They live on this phone in a database of their own, beside the
// Invoices store and never inside it, so the website's data, backups and
// online copy are exactly as they were. Each paper belongs to one document of
// the job; a job's papers are those of its documents.

import { create } from 'zustand';

export type PaperKind = 'scan' | 'file' | 'redacted' | 'locked';

export interface Paper {
  id: string;
  /** The document (quote, invoice…) it is kept with. */
  doc: string;
  name: string;
  kind: PaperKind;
  /** A password opens it: it can be shared, not shown, compared or blacked out here. */
  locked: boolean;
  pages: number;
  size: number;
  at: number;
}

const DB = 'universal-business-papers';
const META = 'papers';
const BYTES = 'bytes';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(META, { keyPath: 'id' });
      req.result.createObjectStore(BYTES);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, work: (t: IDBTransaction) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open();
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const t = db.transaction([META, BYTES], mode);
      const req = work(t);
      t.oncomplete = () => resolve(req ? req.result : undefined);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  } finally {
    db.close();
  }
}

export const paperBytes = async (id: string): Promise<Uint8Array | null> => {
  const got = await run<ArrayBuffer>('readonly', (t) => t.objectStore(BYTES).get(id));
  return got ? new Uint8Array(got) : null;
};

/** The papers of a job, oldest first. */
export function papersOf(papers: Paper[], docs: { id: string }[]): Paper[] {
  const ids = new Set(docs.map((d) => d.id));
  return papers.filter((p) => ids.has(p.doc)).sort((a, b) => a.at - b.at);
}

/** "contract.pdf" for a name typed without its ending; nothing a file system refuses. */
export function paperFileName(name: string): string {
  const clean = [...name].map((ch) => (ch < ' ' || '\\/:*?"<>|'.includes(ch) ? ' ' : ch)).join('').replace(/\s+/g, ' ').trim() || 'paper';
  return /\.pdf$/i.test(clean) ? clean : `${clean}.pdf`;
}

/** A copy's name: "Contract (locked)", before the ending when there is one. */
export function copyName(name: string, word: string): string {
  const m = /^(.*?)(\.pdf)?$/i.exec(name)!;
  return `${m[1]} (${word})${m[2] ?? ''}`;
}

export function sizeText(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

interface PapersState {
  papers: Paper[];
  loaded: boolean;
  load: () => Promise<void>;
  add: (paper: Omit<Paper, 'id' | 'at' | 'size'>, bytes: Uint8Array) => Promise<Paper>;
  rename: (id: string, name: string) => Promise<void>;
  /** Takes it away and hands back what puts it back (Undo). */
  remove: (id: string) => Promise<(() => Promise<void>) | null>;
  /** A document is going: its papers stay with the job, on another of its documents. */
  rehome: (from: string, to: string) => Promise<void>;
}

export const usePapers = create<PapersState>((set, get) => ({
  papers: [],
  loaded: false,
  load: async () => {
    const papers = (await run<Paper[]>('readonly', (t) => t.objectStore(META).getAll())) ?? [];
    set({ papers, loaded: true });
  },
  add: async (paper, bytes) => {
    const row: Paper = { ...paper, id: crypto.randomUUID(), at: Date.now(), size: bytes.length };
    const buffer = bytes.slice().buffer;
    await run('readwrite', (t) => {
      t.objectStore(META).put(row);
      t.objectStore(BYTES).put(buffer, row.id);
    });
    set({ papers: [...get().papers, row] });
    return row;
  },
  rename: async (id, name) => {
    const row = get().papers.find((p) => p.id === id);
    if (!row || !name.trim() || name === row.name) return;
    const next = { ...row, name: name.trim() };
    await run('readwrite', (t) => void t.objectStore(META).put(next));
    set({ papers: get().papers.map((p) => (p.id === id ? next : p)) });
  },
  remove: async (id) => {
    const row = get().papers.find((p) => p.id === id);
    if (!row) return null;
    const bytes = await paperBytes(id);
    await run('readwrite', (t) => {
      t.objectStore(META).delete(id);
      t.objectStore(BYTES).delete(id);
    });
    set({ papers: get().papers.filter((p) => p.id !== id) });
    if (!bytes) return null;
    return async () => {
      const buffer = bytes.slice().buffer;
      await run('readwrite', (t) => {
        t.objectStore(META).put(row);
        t.objectStore(BYTES).put(buffer, row.id);
      });
      set({ papers: [...get().papers.filter((p) => p.id !== id), row] });
    };
  },
  rehome: async (from, to) => {
    const moving = get().papers.filter((p) => p.doc === from).map((p) => ({ ...p, doc: to }));
    if (!moving.length) return;
    await run('readwrite', (t) => moving.forEach((p) => t.objectStore(META).put(p)));
    set({ papers: get().papers.map((p) => moving.find((m) => m.id === p.id) ?? p) });
  },
}));

/** One side of a comparison: a paper, or one of the job's own documents. */
export interface Side {
  name: string;
  bytes: () => Promise<Uint8Array | null>;
}

interface PaperNav {
  paper: string | null;
  /** `flat`: the pages came from the phone's own scanner, already cropped and flattened. */
  scan: { doc: string; files: File[]; flat?: boolean } | null;
  blackOut: string | null;
  compare: { a: Side; b: Side } | null;
  go: (to: Partial<Omit<PaperNav, 'go'>>) => void;
}

/** Which paper screen is open. Kept apart from the job screens, which only show the list. */
export const usePaperNav = create<PaperNav>((set) => ({
  paper: null,
  scan: null,
  blackOut: null,
  compare: null,
  go: (to) => set(to),
}));
