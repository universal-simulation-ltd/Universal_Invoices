import { soldBy } from '../lib/soldBy';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { saveBlob } from '@unisim/media/save';
import { computeTotals, formatMoney, notesPlainText, type BusinessSection } from '@unisim/doc';
import { useDefaultView, useUserPrefs } from '@unisim/sdk';
import { cataloguePictures } from '../lib/arrange';
import { blankLine, clientFromSnapshot, clientSnapshot, issuerSnapshot, lineFromProduct, pdfFileName, newLineRate, pdfFingerprint, withClientTax, withOverseasAnswer, withLanguage, withTaxMode } from '../lib/convert';
import { renderPdf } from '../lib/pdf';
import { todayIso } from '../lib/numbering';
import { getScope } from '../lib/store';
import { canSendToExports, EXPORTS_PATH, hasNegativeLine, leaveForExports } from '../lib/toExports';
import { amountsIn, minorPerUnit } from '../lib/money';
import { CURRENCY_CHOICES, DOC_LANGUAGES, taxNameOf, type DocLine, type InvoiceDoc, type VersionReason } from '../lib/types';
import { removeVersion, restoreVersion, withVersion } from '../lib/versions';
import { frenchEInvoicing } from '../lib/france';
import { FACTURX_PDF_READY, facturXGate, facturXOffered, facturXPdfFile, facturXXmlFile } from '../lib/facturxFile';
import { clientCountry, taxForClient, taxQuestion } from '../lib/business';
import { isDefaultTaxNote } from '../lib/legal';
import { OVERSEAS_RATE } from '../lib/overseas';
import TaxQuestion from './TaxQuestion';
import { PANES, PANE_IDS, PANE_VIEW_ID, paneFallback, type Pane } from '../lib/panes';
import { FRENCH_NOTE_SEEN } from './shownKinds';
import { useAppStore } from '../stores/appStore';
import { fileSize, openAttachment } from './attachments';
import CataloguePicker from './CatalogueAdd';
import CurrencyConvert from './CurrencyConvert';
import CustomsCopy from './CustomsCopy';
import DocumentJourney, { UploadStep, confirmMakeFrom } from './DocumentJourney';
import DocumentVersions from './DocumentVersions';
import FacturXDialog, { type FacturXOutcome, type FacturXWant } from './FacturXDialog';
import LineFields from './LineFields';
import LinesSummary, { TotalsFields } from './LinesSummary';
import MoreMenu, { menuItem } from './MoreMenu';
import { LateWording, PaymentsField, RepeatField } from './PaymentExtras';
import { handToMail } from './sendDoc';
import { reminderMail, sendMail } from '../lib/send';
import { balanceOf } from '../lib/owed';
import NotesEditor from './NotesEditor';
import PdfPreview from './PdfPreview';
import ShareLink from './ShareLink';
import SignDialog, { type Signed } from './SignDialog';
import { DecimalInput, ExampleChip, Field, LinesInput, btnGhost, btnPrimary, card, checkboxCls, confirmAction, inputCls, sectionTitle, selectBase, selectCls, useMedia } from './ui';
import { locale, msg, rich, tr, trn } from '../i18n/tr';
import { kindName } from '../i18n/names';

/**
 * The form's sections, the fields each one edits, and the parts of the PDF it
 * fills in. Each section keeps its edits until its Save (James, 2026-11-03:
 * "On each section have 'save' button after an edit which then refreshes the
 * PDF as opposed to always refreshing the pdf every edit") — or until you
 * leave the box you are typing in (later the same day: "auto update pdf edit
 * when clicking out of box"), when it saves itself and the preview flashes
 * what changed.
 */
type SectionId = 'from' | 'document' | 'client' | 'lines' | 'payment' | 'terms';
// In the order the PDF prints them (James, 2026-11-30: "put the payment
// details under the notes section (left column) so it matches the live
// preview order"): Notes and more — the totals, the signature, the notes —
// then Payment details.
const FIELDS: Record<SectionId, (keyof InvoiceDoc)[]> = {
  from: ['issuer'],
  document: ['number', 'date', 'validUntil', 'dueDate', 'subject', 'reference', 'creditOf'],
  client: ['clientId', 'client', 'endUser', 'deliverTo'],
  lines: ['lines', 'showUnits', 'showOrigin'],
  // Payment details and Notes and more were one section, "Terms and notes",
  // until 2026-11-10 (James: "split terms and notes into two separate
  // sections", and "use 'Notes and more' instead as payment terms will go in
  // new payment section"). The id stays `terms` so folded state carries over.
  // The totals and the overall discount moved here from Lines on 2026-11-30
  // (James: "Include totals with notes and more as that is where VAT etc is
  // defined").
  terms: ['discount', 'deposit', 'taxMode', 'currency', 'taxNote', 'taxSupply', 'taxName', 'signature', 'notes', 'notesMarkup', 'language', 'numberStyle'],
  payment: ['paymentTerms', 'paid', 'status', 'payments', 'recurring'],
};
const PDF_PARTS: Record<SectionId, BusinessSection[]> = {
  from: ['issuer'],
  document: ['document'],
  client: ['client'],
  lines: ['lines'],
  terms: ['totals', 'signature', 'notes'],
  // `payment` is the payment terms and bank rows (@unisim/doc 0.19.0); `terms`
  // is what older renderers tagged the payment terms with.
  payment: ['payment', 'terms'],
};
const SECTIONS = Object.keys(FIELDS) as SectionId[];
const SECTION_TITLES: Record<SectionId, string> = { from: msg('From'), document: msg('Document'), client: msg('Client'), lines: msg('Lines'), payment: msg('Payment details'), terms: msg('Notes and more') };

/** `doc` with `section`'s fields taken from `from`. Keys set to undefined are kept, so clearing a date saves. */
function withFields(doc: InvoiceDoc, from: InvoiceDoc, sections: Iterable<SectionId>): InvoiceDoc {
  const out = { ...doc } as Record<string, unknown>;
  for (const s of sections) {
    for (const k of FIELDS[s]) out[k] = from[k];
    // The bank lines print with the payment terms, so they are edited — and
    // saved — in Payment details; the rest of `issuer` is From's (James, 2026-11-03).
    const issuer = out.issuer as InvoiceDoc['issuer'];
    if (s === 'from') out.issuer = { ...from.issuer, bank: issuer.bank };
    if (s === 'payment') out.issuer = { ...issuer, bank: from.issuer.bank };
  }
  return out as unknown as InvoiceDoc;
}

/** The form section that fills in a part of the PDF. */
const SECTION_OF = Object.fromEntries(SECTIONS.flatMap((id) => PDF_PARTS[id].map((part) => [part, id]))) as Record<BusinessSection, SectionId>;

/** The parts of the PDF a click edits on the page itself, and the section whose fields open there (lines have their own editor). */
// The totals open the tax, currency and overall discount (Notes and more's since 2026-11-30).
const ON_PAGE: Partial<Record<BusinessSection, SectionId>> = { totals: 'terms', issuer: 'from', document: 'document', client: 'client', payment: 'payment', terms: 'payment', notes: 'terms', signature: 'terms' };
const ON_PAGE_PARTS = Object.keys(ON_PAGE) as BusinessSection[];

/**
 * One document: the form on the left, the real PDF on the right. Full width
 * on purpose — the editor is the app, and a narrow card in the middle of a
 * wide screen (Universal Exports' editor, backlogged 2026-10-29) wastes the
 * room the preview needs.
 */
