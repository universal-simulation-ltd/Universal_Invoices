// Papers: what a job keeps beside its quote and invoice. Scan a contract with
// the camera, add a PDF the client sent, then black out what is private,
// compare two versions, or lock a copy with a password before it leaves the
// phone. Everything is done on the phone by Universal PDF's engine
// (./pdfkit through paperTools.ts); nothing is uploaded.

import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { BottomSheet, PhonePage, SwipeGroup, SwipeRow } from '@unisim/sdk';
import { saveBlob } from '@unisim/media/save';
import { openPdf } from '../lib/pdfText';
import { renderPdf } from '../lib/pdf';
import { todayIso } from '../lib/numbering';
import { KIND_NAMES, type InvoiceDoc } from '../lib/types';
import { locale, msg, showDate, tr } from '../i18n/tr';
import { canScanWithCamera, scanWithCamera } from './documentScanner';
import { jobsOf, type Job } from './jobs';
import { blackOut, compare, drawPage, lock, MIN_PASSWORD, pageCount, passwordProblem, sniff, type Box, type Comparison } from './paperTools';
import { copyName, paperBytes, paperFileName, papersOf, sizeText, usePaperNav, usePapers, type Paper, type Side } from './paperStore';
import { joinWords } from './pdfkit/compare';
import { decodePhoto, detectDocument, flattenPhoto, rotatePage, scansToPdf, type ScanColour, type ScanPage } from './pdfkit/scan';
import { fullQuad, isConvexQuad, paperForLocale, type Quad } from './pdfkit/scanGeometry';

function chipOf(p: Paper): string | null {
  if (p.locked) return tr('Locked');
  if (p.kind === 'redacted') return tr('Blacked out');
  return p.kind === 'scan' ? tr('Scan') : null;
}

const metaOf = (p: Paper) => (p.pages ? `${tr('Pages: {n}', { n: p.pages })} · ${sizeText(p.size)}` : sizeText(p.size));

// ── On the job's page ───────────────────────────────────────────────────────

export function PapersSection({ job }: { job: Job }) {
  const { papers, loaded, load, add, remove } = usePapers();
  const go = usePaperNav((s) => s.go);
  const [undo, setUndo] = useState<null | (() => Promise<void>)>(null);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    if (!loaded) void load();
  }, [loaded, load]);
  // The phone's own camera scanner, where there is one; otherwise the photo picker.
  const [camera, setCamera] = useState(false);
  useEffect(() => {
    let live = true;
    void canScanWithCamera().then((yes) => live && setCamera(yes));
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), 6000);
    return () => clearTimeout(t);
  }, [undo]);

  const mine = useMemo(() => papersOf(papers, job.docs), [papers, job.docs]);
  const home = job.docs[0].id;

  const addPdf = async (file: File) => {
    setProblem('');
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const what = sniff(bytes);
      if (what === 'not-pdf') return setProblem(tr('That is not a PDF.'));
      const pages = what === 'locked' ? 0 : await pageCount(bytes);
      await add({ doc: home, name: file.name.replace(/\.pdf$/i, '') || tr('Paper'), kind: what === 'locked' ? 'locked' : 'file', locked: what === 'locked', pages }, bytes);
    } catch {
      setProblem(tr('That PDF could not be read.'));
    }
  };

  return (
    <section className="ub-papers">
      <h2 className="ub-h2">{tr('Papers')}</h2>
      {mine.length > 0 && (
        <SwipeGroup>
          <ul className="ub-docs">
            {mine.map((p) => (
              <li key={p.id}>
                <SwipeRow
                  id={p.id}
                  className="ub-swipe"
                  frontClassName="ub-swipe-front"
                  right={{
                    text: tr('Delete'),
                    label: `${tr('Delete')} ${p.name}`,
                    tone: 'danger',
                    onAction: () => void remove(p.id).then((back) => setUndo(() => back)),
                  }}
                >
                  <button type="button" className="ub-doc" onClick={() => go({ paper: p.id })}>
                    <span className="ub-doc-main">
                      <b>{p.name}</b>
                      <span>{metaOf(p)}</span>
                    </span>
                    {chipOf(p) && (
                      <span className="ub-doc-side">
                        <span className="ub-chip">{chipOf(p)}</span>
                      </span>
                    )}
                  </button>
                </SwipeRow>
              </li>
            ))}
          </ul>
        </SwipeGroup>
      )}
      <div className="ub-paper-adds">
        {camera ? (
          <button
            type="button"
            className="ub-add"
            onClick={() =>
              void scanWithCamera()
                .then((files) => files && go({ scan: { doc: home, files, flat: true } }))
                .catch(() => setProblem(tr('The camera scanner could not open.')))
            }
          >
            {tr('Scan a paper')}
          </button>
        ) : (
          <label className="ub-add">
            {tr('Scan a paper')}
            <input
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(e) => {
                const files = [...(e.target.files ?? [])];
                e.target.value = '';
                if (files.length) go({ scan: { doc: home, files } });
              }}
            />
          </label>
        )}
        <label className="ub-add">
          {tr('Add a PDF')}
          <input
            type="file"
            accept="application/pdf,.pdf"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void addPdf(file);
            }}
          />
        </label>
      </div>
      {problem && <p className="ub-nudge">{problem}</p>}
      {undo && (
        <div className="ub-undo" role="status">
          <span>{tr('Deleted')}</span>
          <button
            type="button"
            onClick={() => {
              void undo();
              setUndo(null);
            }}
          >
            {tr('Undo')}
          </button>
        </div>
      )}
    </section>
  );
}

// ── The screens ─────────────────────────────────────────────────────────────

/** Whichever paper screen is open, over the job. */
export function PaperScreens({ documents }: { documents: InvoiceDoc[] }) {
  const nav = usePaperNav();
  const papers = usePapers((s) => s.papers);
  const paper = papers.find((p) => p.id === nav.paper);
  const toBlackOut = papers.find((p) => p.id === nav.blackOut);
  return (
    <>
      {paper && <PaperScreen key={paper.id} paper={paper} documents={documents} />}
      {toBlackOut && <BlackOutScreen key={toBlackOut.id} paper={toBlackOut} />}
      {nav.scan && <ScanScreen doc={nav.scan.doc} first={nav.scan.files} flat={nav.scan.flat} />}
      {nav.compare && <CompareScreen a={nav.compare.a} b={nav.compare.b} />}
    </>
  );
}

function useBytes(id: string): Uint8Array | null | undefined {
  const [bytes, setBytes] = useState<Uint8Array | null | undefined>(undefined);
  useEffect(() => {
    let off = false;
    void paperBytes(id).then((b) => !off && setBytes(b));
    return () => {
      off = true;
    };
  }, [id]);
  return bytes;
}

function PaperPages({ bytes }: { bytes: Uint8Array }) {
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let off = false;
    const el = host.current!;
    el.replaceChildren();
    void (async () => {
      let pdf: Awaited<ReturnType<typeof openPdf>> | null = null;
      try {
        pdf = await openPdf(bytes);
        const width = el.clientWidth || 340;
        for (let i = 0; i < pdf.numPages && !off; i++) {
          const canvas = await drawPage(pdf, i, width);
          if (off) break;
          canvas.className = 'ub-paper-page';
          el.appendChild(canvas);
        }
      } catch {
        if (!off) setFailed(true);
      } finally {
        void pdf?.destroy();
      }
    })();
    return () => {
      off = true;
    };
  }, [bytes]);
  return (
    <>
      <div ref={host} className="ub-paper-pages" />
      {failed && <p className="ub-nudge">{tr('That PDF could not be read.')}</p>}
    </>
  );
}