export default function DocumentEditor({ doc }: { doc: InvoiceDoc }) {
  const { companies, clients, products, folders, updateDocument, storeNow, notify, convert, deleteMany, duplicate, open, saveClient } = useAppStore();
  const company = companies.find((c) => c.id === doc.companyId);
  // Live edit, Classic editor or PDF preview (lib/panes.ts).
  const paneView = useDefaultView<Pane>(PANE_VIEW_ID, paneFallback(), { views: PANE_IDS });
  const [pane, setPane] = useState<Pane>(paneView.defaultView);
  const wide = useMedia('(min-width: 1024px)');
  const [customs, setCustoms] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const advancedId = useId();

  // The working copy, and the sections with edits not saved yet.
  const [draft, setDraft] = useState(doc);
  const [dirty, setDirty] = useState<Set<SectionId>>(new Set());
  // The document changed underneath (a journey mark, another device): take
  // it, keeping what is being edited.
  useEffect(() => {
    setDraft((d) => withFields(doc, d, dirty));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- on the saved document only
  }, [doc]);
  const edit = (section: SectionId, patch: Partial<InvoiceDoc>) => {
    // The text box this edit was typed in, if it was: the section saves once you leave it.
    const el = document.activeElement;
    boxOf.current.set(section, isTextBox(el) ? el : null);
    setDraft((d) => ({ ...d, ...patch }));
    setDirty((s) => new Set(s).add(section));
  };
  // The client's country, when a saved client has one its address does not say.
  const placed = (d: InvoiceDoc) => ({ country: clients.find((c) => c.id === d.clientId)?.country, address: d.client.address });
  const setTax = (next: Pick<InvoiceDoc, 'taxMode' | 'taxNote' | 'lines'> & Partial<Pick<InvoiceDoc, 'taxSupply'>>) => {
    edit('terms', { taxMode: next.taxMode, taxNote: next.taxNote, taxSupply: next.taxSupply });
    if (next.lines.some((l, i) => l !== draft.lines[i])) edit('lines', { lines: next.lines });
  };
  // Picked by hand: the overseas question has its answer.
  const setTaxMode = (taxMode: InvoiceDoc['taxMode']) => setTax({ ...withTaxMode(draft, taxMode, company), taxSupply: company && taxQuestion(company, placed(draft)) ? 'checked' : undefined });
  const save = (sections: Iterable<SectionId>) => {
    const list = [...sections];
    if (!list.length) return doc;
    const next = withFields(doc, draft, list);
    updateDocument(next);
    setDirty((s) => new Set([...s].filter((x) => !list.includes(x))));
    return next;
  };
  const cancel = (section: SectionId) => {
    setDraft((d) => withFields(d, doc, [section]));
    setDirty((s) => new Set([...s].filter((x) => x !== section)));
  };

  // Saving as you go: a section saves once you leave the box you typed in. A
  // text box keeps its edits while the cursor is in it (so Cancel still has
  // something to undo); a list, a tick box, a picture or a line added or moved
  // saves straight away. A press on Cancel holds the save — the box it takes
  // the cursor from would otherwise save just before the Cancel lands.
  const boxOf = useRef(new Map<SectionId, Element | null>());
  const holding = useRef(false);
  const [left, setLeft] = useState(0);
  const hold = () => {
    holding.current = true;
    window.addEventListener(
      'pointerup',
      () =>
        setTimeout(() => {
          holding.current = false;
          setLeft((n) => n + 1);
        }),
      { once: true },
    );
  };
  useEffect(() => {
    if (!dirty.size) return;
    const t = setTimeout(() => {
      if (holding.current) return;
      const done = [...dirty].filter((s) => !stillIn(s, boxOf.current.get(s)));
      if (done.length) save(done);
    });
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `save` reads this render's draft
  }, [dirty, draft, left]);

  // Leaving the document saves what is open — nothing typed is lost. Not a
  // deleted one: saving it would bring it back.
  const latest = useRef({ draft, dirty, doc });
  latest.current = { draft, dirty, doc };
  useEffect(
    () => () => {
      const { draft: d, dirty: ds, doc: saved } = latest.current;
      if (ds.size && useAppStore.getState().documents.some((x) => x.id === saved.id)) {
        useAppStore.getState().updateDocument(withFields(saved, d, ds));
      }
    },
    [],
  );
  useEffect(() => {
    if (!dirty.size) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty.size]);

  // Cmd/Ctrl+S saves every section.
  const onKeyDown = (e: React.KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      save(dirty);
    }
  };

  // The section being worked in — hovered, else the one with the cursor — is
  // marked on the preview.
  const [hovered, setHovered] = useState<SectionId | null>(null);
  const [focused, setFocused] = useState<SectionId | null>(null);
  const pointed = hovered ?? focused;

  // Every section starts folded (James, 2026-11-03: "have all collapsed and
  // on the viewer on hover highlight a section and on click open that
  // collapsible"): the PDF is the map, a click on a part of it opens its section.
  const [collapsed, setCollapsed] = useState<Set<SectionId>>(() => new Set(SECTIONS));
  const toggle = useCallback((id: SectionId) => {
    setCollapsed((c) => {
      const next = new Set(c);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  // The section under the pointer on the preview, and the one a click on it opened (to scroll to).
  const [overPart, setOverPart] = useState<BusinessSection | null>(null);
  const overSection = overPart ? SECTION_OF[overPart] : null;
  const [reveal, setReveal] = useState<{ id: SectionId; at: number } | null>(null);
  const openFromPdf = (part: BusinessSection) => {
    const id = SECTION_OF[part];
    if (!id) return;
    setCollapsed((c) => new Set([...c].filter((x) => x !== id)));
    setPane('classic');
    setReveal({ id, at: Date.now() });
  };
  useEffect(() => {
    if (!reveal) return;
    document.querySelector(`[data-section="${reveal.id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [reveal]);

  // The signed copy (SignDialog), while it is still of this document.
  const signedCurrent = !!doc.signed && doc.signed.fingerprint === pdfFingerprint(doc);
  const signedBlob = useMemo(() => {
    if (!doc.signed) return undefined;
    const { dataUrl, type } = doc.signed.file;
    const binary = atob(dataUrl.slice(dataUrl.indexOf(',') + 1));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type });
  }, [doc.signed]);
  const [signing, setSigning] = useState<Blob | null>(null);
  const onSigned = useCallback(
    async ({ name, bytes, verifyUrl }: Signed) => {
      const blob = new Blob([bytes], { type: 'application/pdf' });
      const dataUrl = await new Promise<string>((resolve) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result as string);
        r.readAsDataURL(blob);
      });
      const latestDoc = withVersion(useAppStore.getState().documents.find((x) => x.id === doc.id) ?? doc, 'sign');
      updateDocument({
        ...latestDoc,
        signed: { file: { name, type: 'application/pdf', size: blob.size, dataUrl }, fingerprint: pdfFingerprint(latestDoc), at: Date.now(), ...(verifyUrl ? { verifyUrl } : {}) },
      });
      setSigning(null);
      useAppStore.setState({ notice: tr('Signed. The preview, Download and Share now use the signed copy.') });
    },
    [doc, updateDocument],
  );

  // Saving the PDF then asks whether to share it, privately (ShareLink).
  // Unsaved edits are saved first — the download is what the form says —
  // and a current signed copy is what downloads.
  const [shareSignal, setShareSignal] = useState(0);
  const [askSignal, setAskSignal] = useState(0);
  const download = async () => {
    const saved = save(dirty);
    updateDocument(withVersion(savedNow(), 'download'));
    if (signedCurrent && signedBlob && !dirty.size) await saveBlob(signedBlob, doc.signed!.file.name);
    else await saveBlob(renderPdf(saved).blob, pdfFileName(saved));
    setAskSignal((n) => n + 1);
  };
  // Export → Download the XML (docs/facturx.md). Saved first, like Download
  // PDF; then the checks, and only a document that passes them gives a file.
  // Download Factur-X, the PDF with the XML inside, is held back behind
  // FACTURX_PDF_READY until the PDF is a real PDF/A-3; it would be made from
  // the document as it stands, never the signed copy.
  const [facturX, setFacturX] = useState<FacturXOutcome | null>(null);
  const downloadFacturX = async (want: FacturXWant) => {
    const saved = save(dirty);
    if (want === 'pdf' && !FACTURX_PDF_READY) return;
    const gate = facturXGate(saved);
    const signed = !!saved.signed;
    if (!gate.ok) return setFacturX({ gate, signed });
    try {
      const file = want === 'pdf' ? await facturXPdfFile(saved, gate.xml) : facturXXmlFile(saved, gate.xml);
      updateDocument(withVersion(savedNow(), 'download'));
      await saveBlob(file.blob, file.name);
      setFacturX({ gate, signed, done: { want, name: file.name } });
    } catch {
      setFacturX(null);
      useAppStore.setState({ notice: tr('The Factur-X file could not be made.') });
    }
  };
  // Export → Share document, and Share under PDF preview: what is about to be
  // shared is saved as a version, then the link's panel opens (ShareLink).
  const share = () => {
    snapshot('share');
    setShareSignal((n) => n + 1);
  };
  // Universal Exports takes it from this browser's storage (lib/toExports.ts).
  const sendToExports = async () => {
    const saved = save(dirty);
    if (hasNegativeLine(saved)) return notify(tr('Universal Exports can’t take a line below zero. Remove it, or give it as a discount.'));
    await storeNow(saved.id);
    if (!leaveForExports(saved, clients.find((c) => c.id === saved.clientId), getScope())) return notify(tr('This browser would not pass the document on. Its storage may be full or blocked.'));
    location.assign(EXPORTS_PATH);
  };
  // Export → Send by email, and Send a reminder: the message is written here
  // and the device's own mail sends it (lib/send.ts). Saved first, like
  // Download; a current signed copy is what goes.
  const sendOut = async (reminder: boolean) => {
    const saved = save(dirty);
    const pdf = signedCurrent && signedBlob && !dirty.size ? signedBlob : renderPdf(saved).blob;
    const mail = reminder ? reminderMail(saved, useAppStore.getState().documents) : sendMail(saved);
    const said = await handToMail(pdf, pdfFileName(saved), mail);
    if (said === null) return;
    const now = useAppStore.getState().documents.find((x) => x.id === saved.id) ?? saved;
    updateDocument(
      reminder
        ? { ...now, reminders: [...(now.reminders ?? []), Date.now()] }
        : { ...withVersion(now, 'share'), sentAt: Date.now(), status: now.status === 'draft' ? 'sent' : now.status },
    );
    notify(said);
  };
  const owing = doc.kind === 'invoice' && !doc.paid && doc.status !== 'cancelled' && balanceOf(doc, useAppStore.getState().documents) > 0;
  const sign = () => setSigning(renderPdf(save(dirty)).blob);
  const print = () => {
    const saved = save(dirty);
    printPdf(signedCurrent && signedBlob && !dirty.size ? signedBlob : renderPdf(saved).blob);
  };

  // Lines edited on the preview (James, 2026-11-10: "edit directly onto the
  // PDF preview"): the row whose editor is open, and the last one removed,
  // for its Undo.
  const [lineOpen, setLineOpen] = useState<number | null>(null);
  // A line opened from the Lines section where the preview cannot take it (a
  // phone's form pane, a signed copy on show): its fields open under its row.
  const [formLine, setFormLine] = useState<number | null>(null);
  const [removed, setRemoved] = useState<{ line: DocLine; index: number; at: number } | null>(null);
  // The rest of the page, the same way (backlog, 2026-11-10: "parties, dates
  // and notes on the page"): the part whose section's fields are open on it.
  const [partOpen, setPartOpen] = useState<BusinessSection | null>(null);
  const partSection = partOpen ? ON_PAGE[partOpen] : undefined;
  useEffect(() => {
    setLineOpen(null);
    setFormLine(null);
    setPartOpen(null);
    setRemoved(null);
  }, [doc.id]);
  useEffect(() => {
    if (!removed) return;
    const t = setTimeout(() => setRemoved(null), 10_000);
    return () => clearTimeout(t);
  }, [removed]);
  const catalogue = products.filter((p) => soldBy(p, doc.companyId, companies));
  const pictures = cataloguePictures(catalogue, folders);
  const onPage = wide && !signedCurrent;
  // The page redraws when an edit is saved: on Done, on another row, and when
  // the cursor leaves the editor — as leaving a box in the form does.
  const saveLines = () => {
    if (dirty.has('lines')) save(['lines']);
  };
  const openLine = (line: number | null) => {
    saveLines();
    if (line !== null) setPartOpen(null);
    setLineOpen(line);
  };
  const savePart = () => {
    if (partSection && dirty.has(partSection)) save([partSection]);
  };
  const openPart = (part: BusinessSection | null) => {
    savePart();
    if (part) {
      saveLines();
      setLineOpen(null);
    }
    setPartOpen(part);
  };
  // A row dragged on the preview to slot `to` (PdfPreview). The open editor,
  // if any, stays on the same line wherever it lands.
  const moveLine = (from: number, to: number) => {
    if (from >= draft.lines.length) return;
    const openId = lineOpen !== null ? draft.lines[lineOpen]?.id : undefined;
    const next = [...draft.lines];
    const [line] = next.splice(from, 1);
    next.splice(to > from ? to - 1 : to, 0, line);
    edit('lines', { lines: next });
    if (openId) setLineOpen(next.findIndex((l) => l.id === openId));
  };
  const addLine = (line: DocLine) => {
    edit('lines', { lines: [...draft.lines, line] });
    setLineOpen(draft.lines.length);
  };
  // The catalogue picker (CatalogueAdd.tsx): its tiles add lines without
  // opening them, so several go in at once; closing it saves, and the page redraws.
  const [picking, setPicking] = useState(false);

  // Versions (lib/versions.ts). What is being edited is saved first, so a
  // version is of the document as the form reads now.
  // The French e-invoicing note, until "Got it" (lib/france.ts).
  const { pref, setPref } = useUserPrefs();
  const frenchNoteSeen = pref<boolean>(FRENCH_NOTE_SEEN, false) === true;
  const savedNow = () => useAppStore.getState().documents.find((x) => x.id === doc.id) ?? doc;
  const snapshot = (reason: VersionReason, name?: string) => {
    save(dirty);
    updateDocument(withVersion(savedNow(), reason, name));
  };
  // The currency picked by hand keeps the numbers: £15.00 is $15.00. Yen have
  // no hundredths, so to or from them every stored amount is rewritten (¥15),
  // in one save and with a version kept first. Straight back again, with no
  // amount touched since, the pence the yen dropped come back too.
  const beforeYen = useRef<{ now: string; was: Partial<InvoiceDoc> } | null>(null);
  const amounts = (x: InvoiceDoc) => ({ lines: x.lines, discount: x.discount, payments: x.payments, imported: x.imported });
  const setCurrency = (currency: InvoiceDoc['currency'], converted: Partial<InvoiceDoc> = {}) => {
    if (minorPerUnit(currency) === minorPerUnit(draft.currency)) return edit('terms', { currency });
    snapshot('convert');
    const from = savedNow();
    const back = beforeYen.current;
    const next = back && back.now === JSON.stringify(amounts(from)) ? { ...from, ...back.was, currency } : { ...from, ...amountsIn(from, currency) };
    const done = { ...next, ...converted };
    beforeYen.current = minorPerUnit(currency) === 1 ? { now: JSON.stringify(amounts(done)), was: amounts(from) } : null;
    setRemoved(null);
    updateDocument(done);
  };

  const d = draft;
  // A line's fields: in the card on the preview, or under its row in the Lines section.
  const lineEditor = (i: number | null, setOpen: (n: number | null) => void, done: () => void) =>
    i !== null && d.lines[i] && (
      <>
        <LineFields
          key={d.lines[i].id}
          doc={d}
          index={i}
          pictures={pictures}
          total={formatMoney(computeTotals(d).lines[i], d.currency, d.numberStyle, true)}
          autoFocus
          onSet={(patch) => edit('lines', { lines: d.lines.map((l, n) => (n === i ? { ...l, ...patch } : l)) })}
          onMove={(by) => {
            const next = [...d.lines];
            const [line] = next.splice(i, 1);
            next.splice(i + by, 0, line);
            edit('lines', { lines: next });
            setOpen(i + by);
          }}
          onRemove={() => {
            setRemoved({ line: d.lines[i], index: i, at: Date.now() });
            edit('lines', { lines: d.lines.filter((_, n) => n !== i) });
            setOpen(null);
          }}
        />
        <div className="mt-3 flex justify-end">
          <button type="button" className={btnPrimary} onClick={done}>{tr('Done')}</button>
        </div>
      </>
    );
  // A row of the Lines section: the card on the preview where it can take it,
  // else the fields under the row.
  const openFromList = (i: number) => {
    if (onPage) return openLine(i === lineOpen ? null : i);
    saveLines();
    setFormLine(i === formLine ? null : i);
  };
  const removedChip = removed && Date.now() - removed.at < 10_000 && (
    <span className="flex items-center gap-2 rounded-full bg-slate-900 px-3 py-1 text-xs text-white shadow dark:bg-slate-100 dark:text-slate-900">{rich('Line removed{button}', { button: <button
        type="button"
        className="font-semibold underline"
        onClick={() => {
          const next = [...d.lines];
          next.splice(Math.min(removed.index, next.length), 0, removed.line);
          edit('lines', { lines: next });
          setRemoved(null);
        }}
      >{tr('Undo')}</button> })}
    </span>
  );
  const addBlank = () => {
    const line = blankLine(newLineRate(d, company, undefined, placed(d)));
    if (onPage) return addLine(line);
    edit('lines', { lines: [...draft.lines, line] });
    setFormLine(draft.lines.length);
  };
  const dated = d.kind === 'invoice' ? 'dueDate' : d.kind === 'delivery-note' || d.kind === 'credit-note' ? null : 'validUntil';
  const expired = dated === 'validUntil' && !!d.validUntil && d.validUntil <= d.date;
  // Which of the company's accounts the document's bank lines are, if any.
  const sameLines = (a: string[], b: string[]) => a.map((x) => x.trim()).filter(Boolean).join('\n') === b.map((x) => x.trim()).filter(Boolean).join('\n');
  const bankChoice = !company ? 'edited' : sameLines(d.issuer.bank, company.bank) ? 'main' : (company.moreBanks?.find((b) => sameLines(b.lines, d.issuer.bank))?.id ?? 'edited');
  // The company's accounts, offered when the prices are converted to another currency.
  const banks = company
    ? [{ id: 'main', label: company.bank[0] ? tr('Main account: {account}', { account: company.bank[0] }) : tr('Main account'), lines: company.bank }, ...(company.moreBanks ?? []).map((b) => ({ id: b.id, label: b.label || b.lines[0] || tr('Unnamed account'), lines: b.lines }))].filter((b) => b.lines.some((l) => l.trim()))
    : [];
  const section = (id: SectionId) => ({
    id,
    dirty: dirty.has(id),
    collapsed: collapsed.has(id),
    marked: overSection === id,
    onToggle: () => toggle(id),
    onSave: () => save([id]),
    onCancel: () => cancel(id),
    onPoint: (on: boolean) => setHovered(on ? id : null),
    onLeave: () => setLeft((n) => n + 1),
    onHold: hold,
    onFocusIn: (on: boolean) => setFocused((f) => (on ? id : f === id ? null : f)),
  });

  // Each section's fields, written once: in the form, and in the card that
  // opens on the page when that part of the PDF is clicked.
  const fromActions =
    company && (
      <button
        type="button"
        className={btnGhost}
        title={tr('This document keeps the company details it was made with. Take the current ones instead.')}
        onClick={() => {
          // Its bank too, which is Payment details' to save.
          edit('from', { issuer: issuerSnapshot(company) });
          edit('payment', {});
        }}
      >{tr('Use current company details')}</button>
    );
  const fromBody = (
    <>
      <p className="text-sm font-medium text-slate-800 dark:text-slate-200">{d.issuer.name || tr('No company')}</p>
      {d.issuer.address.length > 0 && <p className="text-sm text-slate-500 dark:text-slate-400">{d.issuer.address.filter(Boolean).join(', ')}</p>}
      {/* Who the client deals with on THIS document (James, 2026-12-21: "Add
          per document contact / contact override"). The company's own
          contact, in Your companies, is what new documents start with. */}
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        {(['name', 'phone', 'email'] as const).map((k) => (
          <Field key={k} label={k === 'name' ? tr('Your contact') : k === 'phone' ? tr('Phone') : tr('Email')}>
            <input
              className={inputCls}
              type={k === 'email' ? 'email' : k === 'phone' ? 'tel' : 'text'}
              value={d.issuer.contact[k]}
              onChange={(e) => edit('from', { issuer: { ...d.issuer, contact: { ...d.issuer.contact, [k]: e.target.value } } })}
            />
          </Field>
        ))}
      </div>
    </>
  );
  const documentBody = (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label={tr('Number')}>
        <input className={inputCls} value={d.number} onChange={(e) => edit('document', { number: e.target.value })} />
      </Field>
      <Field label={tr('Date')}>
        <input type="date" className={inputCls} value={d.date} onChange={(e) => edit('document', { date: e.target.value })} />
      </Field>
      {dated && (<Field label={dated === 'dueDate' ? tr('Due date') : tr('Valid until')}>
          <input
            type="date"
            className={`${inputCls} ${expired ? 'ring-2 ring-amber-400' : ''}`}
            value={d[dated] ?? ''}
            aria-invalid={expired || undefined}
            onChange={(e) => edit('document', { [dated]: e.target.value || undefined })}
          />
          {/* James, 2026-11-03: "warn if validity … is the date of the document or earlier". */}
          {expired && (<span className="mt-1 block text-xs font-medium text-amber-700 dark:text-amber-400">
              {d.validUntil === d.date ? tr('This is the document’s own date: the offer would have expired as it is sent.') : tr('This is before the document’s date: the offer would have expired as it is sent.')}</span>)}
        </Field>)}
      <Field label={tr('Subject')} className={dated ? '' : 'sm:col-span-2'}>
        <input className={inputCls} value={d.subject} placeholder={tr('Quote for…')} onChange={(e) => edit('document', { subject: e.target.value })} />
      </Field>
      {d.kind === 'credit-note' ? (<>
          <Field label={tr('Invoice it credits')} hint={tr('Its number. A credit note has to say which invoice it corrects.')}>
            <input
              className={`${inputCls} ${d.creditOf?.number.trim() ? '' : 'ring-2 ring-amber-400'}`}
              value={d.creditOf?.number ?? ''}
              onChange={(e) => edit('document', { creditOf: e.target.value || d.creditOf?.date ? { ...d.creditOf, number: e.target.value } : undefined })}
            />
          </Field>
          <Field label={tr('Date of that invoice')}>
            <input type="date" className={inputCls} value={d.creditOf?.date ?? ''} onChange={(e) => edit('document', { creditOf: { number: d.creditOf?.number ?? '', date: e.target.value || undefined } })} />
          </Field>
        </>) : (<Field label={tr('Their reference')} hint={tr('Their PO number. Printed Your ref., and kept on the invoice.')}>
        <input className={inputCls} value={d.reference ?? ''} placeholder="PO 1234" onChange={(e) => edit('document', { reference: e.target.value || undefined })} />
      </Field>)}
    </div>
  );
  const clientActions = (
    <>
      {clients.length > 0 && (<select
          className={selectBase}
          value={d.clientId ?? ''}
          aria-label={tr('Choose a client')}
          onChange={(e) => {
            const c = clients.find((x) => x.id === e.target.value);
            if (!c) return;
            edit('client', { clientId: c.id, client: clientSnapshot(c) });
            // Where they are picks the tax (James, 2026-12-21).
            setTax(withClientTax(d, company, c, placed(d)));
          }}
        >
          <option value="">{tr('Choose a saved client…')}</option>
          {[...clients]
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
        </select>)}
      {!d.clientId && d.client.name.trim() && (<button
          type="button"
          className={btnGhost}
          onClick={() => {
            const client = clientFromSnapshot(d.client);
            void saveClient(client);
            edit('client', { clientId: client.id });
          }}
        >{tr('Save to clients')}</button>)}
    </>
  );
  const clientBody = (
    <>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Field label={tr('Name')}>
          <input className={inputCls} value={d.client.name} onChange={(e) => edit('client', { client: { ...d.client, name: e.target.value } })} />
        </Field>
        <Field label={tr('Client no.')}>
          <input className={inputCls} value={d.client.reference} onChange={(e) => edit('client', { client: { ...d.client, reference: e.target.value } })} />
        </Field>
        <Field label={tr('Address')} className="sm:col-span-2">
          <LinesInput rows={3} value={d.client.address} onChange={(address) => {
              edit('client', { client: { ...d.client, address } });
              // Typed by hand: a new country decides the no-VAT mode and its wording again, unless the wording is yours.
              const client = { ...placed(d), address, vatNumber: d.client.vatNumber };
              if (company && d.taxMode !== 'standard' && isDefaultTaxNote(d.taxNote) && clientCountry(client) !== clientCountry(placed(d)) && taxForClient(company, client)) setTax(withClientTax(d, company, client, placed(d)));
            }} />
        </Field>
        <Field label={tr('VAT no.')}>
          <input
            className={inputCls}
            value={d.client.vatNumber ?? ''}
            onChange={(e) => {
              const client: InvoiceDoc['client'] = { ...d.client, vatNumber: e.target.value };
              if (!e.target.value) delete client.vatNumber;
              edit('client', { client });
            }}
          />
        </Field>
      </div>
      {/* Printed "Attn: name, role" and the email under the address.
          One under another, each the full width (James, 2026-11-03:
          "stack contact name, role, email, so each gets more space"). */}
      <div className="mt-3 grid gap-3">
        {(['name', 'role', 'email'] as const).map((k) => (
          <Field key={k} label={k === 'name' ? tr('Contact name') : k === 'role' ? tr('Role') : tr('Email')}>
            <input
              className={inputCls}
              type={k === 'email' ? 'email' : 'text'}
              value={d.client.contact?.[k] ?? ''}
              onChange={(e) => {
                const contact = { name: '', role: '', email: '', ...d.client.contact, [k]: e.target.value };
                const client: InvoiceDoc['client'] = { ...d.client, contact };
                if (!contact.name && !contact.role && !contact.email) delete client.contact;
                edit('client', { client });
              }}
            />
          </Field>
        ))}
      </div>
      {/* A dealer ordering for someone else (James, 2026-12-21): who it is
          for, and where it goes when that is not the client's address. */}
      <div className="mt-3 grid gap-3">
        <Field label={tr('For')} hint={tr('Who it is for, when that is not the client.')}>
          <input className={inputCls} value={d.endUser ?? ''} onChange={(e) => edit('client', { endUser: e.target.value || undefined })} />
        </Field>
        <Field label={tr('Deliver to')} hint={tr('Only when it goes somewhere other than the address above.')}>
          <LinesInput rows={3} value={d.deliverTo ?? []} onChange={(deliverTo) => edit('client', { deliverTo: deliverTo.some((l) => l.trim()) ? deliverTo : undefined })} />
        </Field>
      </div>
    </>
  );
  // Payment details: none on a delivery note, which has no prices.
  const paymentBody = (
    <div className="grid gap-3 sm:grid-cols-2">
      {d.kind !== 'delivery-note' && (<Field label={tr('Payment terms')} className="sm:col-span-2">
          <input className={inputCls} value={d.paymentTerms} onChange={(e) => edit('payment', { paymentTerms: e.target.value })} />
        </Field>)}
      {/* Paid in full (James, 2026-12-21: "add a paid mark"): a PAID stamp on
          the PDF, and "Paid on" and "Balance due" under the total. */}
      {(d.kind === 'invoice' || d.kind === 'proforma') && (<div className="flex flex-wrap items-center gap-x-4 gap-y-2 sm:col-span-2">
          <label className="flex items-center gap-2 whitespace-nowrap text-sm text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              className={checkboxCls}
              checked={!!d.paid}
              onChange={(e) =>
                edit('payment', e.target.checked ? { paid: { date: todayIso() }, status: 'paid' } : { paid: undefined, status: d.status === 'paid' ? 'sent' : d.status })
              }
            />{tr('Paid in full')}</label>
          {d.paid && (<label className="flex items-center gap-2 whitespace-nowrap text-sm text-slate-700 dark:text-slate-300">{tr('Paid on')}<input type="date" className={`${inputCls} w-auto`} value={d.paid.date ?? ''} onChange={(e) => edit('payment', { paid: { date: e.target.value || undefined } })} />
            </label>)}
        </div>)}
      {(d.kind === 'invoice' || d.kind === 'proforma') && (!d.paid || !!d.payments?.length) && (<PaymentsField doc={d} onChange={(patch) => edit('payment', patch)} />)}
      <LateWording doc={d} onTerms={(paymentTerms) => edit('payment', { paymentTerms })} />
      {d.kind === 'invoice' && <RepeatField doc={d} onChange={(patch) => edit('payment', patch)} />}
      {/* The bank this document is paid into (James, 2026-11-03: "select
          between multiple banks / make edits directly"): one of the
          company's accounts, or edited here for this document alone.
          Under the payment terms, as on the PDF — not up in From. */}
      {d.kind !== 'delivery-note' && (<div className="space-y-2 sm:col-span-2">
          {company && (company.moreBanks?.length ?? 0) > 0 && (<Field label={tr('Bank account')}>
              <select
                className={selectCls}
                value={bankChoice}
                onChange={(e) => {
                  const lines = e.target.value === 'main' ? company.bank : company.moreBanks!.find((b) => b.id === e.target.value)?.lines;
                  if (lines) edit('payment', { issuer: { ...d.issuer, bank: [...lines] } });
                }}
              >
                <option value="main">{company.bank[0] ? tr('Main account: {account}', { account: company.bank[0] }) : tr('Main account')}</option>
                {company.moreBanks!.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.label || b.lines[0] || tr('Unnamed account')}
                  </option>
                ))}
                {bankChoice === 'edited' && <option value="edited">{tr('Edited for this document')}</option>}
              </select>
            </Field>)}
          <Field label={tr('Bank details on this document')} hint={tr('Changes here are for this document only: the company keeps its own.')}>
            <LinesInput rows={3} value={d.issuer.bank} onChange={(bank) => edit('payment', { issuer: { ...d.issuer, bank } })} />
          </Field>
        </div>)}
    </div>
  );

  // Notes and more, in the order the PDF prints it: the tax and the totals
  // (James, 2026-11-30: "Include totals with notes and more as that is where
  // VAT etc is defined"), the signature, the notes, then how it reads. The
  // totals alone open from the preview's totals.
  const totalsBody = d.kind !== 'delivery-note' && (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={tr('Tax')}>
          <select className={selectCls} value={d.taxMode} onChange={(e) => setTaxMode(e.target.value as InvoiceDoc['taxMode'])}>
            <option value="export-exempt">{tr('No {tax}: export', { tax: tr(taxNameOf(d)) })}</option>
            <option value="reverse-charge">{tr('No {tax}: reverse charge', { tax: tr(taxNameOf(d)) })}</option>
            <option value="standard">{tr('{tax} on each line', { tax: tr(taxNameOf(d)) })}</option>
          </select>
        </Field>
        <Field label={tr('Currency')} hint={tr('Changes the symbol only, but switching to yen also rounds the amounts to whole yen. To change the amounts too, convert the prices in Advanced options.')}>
          <select className={selectCls} value={d.currency} onChange={(e) => setCurrency(e.target.value as InvoiceDoc['currency'])}>
            {CURRENCY_CHOICES.map((c) => (
              <option key={c.code} value={c.code}>{tr(c.name)}</option>
            ))}
          </select>
        </Field>
        {d.taxMode === 'standard' && (<Field label={tr('Tax name')} hint={tr('Printed on the totals: GST 18%. Empty is VAT.')}>
            <input className={inputCls} list="invoices-tax-names" value={d.taxName ?? ''} placeholder={tr('VAT')} onChange={(e) => edit('terms', { taxName: e.target.value || undefined })} />
            <datalist id="invoices-tax-names">
              <option value="VAT" />
              <option value="GST" />
              <option value="Sales tax" />
            </datalist>
          </Field>)}
        {d.taxMode === 'standard' && d.lines.length > 0 && (<Field label={tr('{tax} rate for every line', { tax: tr(taxNameOf(d)) })} hint={tr('Sets each line’s rate. Lines can still differ.')}>
            <DecimalInput
              value={d.lines.every((l) => l.taxRate === d.lines[0].taxRate) ? d.lines[0].taxRate : undefined}
              placeholder={tr('Mixed')}
              ariaLabel={tr('{tax} rate for every line', { tax: tr(taxNameOf(d)) })}
              onChange={(taxRate) => { if (taxRate !== undefined) edit('lines', { lines: d.lines.map((l) => ({ ...l, taxRate })) }); }}
            />
          </Field>)}
        {d.kind !== 'credit-note' && <Field label={tr('Deposit due now (%)')} hint={tr('Prints the deposit and the balance under the total.')}>
          <DecimalInput
            value={d.deposit?.percent}
            placeholder={tr('None')}
            ariaLabel={tr('Deposit due now, percent')}
            onChange={(percent) => edit('terms', { deposit: percent && percent > 0 && percent < 100 ? { percent } : undefined })}
          />
        </Field>}
        {d.taxMode !== 'standard' && (<Field label={tr('Exemption wording')} className="sm:col-span-2" hint={tr('Printed under the totals.')}>
            <input className={inputCls} value={d.taxNote} onChange={(e) => edit('terms', { taxNote: e.target.value })} />
          </Field>)}
      </div>
      <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
        <TotalsFields doc={d} onDiscount={(discount) => edit('terms', { discount })} />
      </div>
    </div>
  );
  const termsBody = (
    <div className="space-y-4">
      {totalsBody}
      <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
        <input
          type="checkbox"
          className="h-4 w-4 accent-orange-600"
          checked={d.signature ?? (d.kind === 'quote' || d.kind === 'estimate' || d.kind === 'delivery-note')}
          onChange={(e) => edit('terms', { signature: e.target.checked })}
        />{tr('Leave space for a signature')}</label>
      <NotesEditor label={tr('Notes')} value={d.notes} markup={!!d.notesMarkup} onChange={(notes) => edit('terms', { notes, notesMarkup: true })} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={tr('Document language')}>
          <select className={selectCls} value={d.language} onChange={(e) => edit('terms', withLanguage(draft, e.target.value as InvoiceDoc['language'], company))}>
            {DOC_LANGUAGES.map((l) => (<option key={l.code} value={l.code}>{l.name}</option>))}
          </select>
        </Field>
        <Field label={tr('Numbers look like')}>
          <select className={selectCls} value={d.numberStyle} onChange={(e) => edit('terms', { numberStyle: e.target.value as InvoiceDoc['numberStyle'] })}>
            <option value="fr">163 000,00 €</option>
            <option value="en">€163,000.00</option>
          </select>
        </Field>
      </div>
    </div>
  );
  // France to an overseas department, or back: what is sold decides the VAT, so
  // ask (lib/overseas.ts). Not once it is answered, set by hand to an overseas
  // rate, signed or paid.
  const asked =
    company && d.kind !== 'delivery-note' && !d.creditOf && !d.taxSupply && !d.paid && !d.signed && !(d.taxMode === 'standard' && d.lines.length > 0 && d.lines.every((l) => l.taxRate === OVERSEAS_RATE || l.taxRate === 2.1))
      ? taxQuestion(company, placed(d))
      : undefined;
  const termsSummary = [
    d.kind === 'delivery-note' ? '' : formatMoney(computeTotals(d).gross, d.currency, d.numberStyle, true),
    notesPlainText(d.notes, !!d.notesMarkup).split('\n')[0],
  ]
    .filter(Boolean)
    .join(' · ');

  // The page, editable where it is clicked: Live edit, and beside the form in
  // the Classic editor on a wide screen.
  const editablePreview = (
    <PdfPreview
      doc={doc}
      highlight={pointed ? PDF_PARTS[pointed] : null}
      file={signedCurrent ? signedBlob : undefined}
      hovered={overSection ? PDF_PARTS[overSection] : null}
      onHover={setOverPart}
      // A part with no editor on the page (the table's heading) opens its
      // section in the form — beside the page, so not from Live edit.
      onPick={pane === 'classic' ? openFromPdf : undefined}
      parts={{
        editable: ON_PAGE_PARTS,
        open: partOpen,
        onOpen: openPart,
        onLeave: savePart,
        editor: partSection && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className={`${sectionTitle} mr-auto`}>{partOpen === 'totals' ? tr('Totals') : tr(SECTION_TITLES[partSection])}</h3>
              {partSection === 'from' ? fromActions : partSection === 'client' ? clientActions : null}
            </div>
            {partOpen === 'totals' && totalsBody ? totalsBody : partSection === 'from' ? fromBody : partSection === 'document' ? documentBody : partSection === 'client' ? clientBody : partSection === 'payment' ? paymentBody : termsBody}
            {partSection === 'from' && <p className="text-xs text-slate-500 dark:text-slate-400">{tr('The company’s own details are changed in Your companies.')}</p>}
            <div className="flex justify-end">
              <button type="button" className={btnPrimary} onClick={() => openPart(null)}>{tr('Done')}</button>
            </div>
          </div>
        ),
      }}
      lines={{
        open: lineOpen !== null && lineOpen < d.lines.length ? lineOpen : null,
        onOpen: openLine,
        onLeave: saveLines,
        onMoveTo: moveLine,
        editor: lineEditor(lineOpen, setLineOpen, () => openLine(null)),
        add: (
          <>
            <button type="button" className={`${btnGhost} bg-white/90 py-1 text-xs dark:bg-slate-900/90`} onClick={() => addLine(blankLine(newLineRate(d, company, undefined, placed(d))))}>{tr('+ Add line')}</button>
            {catalogue.length > 0 && (<button type="button" className={`${btnGhost} bg-white/90 py-1 text-xs dark:bg-slate-900/90`} onClick={() => setPicking(true)} aria-haspopup="dialog">{tr('+ From catalogue')}</button>)}
            {removedChip}
          </>
        ),
      }}
    />
  );

  return (
    <div className="space-y-4" onKeyDown={onKeyDown}>
      {/* The action bar. */}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={btnGhost} onClick={() => open(null)}>{tr('← All documents')}</button>
        <div className="mr-auto min-w-0 px-1">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-orange-700 dark:text-orange-400">
            {kindName(doc.kind)}
            {doc.example && <ExampleChip />}
          </div>
          <div className="truncate font-semibold text-slate-900 dark:text-slate-100">
            {doc.number}
            {doc.client.name && <span className="font-normal text-slate-600 dark:text-slate-400"> · {doc.client.name}</span>}
          </div>
        </div>
        {/* Export (James, 2026-11-30: "Have an Export button with - Download
            PDF, Share document, Sign document"). The link's panel opens under it. */}
        <div className="relative">
          <MoreMenu
            label={tr('Export')}
            trigger={
              <>{tr('Export')}<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden>
                  <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </>
            }
            triggerClass={btnPrimary}
          >
            {(close) => (
              <>
                <button type="button" role="menuitem" className={menuItem} onClick={() => { close(); void download(); }}>{tr('Download PDF')}</button>
                {facturXOffered(doc) && (<>
                    {FACTURX_PDF_READY && (<button type="button" role="menuitem" className={menuItem} onClick={() => { close(); void downloadFacturX('pdf'); }}>{tr('Download Factur-X')}</button>)}
                    <button type="button" role="menuitem" className={menuItem} onClick={() => { close(); void downloadFacturX('xml'); }}>{tr('Download the XML')}</button>
                  </>)}
                <button type="button" role="menuitem" className={menuItem} onClick={() => { close(); void sendOut(false); }}>{tr('Send by email')}</button>
                {owing && (<button type="button" role="menuitem" className={menuItem} onClick={() => { close(); void sendOut(true); }}>{tr('Send a reminder')}</button>)}
                <button type="button" role="menuitem" className={menuItem} onClick={() => { close(); share(); }}>{tr('Share document')}</button>
                <button type="button" role="menuitem" className={menuItem} onClick={() => { close(); sign(); }}>{tr('Sign document')}</button>
                {canSendToExports(doc, location.hostname) && (<button type="button" role="menuitem" className={menuItem} onClick={() => { close(); void sendToExports(); }}>{tr('Send to Universal Exports')}</button>)}
              </>
            )}
          </MoreMenu>
          <ShareLink bare doc={doc} openSignal={shareSignal} askSignal={askSignal} pdf={signedCurrent ? signedBlob : undefined} />
        </div>
        <MoreMenu label={tr('More for this document')}>
          {(close) => (
            <>
              <button
                type="button"
                role="menuitem"
                className={menuItem}
                onClick={() => {
                  close();
                  void duplicate(doc.id);
                }}
              >{tr('Duplicate')}</button>
              {doc.kind === 'invoice' && (<button
                  type="button"
                  role="menuitem"
                  className={menuItem}
                  onClick={() => {
                    close();
                    if (!confirmMakeFrom(doc)) return;
                    // As the form reads now; the credit note starts as the whole invoice.
                    save(dirty);
                    void convert(doc.id, 'credit-note');
                  }}
                >{tr('Make a credit note')}</button>)}
              <button
                type="button"
                role="menuitem"
                className={`${menuItem} text-red-700 dark:text-red-400`}
                onClick={() => {
                  close();
                  const warn = doc.kind === 'invoice'
                    ? tr('Delete {number}? This cannot be undone. If it was sent, make a credit note instead: invoice numbers are expected to run without gaps.', { number: doc.number })
                    : tr('Delete {number}? This cannot be undone.', { number: doc.number });
                  if (confirmAction(warn)) void deleteMany('documents', [doc.id]);
                }}
              >{tr('Delete')}</button>
            </>
          )}
        </MoreMenu>
      </div>

      {signing && <SignDialog doc={doc} pdf={signing} onSigned={(x) => void onSigned(x)} onClose={() => setSigning(null)} />}

      {doc.signed && (<div
          className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border px-4 py-3 text-sm ${
            signedCurrent
              ? 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200'
              : 'border-amber-300 bg-amber-50 text-slate-800 dark:border-amber-800/70 dark:bg-amber-950/30 dark:text-slate-200'
          }`}
        >
          <span className="min-w-0 flex-1">
            {signedCurrent ? tr('Signed {when}. The preview, Download and Share use the signed copy.', { when: new Date(doc.signed.at).toLocaleString(locale()) }) : tr('Signed {when}, but the document has changed since: the signature is on the earlier version. Download and Share use the new, unsigned one.', { when: new Date(doc.signed.at).toLocaleString(locale()) })}
          </span>
          <button type="button" className="font-medium underline" onClick={() => openAttachment(doc.signed!.file)}>{tr('Open the signed copy ({size})', { size: fileSize(doc.signed.file.size) })}</button>
          {doc.signed.verifyUrl && (<a className="font-medium underline" href={doc.signed.verifyUrl} target="_blank" rel="noreferrer">{tr('Certificate')}</a>)}
          {!signedCurrent && (<button type="button" className="font-medium underline" onClick={() => setSigning(renderPdf(save(dirty)).blob)}>{tr('Sign again')}</button>)}
          <button
            type="button"
            className="font-medium underline"
            onClick={() => {
              if (!confirmAction(tr('Remove the signed copy? The document stays as it is.'))) return;
              const next = { ...doc };
              delete next.signed;
              updateDocument(next);
            }}
          >{tr('Remove')}</button>
        </div>)}

      {facturX && <FacturXDialog outcome={facturX} onDownload={(want) => void downloadFacturX(want)} onClose={() => setFacturX(null)} />}
      {doc.imported && <ImportedCheck doc={doc} onChecked={() => updateDocument({ ...doc, imported: { ...doc.imported!, checked: true } })} />}
      {asked && company && (<TaxQuestion
          question={asked}
          company={company}
          onAnswer={(answer) => setTax(withOverseasAnswer(d, answer, company))}
          onChecked={() => edit('terms', { taxSupply: 'checked' })}
        />)}
      {frenchEInvoicing(d) && !frenchNoteSeen && (<div role="note" className="flex flex-wrap items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100">
          <p className="min-w-64 flex-1">
            {rich('{strong} Under the French e-invoicing rules, this PDF on its own is not a valid invoice between two French businesses: from 1 September 2027 for small businesses and sole traders, and already for larger ones. Send the invoice through your approved e-invoicing platform (plateforme agréée). If you invoice there, you can hide invoices here in Tune this app.', { strong: <strong>{tr('Invoicing a business in France from France?')}</strong> })}</p>
          <button type="button" className={btnGhost} onClick={() => setPref(FRENCH_NOTE_SEEN, true)}>{tr('Got it')}</button>
        </div>)}

      <DocumentJourney
        doc={doc}
        versions={
          <DocumentVersions
            doc={doc}
            onSave={(name) => snapshot('manual', name)}
            onRestore={(id) => {
              save(dirty);
              updateDocument(restoreVersion(savedNow(), id));
              useAppStore.setState({ notice: tr('Restored. How it read before is the newest version, if you want it back.') });
            }}
            onRemove={(id) => updateDocument(removeVersion(savedNow(), id))}
          />
        }
      />

      {/* Live edit, Classic editor, PDF preview (lib/panes.ts): tabs on every screen. */}
      <div className="u-tabs w-full lg:mx-auto lg:max-w-xl" role="tablist" aria-label={tr('View')}>
        {PANES.map((p) => (
          <button
            key={p.value}
            type="button"
            role="tab"
            aria-selected={pane === p.value}
            {...paneView.buttonProps(p.value, tr(p.label))}
            onClick={() => {
              paneView.tap(p.value);
              setPane(p.value);
            }}
            className="u-tab flex-1 justify-center whitespace-nowrap"
          >
            {tr(p.label)}
          </button>
        ))}
      </div>

      {pane === 'live' && <div className="mx-auto w-full max-w-4xl">{editablePreview}</div>}

      {pane === 'preview' && (<div className="mx-auto w-full max-w-4xl space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <p className="w-full min-w-0 text-sm text-slate-600 sm:mr-auto sm:w-auto dark:text-slate-400">
              {signedCurrent ? tr('The signed copy, ready to download, print or share.') : tr('Ready to download, print or share.')}
            </p>
            <button type="button" className={btnGhost} onClick={print}>{tr('Print')}</button>
            <button type="button" className={btnGhost} onClick={share}>{tr('Share')}</button>
            <button type="button" className={btnPrimary} onClick={() => void download()}>{tr('Download PDF')}</button>
          </div>
          <PdfPreview doc={doc} highlight={null} file={signedCurrent ? signedBlob : undefined} />
        </div>)}

      {pane === 'classic' && (<div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="space-y-4">
            {/* From, first (James, 2026-10-30): who the document is from decides
                everything under it. Not a choice here (2026-10-31): a document
                comes from the active company, picked in Your companies. */}
            <Section
              {...section('from')}
              title={tr('From')}
              summary={d.issuer.name || tr('No company')}
              actions={fromActions}
            >
              {fromBody}
            </Section>

            <Section {...section('document')} title={tr('Document')} summary={[d.number, d.subject].filter(Boolean).join(' · ')}>
              {documentBody}
            </Section>

            <Section
              {...section('client')}
              title={tr('Client')}
              summary={d.client.name || tr('No client yet')}
              actions={clientActions}
            >
              {clientBody}
            </Section>

            <Section
              {...section('lines')}
              title={tr('Lines')}
              summary={`${trn(d.lines.length, '{n} line', '{n} lines')}${d.kind === 'delivery-note' ? '' : ` · ${formatMoney(computeTotals(d).gross, d.currency, d.numberStyle, true)}`}`}
            >
              <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">
                {onPage ? tr('Click a line to edit it on the preview, or drag it there to move it.') : tr('Tap a line to edit it. Under Live edit, tap one on the page, or hold it and drag to move it.')}
              </p>
              <LinesSummary
                doc={d}
                open={onPage ? lineOpen : formLine}
                editor={onPage ? null : lineEditor(formLine, setFormLine, () => {
                  saveLines();
                  setFormLine(null);
                })}
                onOpen={openFromList}
                actions={
                  <>
                    <button type="button" className={btnGhost} onClick={addBlank}>{tr('+ Add line')}</button>
                    {catalogue.length > 0 && (<button type="button" className={btnGhost} onClick={() => setPicking(true)} aria-haspopup="dialog">{tr('+ From catalogue')}</button>)}
                    {!onPage && removedChip}
                  </>
                }
              />
              {/* What each line prints besides its description (James, 2026-11-11):
                  units are off unless asked for; the origin comes from the catalogue. */}
              <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm text-slate-700 dark:text-slate-300">
                <label className="flex items-center gap-2">
                  <input type="checkbox" className={checkboxCls} checked={!!d.showUnits} onChange={(e) => edit('lines', { showUnits: e.target.checked || undefined })} />{tr('Show units e.g. day(s), hour(s)')}</label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" className={checkboxCls} checked={!!d.showOrigin} onChange={(e) => edit('lines', { showOrigin: e.target.checked || undefined })} />{tr('Show the country of origin')}</label>
              </div>
            </Section>

            <Section {...section('terms')} title={tr('Notes and more')} summary={termsSummary}>
              {termsBody}
            </Section>

            {/* Under Notes and more, as the PDF prints the payment details under the notes. */}
            {d.kind !== 'delivery-note' && d.kind !== 'credit-note' && (<Section {...section('payment')} title={tr('Payment details')} summary={[d.paid && tr('Paid in full'), d.paymentTerms || d.issuer.bank[0]].filter(Boolean).join(" · ")}>
                {paymentBody}
              </Section>)}

            {/* Advanced options (James, 2026-11-16: "have an advanced options
                beneath notes and more and move the currency converter, the
                upload document and simplified for customs copy options there"). */}
            <section className={card}>
              <button
                type="button"
                aria-expanded={advanced}
                aria-controls={advancedId}
                onClick={() => setAdvanced((a) => !a)}
                className="-ml-1 flex min-w-0 items-center gap-2 rounded-md px-1 py-0.5 text-left hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden className={`shrink-0 text-slate-400 transition-transform ${advanced ? '' : '-rotate-90'}`}>
                  <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <h2 className={sectionTitle}>{tr('Advanced options')}</h2>
              </button>
              <div id={advancedId} hidden={!advanced} className="mt-3 space-y-5">
                {d.kind !== 'delivery-note' && (<CurrencyConvert
                    doc={d}
                    banks={banks}
                    onConvert={(r, where, bank) => {
                      if (where === 'copy') {
                        // What is being edited here is saved first, so the copy is of this document as it reads now.
                        save(dirty);
                        // In the same project as this one (James, 2026-11-11), so it groups with it.
                        void duplicate(doc.id, { currency: r.currency, lines: r.lines, discount: r.discount, ...(bank ? { issuer: { ...d.issuer, bank: [...bank] } } : {}) }, true);
                        return;
                      }
                      if (minorPerUnit(r.currency) !== minorPerUnit(d.currency)) setCurrency(r.currency, { lines: r.lines, discount: r.discount });
                      else {
                        snapshot('convert');
                        edit('terms', { currency: r.currency, discount: r.discount });
                        edit('lines', { lines: r.lines });
                      }
                      if (bank) edit('payment', { issuer: { ...d.issuer, bank: [...bank] } });
                    }}
                  />)}
                {d.kind !== 'delivery-note' && d.lines.length > 0 && (<div className="space-y-2">
                    <button type="button" className={`${btnGhost} text-sm`} aria-expanded={customs} onClick={() => setCustoms((c) => !c)}>{tr('Simplified copy for customs…')}</button>
                    {customs && (<CustomsCopy
                        doc={d}
                        onClose={() => setCustoms(false)}
                        onMake={(r) => {
                          // What is being edited is saved first, so the copy is of this document as it reads now.
                          save(dirty);
                          setCustoms(false);
                          void duplicate(doc.id, { lines: r.lines, discount: r.discount }, true);
                        }}
                      />)}
                  </div>)}
                <UploadStep doc={doc} />
              </div>
            </section>
          </div>
          {wide && (<div>
              <div className="lg:sticky lg:top-4">{editablePreview}</div>
            </div>)}
        </div>)}

      {picking && (<CataloguePicker
          catalogue={catalogue}
          folders={folders}
          doc={d}
          onAdd={(p) => {
            const line = lineFromProduct(p, d.currency);
            // An item with no rate of its own takes the company's on a document that charges VAT, not a silent 0%.
            const taxRate = newLineRate(d, company, p.taxRate, placed(d));
            if (taxRate !== undefined) line.taxRate = taxRate;
            edit('lines', { lines: [...draft.lines, line] });
          }}
          onClose={() => {
            setPicking(false);
            if (dirty.has('lines')) save(['lines']);
          }}
        />)}

      {/* Unsaved edits, wherever you are on the page: what, and Save all. */}
      {dirty.size > 0 && (<div className="pointer-events-none fixed inset-x-0 bottom-4 z-30 flex justify-center px-4 pb-[env(safe-area-inset-bottom)]">
          <div className="pointer-events-auto flex max-w-full items-center gap-3 whitespace-nowrap rounded-xl bg-amber-50 px-4 py-2 text-sm text-amber-900 shadow-lg ring-1 ring-amber-300 dark:bg-amber-950 dark:text-amber-100 dark:ring-amber-800">
            <span className="min-w-0 truncate">{rich('Unsaved: {parts}{span}', { parts: SECTIONS.filter((x) => dirty.has(x)).map((x) => tr(SECTION_TITLES[x])).join(', '), span: <span className="hidden sm:inline">{' '}{tr('(not in the preview yet)')}</span> })}
            </span>
            <button type="button" className={`${btnPrimary} shrink-0 u-btn--sm`} onClick={() => save(dirty)}>{tr('Save all')}</button>
          </div>
        </div>)}
    </div>
  );
}

const TEXT_TYPES = new Set(['text', 'search', 'email', 'tel', 'url', 'number', 'password']);

// The notes' formatted box (NotesEditor) is one too: it keeps its edits while the cursor is in it.
const isTextBox = (el: Element | null): el is HTMLElement =>
  el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && TEXT_TYPES.has(el.type)) || (el instanceof HTMLElement && el.isContentEditable);

/** Whether a section is still being worked in: the cursor is in the box its edit was typed in, or on its Cancel (reached with Tab). */
function stillIn(section: SectionId, box: Element | null | undefined): boolean {
  const el = document.activeElement;
  if (box && el === box) return true;
  return el instanceof HTMLElement && el.hasAttribute('data-keep') && el.closest('[data-section]')?.getAttribute('data-section') === section;
}

/**
 * A form section: a header that folds it away (with a one-line summary while
 * folded), its own Save and Cancel once something in it has changed, and the
 * hover / focus that marks its part of the preview.
 */
function Section({
  id,
  title,
  summary,
  actions,
  children,
  dirty,
  collapsed,
  marked,
  onToggle,
  onSave,
  onCancel,
  onPoint,
  onFocusIn,
  onLeave,
  onHold,
}: {
  id: SectionId;
  title: string;
  summary: string;
  actions?: ReactNode;
  children: ReactNode;
  dirty: boolean;
  collapsed: boolean;
  /** Its part of the PDF is under the pointer on the preview. */
  marked: boolean;
  onToggle: () => void;
  onSave: () => void;
  onCancel: () => void;
  onPoint: (on: boolean) => void;
  onFocusIn: (on: boolean) => void;
  /** Focus moved within or out of the section: time to see whether it saves. */
  onLeave: () => void;
  /** A press on Cancel is starting: don't save under it. */
  onHold: () => void;
}) {
  const body = useId();
  return (
    <section
      className={`${card} scroll-mt-4 transition-shadow ${dirty ? 'ring-2 ring-amber-300 dark:ring-amber-800' : marked ? 'ring-2 ring-orange-300 dark:ring-orange-800' : ''}`}
      onMouseEnter={() => onPoint(true)}
      onMouseLeave={() => onPoint(false)}
      onFocus={() => onFocusIn(true)}
      data-section={id}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onFocusIn(false);
        onLeave();
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" aria-expanded={!collapsed} aria-controls={body} onClick={onToggle} className="-ml-1 mr-auto flex min-w-0 items-center gap-2 rounded-md px-1 py-0.5 text-left hover:bg-slate-100 dark:hover:bg-slate-800">
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden className={`shrink-0 text-slate-400 transition-transform ${collapsed ? '-rotate-90' : ''}`}>
            <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <h2 className={sectionTitle}>{title}</h2>
          {collapsed && summary && <span className="truncate text-sm text-slate-500 dark:text-slate-400">{summary}</span>}
        </button>
        {!collapsed && actions}
        {dirty && (<>
            <button type="button" className={`${btnGhost} u-btn--sm`} data-keep onPointerDown={onHold} onClick={onCancel}>{tr('Cancel')}</button>
            <button type="button" className={`${btnPrimary} u-btn--sm`} onClick={onSave}>{tr('Save')}</button>
          </>)}
      </div>
      <div id={body} hidden={collapsed} className="mt-3">
        {children}
      </div>
    </section>
  );
}

/**
 * An imported document, until you say its amounts match the PDF (James,
 * 2026-11-03: "need to be able to generate another document from it, so
 * user will need to verify amount etc"): the PDF's own total beside what
 * the lines read add up to, and the PDF itself one tap away.
 */
function ImportedCheck({ doc, onChecked }: { doc: InvoiceDoc; onChecked: () => void }) {
  const { file, statedTotal, checked } = doc.imported!;
  const bare = doc.lines.filter((l) => !l.image).length;
  const priced = doc.kind !== 'delivery-note';
  const gross = priced ? computeTotals(doc).gross : undefined;
  const money = (minor: number) => formatMoney(minor, doc.currency, doc.numberStyle, true);
  // A cent either way is rounding in the PDF's own sums.
  const matches = statedTotal === undefined || gross === undefined ? undefined : Math.abs(statedTotal - gross) <= 1;
  const original = (
    <button type="button" className="font-medium text-orange-700 underline dark:text-orange-400" onClick={() => openAttachment(file)}>
      {file.name}
    </button>
  );
  if (checked) {
    return <p className="text-sm text-slate-600 dark:text-slate-400">{rich('Imported from {original}.', { original })}</p>;
  }
  return (
    <div className="flex flex-col items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 sm:flex-row sm:items-center text-sm text-slate-800 dark:border-amber-800/70 dark:bg-amber-950/30 dark:text-slate-200">
      <div className="min-w-0 flex-1 space-y-1">
        <p>{rich('Read from {original}. Check the lines, prices and dates against it before making anything from this document.', { original })}</p>
        {bare > 0 && (<p className="text-slate-600 dark:text-slate-400">
            {bare === doc.lines.length ? tr('The lines have no picture: a PDF’s pictures are not read.') : trn(bare, '{n} line has no picture: a PDF’s pictures are not read.', '{n} lines have no picture: a PDF’s pictures are not read.')} {tr('Tap the box beside a line to pick one from your catalogue or upload one.')}</p>)}
        {gross !== undefined && (<p className={matches === false ? 'font-semibold text-red-700 dark:text-red-400' : 'text-slate-600 dark:text-slate-400'}>
            {statedTotal === undefined ? tr('No total found in the PDF. These lines come to {money}.', { money: money(gross) }) : matches ? tr('The PDF’s total is {stated} and these lines come to {money}: they match.', { stated: money(statedTotal), money: money(gross) }) : tr('The PDF’s total is {stated} and these lines come to {money}: they do not match.', { stated: money(statedTotal), money: money(gross) })}</p>)}
      </div>
      <button type="button" className={btnPrimary} onClick={onChecked}>{tr('Checked, it matches')}</button>
    </div>
  );
}

/**
 * Print the PDF: from a hidden frame where the browser's own PDF viewer can
 * print it (Chrome, Edge, Firefox on a computer); elsewhere — Safari, a phone
 * or tablet — it opens in a new tab, where the viewer's own Print or Share is.
 */
function printPdf(blob: Blob) {
  const url = URL.createObjectURL(blob);
  const ua = navigator.userAgent;
  const touch = navigator.maxTouchPoints > 1 || /Android|iPhone|iPad|iPod/.test(ua);
  const safari = /Safari/.test(ua) && !/Chrome|Chromium|Edg|Firefox/.test(ua);
  if (touch || safari) {
    window.open(url, '_blank', 'noopener');
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return;
  }
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  frame.src = url;
  frame.onload = () => {
    try {
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
    } catch {
      window.open(url, '_blank', 'noopener');
    }
  };
  document.body.appendChild(frame);
  setTimeout(() => {
    frame.remove();
    URL.revokeObjectURL(url);
  }, 120_000);
}