function PaperScreen({ paper, documents }: { paper: Paper; documents: InvoiceDoc[] }) {
  const go = usePaperNav((s) => s.go);
  const { papers, rename } = usePapers();
  const bytes = useBytes(paper.id);
  const [name, setName] = useState(paper.name);
  const [sheet, setSheet] = useState<'lock' | 'compare' | null>(null);
  const job = useMemo(() => jobsOf(documents).find((j) => j.docs.some((d) => d.id === paper.doc)), [documents, paper.doc]);

  const others: Side[] = useMemo(() => {
    if (!job) return [];
    const fromPapers = papersOf(papers, job.docs)
      .filter((p) => p.id !== paper.id && !p.locked)
      .map((p) => ({ name: p.name, bytes: () => paperBytes(p.id) }));
    const fromDocs = job.docs.map((d) => ({
      name: `${tr(KIND_NAMES[d.kind])} ${d.number}`,
      bytes: async () => new Uint8Array(await renderPdf(d).blob.arrayBuffer()),
    }));
    return [...fromPapers, ...fromDocs];
  }, [job, papers, paper.id]);

  const share = () => bytes && saveBlob(new Blob([bytes as BlobPart], { type: 'application/pdf' }), paperFileName(paper.name));

  return (
    <PhonePage
      title={tr('Paper')}
      onBack={() => go({ paper: null })}
      backLabel={tr('Job')}
      className="ub-page"
      bodyClassName="ub-form"
      footer={
        <>
          {!paper.locked && (
            <div className="ub-also">
              <button type="button" onClick={() => go({ blackOut: paper.id })}>
                {tr('Black out')}
              </button>
              <button type="button" onClick={() => setSheet('lock')}>
                {tr('Lock')}
              </button>
              <button type="button" onClick={() => setSheet('compare')}>
                {tr('Compare')}
              </button>
            </div>
          )}
          <button type="button" className="ub-btn ub-btn-wide" onClick={share} disabled={!bytes}>
            {tr('Share')}
          </button>
        </>
      }
    >
      <label className="ub-field">
        <span>{tr('Name')}</span>
        <input className="ub-input" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => void rename(paper.id, name)} />
      </label>
      {paper.kind === 'redacted' && <p className="ub-lede">{tr('A blacked-out copy. The one it was made from is still in this job, with everything in it.')}</p>}
      {paper.locked ? (
        <p className="ub-lede">{tr('Locked with a password, so it cannot be shown here. Share it as it is.')}</p>
      ) : bytes ? (
        <PaperPages bytes={bytes} />
      ) : null}
      {sheet === 'lock' && bytes && <LockSheet paper={paper} bytes={bytes} onClose={() => setSheet(null)} />}
      {sheet === 'compare' && (
        <BottomSheet label={tr('Compare with')} title={tr('Compare with')} onClose={() => setSheet(null)} className="ub-sheet">
          <ul className="ub-picks">
            {others.map((o, i) => (
              <li key={i}>
                <button
                  type="button"
                  className="ub-pick"
                  onClick={() => {
                    setSheet(null);
                    go({ compare: { a: { name: paper.name, bytes: async () => bytes ?? null }, b: o } });
                  }}
                >
                  {o.name}
                </button>
              </li>
            ))}
          </ul>
        </BottomSheet>
      )}
    </PhonePage>
  );
}

function LockSheet({ paper, bytes, onClose }: { paper: Paper; bytes: Uint8Array; onClose: () => void }) {
  const go = usePaperNav((s) => s.go);
  const add = usePapers((s) => s.add);
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const problem = passwordProblem(password, again);
  const said =
    !password || (problem === 'differ' && !again)
      ? ''
      : problem === 'short'
        ? tr('At least {n} characters.', { n: MIN_PASSWORD })
        : problem === 'letters'
          ? tr('Use plain letters, digits and signs: other letters do not open in every PDF reader.')
          : problem === 'differ'
            ? tr('The two do not match.')
            : '';

  const run = async () => {
    setBusy(true);
    setFailed(false);
    try {
      const locked = await lock(bytes, password);
      const made = await add({ doc: paper.doc, name: copyName(paper.name, tr('locked')), kind: 'locked', locked: true, pages: paper.pages }, locked);
      onClose();
      go({ paper: made.id });
    } catch {
      setFailed(true);
      setBusy(false);
    }
  };

  return (
    <BottomSheet label={tr('Lock a copy')} title={tr('Lock a copy')} onClose={onClose} className="ub-sheet">
      <div className="ub-form ub-form-sheet">
        <p className="ub-lede">{tr('Nobody opens the copy without this password, you included. It is not kept anywhere.')}</p>
        <label className="ub-field">
          <span>{tr('Password')}</span>
          <input className="ub-input" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <label className="ub-field">
          <span>{tr('Again')}</span>
          <input className="ub-input" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} />
        </label>
        {(said || failed) && <p className="ub-nudge">{failed ? tr('It could not be locked.') : said}</p>}
        <button type="button" className="ub-btn ub-btn-wide" disabled={!!problem || busy} onClick={() => void run()}>
          {tr('Lock a copy')}
        </button>
      </div>
    </BottomSheet>
  );
}

// ── Black out ───────────────────────────────────────────────────────────────

function BlackOutScreen({ paper }: { paper: Paper }) {
  const go = usePaperNav((s) => s.go);
  const add = usePapers((s) => s.add);
  const bytes = useBytes(paper.id);
  const [pdf, setPdf] = useState<Awaited<ReturnType<typeof openPdf>> | null>(null);
  const [index, setIndex] = useState(0);
  const [boxes, setBoxes] = useState<Map<number, Box[]>>(new Map());
  const [drawing, setDrawing] = useState<Box | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const start = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (!bytes) return;
    let off = false;
    let opened: Awaited<ReturnType<typeof openPdf>> | null = null;
    void openPdf(bytes).then(
      (p) => {
        opened = p;
        if (off) void p.destroy();
        else setPdf(p);
      },
      () => !off && setFailed(true),
    );
    return () => {
      off = true;
      void opened?.destroy();
    };
  }, [bytes]);

  useEffect(() => {
    if (!pdf || !canvas.current) return;
    void drawPage(pdf, index, canvas.current.parentElement!.clientWidth || 340, canvas.current).catch(() => setFailed(true));
  }, [pdf, index]);

  const at = (e: ReactPointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };
  const boxFrom = (a: { x: number; y: number }, b: { x: number; y: number }): Box => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });

  const here = boxes.get(index) ?? [];
  const total = [...boxes.values()].reduce((n, list) => n + list.length, 0);
  const setHere = (list: Box[]) => setBoxes(new Map(boxes).set(index, list));

  const save = async () => {
    if (!bytes) return;
    setBusy(true);
    setFailed(false);
    try {
      const out = await blackOut(bytes, boxes);
      const made = await add({ doc: paper.doc, name: copyName(paper.name, tr('blacked out')), kind: 'redacted', locked: false, pages: paper.pages }, out);
      go({ blackOut: null, paper: made.id });
    } catch {
      setFailed(true);
      setBusy(false);
    }
  };

  const pages = pdf?.numPages ?? paper.pages;
  return (
    <PhonePage
      title={tr('Black out')}
      onBack={() => go({ blackOut: null })}
      backLabel={tr('Back')}
      className="ub-page"
      bodyClassName="ub-form"
      actions={
        here.length > 0 ? (
          <button type="button" className="ub-link" onClick={() => setHere(here.slice(0, -1))}>
            {tr('Undo')}
          </button>
        ) : undefined
      }
      footer={
        <button type="button" className="ub-btn ub-btn-wide" disabled={!total || busy} onClick={() => void save()}>
          {busy ? tr('Saving…') : tr('Save a blacked-out copy')}
        </button>
      }
    >
      <p className="ub-lede">{tr('Drag over what to hide. Tap a box to take it off.')}</p>
      <div className="ub-blackout">
        <canvas ref={canvas} className="ub-paper-page" />
        <div
          className="ub-blackout-over"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            start.current = at(e);
          }}
          onPointerMove={(e) => start.current && setDrawing(boxFrom(start.current, at(e)))}
          onPointerUp={(e) => {
            const from = start.current;
            start.current = null;
            setDrawing(null);
            if (!from) return;
            const box = boxFrom(from, at(e));
            if (box.w > 0.015 && box.h > 0.006) setHere([...here, box]);
          }}
          onPointerCancel={() => {
            start.current = null;
            setDrawing(null);
          }}
        >
          {here.map((b, i) => (
            <button
              key={i}
              type="button"
              aria-label={tr('Take this box off')}
              className="ub-blackout-box"
              style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` }}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => setHere(here.filter((_, j) => j !== i))}
            />
          ))}
          {drawing && <span className="ub-blackout-box is-drawing" style={{ left: `${drawing.x * 100}%`, top: `${drawing.y * 100}%`, width: `${drawing.w * 100}%`, height: `${drawing.h * 100}%` }} />}
        </div>
      </div>
      {pages > 1 && (
        <div className="ub-pager">
          <button type="button" className="ub-link" disabled={index === 0} onClick={() => setIndex(index - 1)} aria-label={tr('Page before')}>
            ‹
          </button>
          <span>{tr('Page {n} of {total}', { n: index + 1, total: pages })}</span>
          <button type="button" className="ub-link" disabled={index >= pages - 1} onClick={() => setIndex(index + 1)} aria-label={tr('Next page')}>
            ›
          </button>
        </div>
      )}
      {failed && <p className="ub-nudge">{tr('That PDF could not be read.')}</p>}
    </PhonePage>
  );
}

// ── Compare ─────────────────────────────────────────────────────────────────

function CompareScreen({ a, b }: { a: Side; b: Side }) {
  const go = usePaperNav((s) => s.go);
  const [got, setGot] = useState<Comparison | 'failed' | null>(null);
  useEffect(() => {
    let off = false;
    void (async () => {
      try {
        const [x, y] = await Promise.all([a.bytes(), b.bytes()]);
        if (!x || !y) throw new Error('gone');
        const result = await compare(x, y);
        if (!off) setGot(result);
      } catch {
        if (!off) setGot('failed');
      }
    })();
    return () => {
      off = true;
    };
  }, [a, b]);

  return (
    <PhonePage title={tr('Compare')} onBack={() => go({ compare: null })} backLabel={tr('Back')} className="ub-page" bodyClassName="ub-form">
      <p className="ub-compare-names">
        <del>{a.name}</del>
        <ins>{b.name}</ins>
      </p>
      {got === null && <p className="ub-lede">{tr('Reading both…')}</p>}
      {got === 'failed' && <p className="ub-nudge">{tr('That PDF could not be read.')}</p>}
      {got && got !== 'failed' && got.result === 'same' && <p className="ub-lede">{tr('The words are the same in both.')}</p>}
      {got && got !== 'failed' && got.result === 'unrelated' && <p className="ub-lede">{tr('These two have too little in common to line up.')}</p>}
      {got && got !== 'failed' && got.result === 'no-text' && (
        <p className="ub-lede">
          {got.which === 'both'
            ? tr('Neither has words to read. A scan is a picture of the page.')
            : tr('{name} has no words to read. A scan is a picture of the page.', { name: got.which === 'a' ? a.name : b.name })}
        </p>
      )}
      {got && got !== 'failed' && got.result === 'changes' && (
        <>
          <p className="ub-lede">
            {tr('Added: {n}', { n: got.added })} · {tr('Taken out: {n}', { n: got.removed })}
          </p>
          <ul className="ub-hunks">
            {got.hunks.map((h, i) => (
              <li key={i}>
                <span className="ub-hunk-page">{tr('Page {n}', { n: h.page + 1 })}</span>
                <p>
                  {h.runs.map((r, j) => {
                    const words = joinWords(r.items, j > 0);
                    return r.kind === 'insert' ? <ins key={j}>{words}</ins> : r.kind === 'delete' ? <del key={j}>{words}</del> : <span key={j}>{words}</span>;
                  })}
                </p>
              </li>
            ))}
          </ul>
        </>
      )}
    </PhonePage>
  );
}

// ── Scan ────────────────────────────────────────────────────────────────────

interface Shot {
  id: string;
  photo: HTMLCanvasElement;
  /** The photo, small, for the corner editor. */
  preview: string;
  quad: Quad;
  turns: number;
  page: ScanPage;
  url: string;
}

const COLOURS: { value: ScanColour; label: string }[] = [
  { value: 'colour', label: msg('Colour') },
  { value: 'grey', label: msg('Grey') },
  { value: 'bw', label: msg('Black and white') },
];

async function flatten(photo: HTMLCanvasElement, quad: Quad, colour: ScanColour, turns: number): Promise<ScanPage> {
  let page = await flattenPhoto(photo, quad, colour);
  for (let i = 0; i < turns % 4; i++) page = await rotatePage(page);
  return page;
}

function previewOf(photo: HTMLCanvasElement): string {
  const scale = Math.min(1, 1000 / Math.max(photo.width, photo.height));
  const small = document.createElement('canvas');
  small.width = Math.round(photo.width * scale);
  small.height = Math.round(photo.height * scale);
  small.getContext('2d')!.drawImage(photo, 0, 0, small.width, small.height);
  return small.toDataURL('image/jpeg', 0.7);
}

const urlOf = (page: ScanPage) => URL.createObjectURL(new Blob([page.jpeg as BlobPart], { type: 'image/jpeg' }));

function ScanScreen({ doc, first, flat }: { doc: string; first: File[]; flat?: boolean }) {
  const go = usePaperNav((s) => s.go);
  const add = usePapers((s) => s.add);
  const [shots, setShots] = useState<Shot[]>([]);
  const [colour, setColour] = useState<ScanColour>('colour');
  const [name, setName] = useState(() => `${tr('Scan')} ${showDate(todayIso())}`);
  const [busy, setBusy] = useState(true);
  const [problem, setProblem] = useState('');
  const [corners, setCorners] = useState<string | null>(null);
  const live = useRef<Shot[]>([]);
  live.current = shots;
  const colourNow = useRef(colour);
  colourNow.current = colour;

  // `whole`: a page from the phone's scanner is already cropped, so no corners are looked for.
  const take = async (files: File[], whole = false) => {
    setBusy(true);
    setProblem('');
    for (const file of files) {
      try {
        const photo = await decodePhoto(file);
        const quad = (!whole && detectDocument(photo)) || fullQuad(photo.width, photo.height);
        const page = await flatten(photo, quad, colourNow.current, 0);
        const shot: Shot = { id: crypto.randomUUID(), photo, preview: previewOf(photo), quad, turns: 0, page, url: urlOf(page) };
        setShots((all) => [...all, shot]);
      } catch {
        setProblem(tr('A photo could not be read.'));
      }
    }
    setBusy(false);
  };

  // Once, also where React runs an effect twice to test it (development).
  const begun = useRef(false);
  useEffect(() => {
    if (!begun.current) {
      begun.current = true;
      void take(first, flat);
    }
    return () => live.current.forEach((s) => URL.revokeObjectURL(s.url));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Make a shot's page again after its corners, turns or the colour changed. */
  const remake = async (id: string, change: Partial<Pick<Shot, 'quad' | 'turns'>>, withColour = colourNow.current) => {
    const was = live.current.find((s) => s.id === id);
    if (!was) return;
    const next = { ...was, ...change };
    const page = await flatten(next.photo, next.quad, withColour, next.turns);
    URL.revokeObjectURL(was.url);
    setShots((all) => all.map((s) => (s.id === id ? { ...next, page, url: urlOf(page) } : s)));
  };

  const recolour = async (value: ScanColour) => {
    setColour(value);
    setBusy(true);
    for (const s of live.current) await remake(s.id, {}, value);
    setBusy(false);
  };

  const save = async () => {
    setBusy(true);
    try {
      const title = name.trim() || tr('Scan');
      const bytes = await scansToPdf(shots.map((s) => s.page), paperForLocale(locale()), title);
      const made = await add({ doc, name: title, kind: 'scan', locked: false, pages: shots.length }, bytes);
      go({ scan: null, paper: made.id });
    } catch {
      setProblem(tr('The scan could not be saved.'));
      setBusy(false);
    }
  };

  const editing = shots.find((s) => s.id === corners);
  return (
    <>
      <PhonePage
        title={tr('Scan')}
        onBack={() => go({ scan: null })}
        backLabel={tr('Job')}
        className="ub-page"
        bodyClassName="ub-form"
        footer={
          <button type="button" className="ub-btn ub-btn-wide" disabled={busy || !shots.length} onClick={() => void save()}>
            {busy ? tr('Working…') : tr('Save')}
          </button>
        }
      >
        <label className="ub-field">
          <span>{tr('Name')}</span>
          <input className="ub-input" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="ub-choices" role="radiogroup" aria-label={tr('Colour')}>
          {COLOURS.map((c) => (
            <button key={c.value} type="button" role="radio" aria-checked={colour === c.value} className="ub-choice" disabled={busy} onClick={() => void recolour(c.value)}>
              {tr(c.label)}
            </button>
          ))}
        </div>
        <ul className="ub-shots">
          {shots.map((s, i) => (
            <li key={s.id}>
              <img src={s.url} alt={tr('Page {n}', { n: i + 1 })} />
              <div className="ub-shot-acts">
                <button type="button" className="ub-link" onClick={() => setCorners(s.id)}>
                  {tr('Corners')}
                </button>
                <button type="button" className="ub-link" disabled={busy} onClick={() => void remake(s.id, { turns: s.turns + 1 })}>
                  {tr('Turn')}
                </button>
                <button
                  type="button"
                  className="ub-link"
                  onClick={() => {
                    URL.revokeObjectURL(s.url);
                    setShots((all) => all.filter((x) => x.id !== s.id));
                  }}
                >
                  {tr('Remove')}
                </button>
              </div>
            </li>
          ))}
        </ul>
        <label className="ub-add">
          {tr('Add a page')}
          <input
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = '';
              if (files.length) void take(files);
            }}
          />
        </label>
        {problem && <p className="ub-nudge">{problem}</p>}
      </PhonePage>
      {editing && (
        <CornerScreen
          shot={editing}
          onBack={() => setCorners(null)}
          onDone={(quad) => {
            setCorners(null);
            void remake(editing.id, { quad });
          }}
        />
      )}
    </>
  );
}

function CornerScreen({ shot, onBack, onDone }: { shot: Shot; onBack: () => void; onDone: (quad: Quad) => void }) {
  const { width, height } = shot.photo;
  const [quad, setQuad] = useState<Quad>(shot.quad);
  const held = useRef<number | null>(null);
  const ok = isConvexQuad(quad);
  const move = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (held.current === null) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = Math.min(width, Math.max(0, ((e.clientX - r.left) / r.width) * width));
    const y = Math.min(height, Math.max(0, ((e.clientY - r.top) / r.height) * height));
    const next = quad.map((p, i) => (i === held.current ? { x, y } : p)) as Quad;
    setQuad(next);
  };
  const grip = Math.max(width, height) * 0.045;
  return (
    <PhonePage
      title={tr('Corners')}
      onBack={onBack}
      backLabel={tr('Back')}
      className="ub-page"
      bodyClassName="ub-form"
      actions={
        <button type="button" className="ub-link" onClick={() => setQuad(fullQuad(width, height))}>
          {tr('Whole photo')}
        </button>
      }
      footer={
        <button type="button" className="ub-btn ub-btn-wide" disabled={!ok} onClick={() => onDone(quad)}>
          {tr('Use these corners')}
        </button>
      }
    >
      <div className="ub-corners" style={{ aspectRatio: `${width} / ${height}` }}>
        <img src={shot.preview} alt="" />
        <svg
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="none"
          onPointerMove={move}
          onPointerUp={() => (held.current = null)}
          onPointerCancel={() => (held.current = null)}
        >
          <polygon points={quad.map((p) => `${p.x},${p.y}`).join(' ')} data-ok={ok || undefined} />
          {quad.map((p, i) => (
            <circle
              key={i}
              cx={p.x}
              cy={p.y}
              r={grip}
              onPointerDown={(e) => {
                held.current = i;
                e.currentTarget.ownerSVGElement?.setPointerCapture(e.pointerId);
              }}
            />
          ))}
        </svg>
      </div>
    </PhonePage>
  );
}
