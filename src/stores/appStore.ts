import { create } from 'zustand';
import { move, type Target } from '../lib/arrange';
import { makeBackup, mergeDataset, parseBackup } from '../lib/backup';
import { companyForImport, companyFromRead, convertDocument, documentFromPurchaseOrder, copyDetails, duplicateDocument, duplicateJourney, freshDocument, importedDocument, newDocument, uid, withCataloguePictures } from '../lib/convert';
import { journeyOf, relinkAfterDelete } from '../lib/journey';
import { changedBy, upgrade } from '../lib/legacy';
import { shareHooks } from '../lib/shareHooks';
import type { ReadDocument, ReadPurchaseOrder } from '../lib/readPdf';
import { exampleData } from '../lib/example';
import { applyHub } from '../lib/fromOrg';
import { exportXlsx, planImport, selectionFor } from '../lib/spreadsheet';
import type { CloudMerge } from '../lib/cloud';
import { recordDeleted } from '../lib/deletions';
import { documentFromDraft, type Draft } from '../lib/draft';
import { catchUpCounters, maxCounters, todayIso } from '../lib/numbering';
import { dueRepeats, makeRepeats } from '../lib/recurring';
import { getOne, getScope, loadAll, put, putMany, remove, removeMany, setScope, type Rows, type Table } from '../lib/store';
import type { Attachment, BusinessDocKind, Client, Company, Folder, InvoiceDoc, JourneyMark, Product } from '../lib/types';
import { tr, trn } from '../i18n/tr';

export type Tab = 'documents' | 'clients' | 'catalogue' | 'companies' | 'reports';

interface AppState {
  loaded: boolean;
  /**
   * The Universal ID the loaded rows belong to; null = signed out. The
   * online backup and the live company act only when it is the signed-in one.
   */
  scope: string | null;
  companies: Company[];
  clients: Client[];
  products: Product[];
  /** The catalogue's folders (lib/arrange.ts). */
  folders: Folder[];
  documents: InvoiceDoc[];
  tab: Tab;
  /** The document open in the editor, if any. */
  openId: string | null;
  notice: string | null;
  /**
   * Set when "New …" was pressed with no company of your own: the Companies
   * tab opens its form straight away, and the document is made once it is
   * saved.
   */
  companyPrompt: BusinessDocKind | null;

  /** Load an account's rows (null = signed out), first writing any edit still pending for the last one. */
  init: (account?: string | null) => Promise<void>;
  /**
   * A new account's first time here with nothing online: what was made in
   * this browser while signed out comes in with it (copied, never moved).
   * Returns how many rows came.
   */
  adoptSignedOut: () => Promise<number>;
  /**
   * From this browser's signed-out rows — everything from before accounts
   * were kept apart — the chosen companies with their documents, the clients
   * those name and the catalogue items their lines came from; with
   * `catalogue`, every catalogue item and folder there too. Merges; never
   * deletes.
   */
  bringIn: (companyIds: string[], catalogue: boolean) => Promise<void>;
  setTab: (tab: Tab) => void;
  open: (id: string | null) => void;
  dismissNotice: () => void;
  clearCompanyPrompt: () => void;

  saveCompany: (c: Company) => Promise<void>;
  saveClient: (c: Client) => Promise<void>;
  saveProduct: (p: Product) => Promise<void>;
  /** Several new catalogue items at once (the add-many rows, a drop of pictures). */
  addProducts: (rows: Product[]) => Promise<void>;
  /**
   * The live Universal ID company (OrgSync.tsx): saved quietly — no notice,
   * and never the "register your company first" document that saveCompany
   * makes.
   */
  syncCompany: (c: Company) => Promise<void>;
  /**
   * A company from someone's link (lib/companyShare.ts), with the catalogue
   * and clients that came with it: added the first time, brought up to date
   * after. Merges; never deletes.
   */
  takeShared: (company: Company, rows: { products: Product[]; folders: Folder[]; clients: Client[] }) => Promise<void>;
  /**
   * Two copies of the same live company (two devices each made one before
   * the online copy met): keeps the one most documents come from, moves the
   * rest of the documents onto it and deletes the others everywhere —
   * without forgetting the hub company the way a Delete does.
   */
  mergeLiveCopies: (orgId: string) => Promise<void>;
  /** One company into another: its documents move across and it is removed (the phone's typed twin of the account's company). */
  foldCompany: (fromId: string, intoId: string) => Promise<void>;
  /** "Duplicate" on a company, client or catalogue item: a copy you own — never live, never an example. Returns it. */
  duplicateRow: <K extends 'companies' | 'clients' | 'products'>(table: K, id: string) => Promise<Rows[K] | undefined>;
  /** A new folder (at the top of the catalogue) or a renamed one. */
  saveFolder: (f: Folder) => Promise<void>;
  /** Deletes the folder only: its products move out to where it was. */
  deleteFolder: (id: string) => Promise<void>;
  /** Drag and drop in the catalogue: a product or folder — or the ticked products — to a new place. */
  moveInCatalogue: (ids: string | string[], target: Target) => Promise<void>;
  /** "Delete" and "Delete selected", for every list. */
  deleteMany: (table: Table, ids: string[]) => Promise<void>;

  createDocument: (kind: BusinessDocKind, companyId?: string) => Promise<void>;
  /** Immediate in memory; written to IndexedDB a moment later (typing). */
  updateDocument: (doc: InvoiceDoc) => void;
  /** The next step of a journey: based on `id` (its lines, terms, client), or — `fresh` — only its client. */
  convert: (id: string, kind: BusinessDocKind, fresh?: boolean) => Promise<void>;
  /** `sourceId`'s details copied into document `id`, keeping its number and dates. */
  copyDetailsFrom: (id: string, sourceId: string) => void;
  /**
   * "Import PDF": what readPdf found, as a new document from the company it
   * names (or the active one; or, with none yet, a company made from it).
   */
  importRead: (read: ReadDocument, file: Attachment | undefined, fallbackKind: BusinessDocKind, activeId?: string) => Promise<void>;
  /** A client's purchase order, made into a document of ours (a proforma unless the list says otherwise). */
  importPurchaseOrder: (po: ReadPurchaseOrder, file: Attachment | undefined, kind: BusinessDocKind, activeId?: string) => Promise<void>;
  /** A journey step done outside the app — or, with null, back to "to do". Kept on the journey's first document. */
  markStep: (rootId: string, kind: BusinessDocKind, mark: JourneyMark | null) => void;
  /** A copy with a fresh number, opened. `patch` is applied to the copy (a currency conversion's prices). */
  /**
   * A copy with its own number, opened. `sameProject` keeps it in the
   * source's project (the copy in another currency, the customs copy).
   */
  /** Writes a document's last edit at once, before leaving the page. */
  storeNow: (id: string) => Promise<void>;
  /** The document a draft link describes (lib/draft.ts), numbered and filled like any new one, and its client if new. */
  addDraft: (draft: Draft, companyId: string, client: Client | undefined, items: (Product | undefined)[]) => Promise<void>;
  /** A few seconds' message at the foot of the screen. */
  notify: (message: string) => void;
  duplicate: (id: string, patch?: Partial<Pick<InvoiceDoc, 'currency' | 'lines' | 'discount' | 'subject'>>, sameProject?: boolean) => Promise<void>;
  /**
   * Duplicate a selection. Documents ticked from the same project are copied
   * as one new project (`duplicateJourney`); the rest one by one.
   */
  duplicateMany: (ids: string[]) => Promise<void>;
  /** The copies due for these invoices set to be made again (lib/recurring.ts): made, numbered, and each invoice's next date moved on. */
  makeDueRepeats: (ids: string[]) => Promise<void>;

  /**
   * "See an example" — that list's ONE example. `documents` brings its company,
   * client and catalogue item too (a quote needs them), unless real ones exist.
   */
  loadExample: (table?: Table) => Promise<void>;
  backupJson: () => string;
  restore: (text: string) => Promise<void>;
  /**
   * Everything — or, with a table and ids, that selection and what goes with
   * it (a company's documents; a document's company, client and catalogue
   * items) — as .xlsx bytes and a file name.
   */
  spreadsheet: (table?: Table, ids?: string[]) => { bytes: Uint8Array; name: string };
  /**
   * A spreadsheet from `spreadsheet()` (or one edited by hand): says what it
   * would add and update, asks, then writes. Never deletes.
   */
  importSpreadsheet: (bytes: Uint8Array, confirm: (message: string) => boolean) => Promise<void>;
  /** The online backup's state, for the menu and the footer (CloudBackup.tsx). */
  cloud: CloudState;
  setCloud: (patch: Partial<CloudState>) => void;
  /** Bring another device's changes in from the online copy. Quiet: no notice. */
  applyCloud: (merge: CloudMerge) => Promise<void>;
}

export interface CloudState {
  status: 'off' | 'signed-out' | 'waiting' | 'loading' | 'saving' | 'saved' | 'too-large' | 'error' | 'unavailable';
  /** Epoch ms of the last upload or download that matched. */
  at: number | null;
  /** Size of the stored copy, and the account's limit (app_backup_limit()). */
  bytes: number | null;
  limit: number | null;
  message: string | null;
}

const pending = new Map<string, ReturnType<typeof setTimeout>>();

const upsert = <T extends { id: string }>(rows: T[], row: T): T[] =>
  rows.some((r) => r.id === row.id) ? rows.map((r) => (r.id === row.id ? row : r)) : [...rows, row];

/**
 * Your own companies — the example does not count as having registered one.
 * The live Universal ID company comes first: it is the default "From"
 * (James, 2026-10-30: "silently create it in companies as the default").
 */
export const ownCompanies = (companies: Company[]) =>
  companies.filter((c) => !c.example).sort((a, b) => Number(!!b.orgId) - Number(!!a.orgId));

// Deleting the live company is remembered per hub company, or OrgSync would
// put it straight back. "Add it back" (OrgSync) forgets it.
const DISMISSED = 'universal-invoices:org-dismissed';
export function dismissedOrgs(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(DISMISSED) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
export function setOrgDismissed(orgId: string, dismissed: boolean) {
  const next = new Set(dismissedOrgs());
  if (dismissed) next.add(orgId);
  else next.delete(orgId);
  try {
    localStorage.setItem(DISMISSED, JSON.stringify([...next]));
  } catch {
    /* storage blocked — it comes back next visit, which is the safe way round */
  }
}

export const useAppStore = create<AppState>((set, get) => {
  /**
   * The example rule: the moment a REAL row of a kind exists, that kind's
   * example goes. Called after every create; a no-op once the example is gone.
   */
  async function dropExample<K extends Table>(table: K) {
    const rows = get()[table] as unknown as (Rows[K] & { example?: boolean })[];
    const examples = rows.filter((r) => r.example).map((r) => r.id);
    if (!examples.length) return;
    const openId = get().openId;
    set({
      [table]: rows.filter((r) => !r.example),
      openId: openId && examples.includes(openId) ? null : openId,
    } as Partial<AppState>);
    await removeMany(table, examples);
  }

  /** Save one row; if it is a new, real row, the example of its kind goes. */
  async function saveRow<K extends 'companies' | 'clients' | 'products'>(table: K, row: Rows[K]) {
    const rows = get()[table] as Rows[K][];
    const isNew = !rows.some((r) => r.id === row.id);
    const next = { ...row, updatedAt: Date.now() };
    set({ [table]: upsert(rows, next) } as Partial<AppState>);
    await put(table, next);
    if (isNew && !row.example) await dropExample(table);
  }

  /**
   * The company about to number a document, every counter moved past the
   * numbers already used: its documents' here, and the counter this browser
   * has stored (another tab may have moved it). A number is never handed out
   * twice (James, 2026-11-30).
   */
  async function counted(company: Company): Promise<Company> {
    let c = catchUpCounters(company, get().documents);
    try {
      const stored = await getOne('companies', company.id);
      const numbering = stored ? maxCounters(c.numbering, stored.numbering) : c.numbering;
      if (numbering !== c.numbering) c = { ...c, numbering };
    } catch {
      /* storage blocked: the documents here are enough */
    }
    return c;
  }

  /** A new document is in: store it with its company's advanced counter, open it, drop the example document. */
  async function added(doc: InvoiceDoc, company: Company) {
    set({ documents: [...get().documents, doc], companies: upsert(get().companies, company), openId: doc.id, tab: 'documents' });
    await putMany({ documents: [doc], companies: [company] });
    await dropExample('documents');
  }

  return {
    loaded: false,
    scope: null,
    companies: [],
    clients: [],
    products: [],
    folders: [],
    documents: [],
    tab: 'documents',
    openId: null,
    notice: null,
    companyPrompt: null,
    cloud: { status: 'signed-out', at: null, bytes: null, limit: null, message: null },

    init: async (account = null) => {
      // An edit typed a moment ago belongs to the account it was typed in.
      for (const [id, t] of pending) {
        clearTimeout(t);
        pending.delete(id);
        const doc = get().documents.find((d) => d.id === id);
        if (doc) await put('documents', doc);
      }
      setScope(account);
      set({ loaded: false, scope: account, openId: null, companyPrompt: null });
      const stored = await loadAll();
      if (getScope() !== account) return; // switched again meanwhile
      // Rows from an older version, brought up to date and written back.
      const all = upgrade(stored);
      await putMany({ products: changedBy(stored.products, all.products), documents: changedBy(stored.documents, all.documents) });
      set({ ...all, loaded: true });
    },
    adoptSignedOut: async () => {
      if (getScope() === null) return 0;
      const theirs = upgrade(await loadAll(null));
      const { companies, clients, products, folders, documents } = get();
      const { write, added: n } = mergeDataset({ companies, clients, products, folders, documents }, {
        companies: theirs.companies.filter((r) => !r.example),
        clients: theirs.clients.filter((r) => !r.example),
        products: theirs.products.filter((r) => !r.example),
        folders: theirs.folders,
        documents: theirs.documents.filter((r) => !r.example),
      });
      if (!n) return 0;
      await putMany(write);
      set({
        companies: write.companies.reduce(upsert, companies),
        clients: write.clients.reduce(upsert, clients),
        products: write.products.reduce(upsert, products),
        folders: write.folders.reduce(upsert, folders),
        documents: write.documents.reduce(upsert, documents),
        notice: trn(n, 'What you made in this browser while signed out ({n} item) is now kept on this account too.', 'What you made in this browser while signed out ({n} items) is now kept on this account too.'),
      });
      return n;
    },
    // Leaving for another tab drops a pending "register your company first".
    setTab: (tab) => set({ tab, openId: null, companyPrompt: null }),
    open: (openId) => set({ openId, tab: 'documents' }),
    dismissNotice: () => set({ notice: null }),
    clearCompanyPrompt: () => set({ companyPrompt: null }),

    saveCompany: async (c) => {
      await saveRow('companies', c);
      // "New …" was waiting for a company: make that document now.
      const kind = get().companyPrompt;
      if (kind && !c.example) {
        set({ companyPrompt: null, notice: null });
        await get().createDocument(kind, c.id);
      }
    },
    saveClient: (c) => saveRow('clients', c),
    saveProduct: (p) => saveRow('products', p),
    addProducts: async (rows) => {
      if (!rows.length) return;
      const now = Date.now();
      const fresh = rows.map((r) => ({ ...r, updatedAt: now }));
      set({ products: [...get().products, ...fresh] });
      await putMany({ companies: [], clients: [], products: fresh, documents: [] });
      await dropExample('products');
    },
    saveFolder: async (f) => {
      const next = { ...f, updatedAt: Date.now() };
      set({ folders: upsert(get().folders, next) });
      await put('folders', next);
    },
    deleteFolder: async (id) => {
      const { folders, products } = get();
      const folder = folders.find((f) => f.id === id);
      if (!folder) return;
      // Its products take the folder's place, in their order, then the folder goes.
      let rest = products;
      let moved: Product[] = [];
      for (const p of products.filter((x) => x.folderId === id).sort((a, b) => (a.order ?? 0) - (b.order ?? 0))) {
        const change = move(rest, folders, p.id, { parent: null, before: id });
        moved = [...moved.filter((m) => !change.products.some((c) => c.id === m.id)), ...change.products];
        rest = change.products.reduce(upsert, rest);
      }
      const now = Date.now();
      const write = moved.map((p) => ({ ...p, updatedAt: now }));
      set({ products: write.reduce(upsert, products) });
      await putMany({ products: write });
      await get().deleteMany('folders', [id]);
    },
    moveInCatalogue: async (ids, target) => {
      const { products, folders } = get();
      const change = move(products, folders, ids, target);
      if (!change.products.length && !change.folders.length) return;
      const now = Date.now();
      const p = change.products.map((r) => ({ ...r, updatedAt: now }));
      const f = change.folders.map((r) => ({ ...r, updatedAt: now }));
      set({ products: p.reduce(upsert, products), folders: f.reduce(upsert, folders) });
      await putMany({ products: p, folders: f });
    },
    // The hub and a link never number anything: the counters stay as they are
    // NOW, not as they were when the sync began (a logo fetch can take a while,
    // and a document made meanwhile must keep its advance).
    syncCompany: async (c) => {
      // Only the hub's fields onto the row as it is NOW (lib/fromOrg.ts
      // applyHub): numbering, number formats, defaults and the contact person
      // are this app's, and a sync can never move a counter back or undo an
      // edit made while the logo was loading. The row keeps its date, so a
      // sync never wins a backup merge over a real edit on another device.
      const now = get().companies.find((x) => x.id === c.id);
      if (!now) return saveRow('companies', c);
      const next = applyHub(now, c);
      set({ companies: upsert(get().companies, next) });
      await put('companies', next);
    },
    takeShared: async (company, rows) => {
      const s = get();
      set({
        companies: upsert(s.companies, company),
        products: rows.products.reduce(upsert, s.products),
        folders: rows.folders.reduce(upsert, s.folders),
        clients: rows.clients.reduce(upsert, s.clients),
      });
      await putMany({ companies: [company], ...rows });
      await dropExample('companies');
      if (rows.products.length) await dropExample('products');
      if (rows.clients.length) await dropExample('clients');
    },
    mergeLiveCopies: async (orgId) => {
      const { companies, documents } = get();
      const copies = companies.filter((c) => c.orgId === orgId);
      if (copies.length < 2) return;
      const uses = (c: Company) => documents.filter((d) => d.companyId === c.id).length;
      const [keep, ...extra] = [...copies].sort((a, b) => uses(b) - uses(a) || a.updatedAt - b.updatedAt);
      const gone = new Set(extra.map((c) => c.id));
      const now = Date.now();
      const moved = documents.filter((d) => gone.has(d.companyId)).map((d) => ({ ...d, companyId: keep.id, updatedAt: now }));
      recordDeleted('companies', [...gone]);
      set({ companies: companies.filter((c) => !gone.has(c.id)), documents: moved.reduce(upsert, documents) });
      await putMany({ documents: moved });
      await removeMany('companies', [...gone]);
    },
    foldCompany: async (fromId, intoId) => {
      const { companies, documents } = get();
      if (fromId === intoId || !companies.some((c) => c.id === fromId) || !companies.some((c) => c.id === intoId)) return;
      const now = Date.now();
      const moved = documents.filter((d) => d.companyId === fromId).map((d) => ({ ...d, companyId: intoId, updatedAt: now }));
      recordDeleted('companies', [fromId]);
      set({ companies: companies.filter((c) => c.id !== fromId), documents: moved.reduce(upsert, documents) });
      await putMany({ documents: moved });
      await removeMany('companies', [fromId]);
    },
    duplicateRow: async (table, id) => {
      const rows = get()[table] as Rows[typeof table][];
      const source = rows.find((r) => r.id === id);
      if (!source) return undefined;
      const copy = structuredClone(source) as Rows[typeof table] & { orgId?: string; orgLogoUrl?: string; name?: string; description?: string };
      copy.id = uid();
      delete copy.example;
      delete copy.orgId;
      delete copy.orgLogoUrl;
      // A copy is yours: not shared by link, and not following someone else's.
      delete (copy as { shareLink?: unknown }).shareLink;
      delete (copy as { sharedFrom?: unknown }).sharedFrom;
      if (table === 'products') copy.description = tr('{name} (copy)', { name: copy.description });
      else copy.name = tr('{name} (copy)', { name: copy.name });
      await saveRow(table, copy);
      return copy;
    },

    deleteMany: async (table, ids) => {
      if (!ids.length) return;
      const gone = new Set(ids);
      // Remembered, so the online backup deletes them on other devices too.
      // The examples are the app's own and never leave the browser.
      recordDeleted(table, (get()[table] as { id: string; example?: boolean }[]).filter((r) => gone.has(r.id) && !r.example).map((r) => r.id));
      if (table === 'companies') {
        for (const c of get().companies) if (gone.has(c.id) && c.orgId) setOrgDismissed(c.orgId, true);
        // A company's link goes with it.
        const linked = get().companies.filter((c) => gone.has(c.id) && c.shareLink).map((c) => c.id);
        if (linked.length) shareHooks.companiesDeleted?.(linked);
      }
      if (table === 'documents') {
        for (const id of ids) {
          clearTimeout(pending.get(id));
          pending.delete(id);
        }
        shareHooks.deleted?.(ids);
        // The journeys they were in stay whole.
        const relinked = relinkAfterDelete(get().documents, ids).map((d) => ({ ...d, updatedAt: Date.now() }));
        if (relinked.length) {
          set({ documents: relinked.reduce(upsert, get().documents) });
          await putMany({ documents: relinked });
        }
      }
      const openId = get().openId;
      set({
        [table]: (get()[table] as { id: string }[]).filter((r) => !gone.has(r.id)),
        openId: openId && gone.has(openId) ? null : openId,
      } as Partial<AppState>);
      if (ids.length === 1) await remove(table, ids[0]);
      else await removeMany(table, ids);
    },

    createDocument: async (kind, companyId) => {
      const mine = ownCompanies(get().companies);
      const company = mine.find((c) => c.id === companyId) ?? mine[0];
      if (!company) {
        // Nothing to send it from yet: register the company first.
        set({
          companyPrompt: kind,
          tab: 'companies',
          openId: null,
          notice: tr('First, add the company your documents come from: its name, address and bank details go on every one. Your document opens as soon as you save it.'),
        });
        return;
      }
      const { doc, company: next } = newDocument(kind, await counted(company), todayIso());
      await added(doc, next);
    },
    addDraft: async (draft, companyId, client, items) => {
      const have = get().documents.find((d) => d.draftId === draft.id);
      if (have) return get().open(have.id);
      const company = get().companies.find((c) => c.id === companyId);
      if (!company) return;
      const { doc, company: next } = documentFromDraft(draft, await counted(company), client, items, todayIso());
      if (client && !get().clients.some((c) => c.id === client.id)) await saveRow('clients', client);
      await added(doc, next);
    },
    notify: (notice) => set({ notice }),
    updateDocument: (doc) => {
      const row = { ...doc, updatedAt: Date.now() };
      set({ documents: upsert(get().documents, row) });
      clearTimeout(pending.get(row.id));
      pending.set(
        row.id,
        setTimeout(() => {
          pending.delete(row.id);
          const latest = get().documents.find((d) => d.id === row.id);
          if (latest) void put('documents', latest);
        }, 400),
      );
    },
    storeNow: async (id) => {
      clearTimeout(pending.get(id));
      pending.delete(id);
      const latest = get().documents.find((d) => d.id === id);
      if (latest) await put('documents', latest);
    },
    convert: async (id, kind, fresh = false) => {
      const source = get().documents.find((d) => d.id === id);
      const company = source && get().companies.find((c) => c.id === source.companyId);
      if (!source || !company) return;
      const { doc, company: next } = (fresh ? freshDocument : convertDocument)(source, kind, await counted(company), todayIso());
      await added(doc, next);
    },
    copyDetailsFrom: (id, sourceId) => {
      const target = get().documents.find((d) => d.id === id);
      const source = get().documents.find((d) => d.id === sourceId);
      if (target && source) get().updateDocument(copyDetails(target, source));
    },
    importRead: async (read, file, fallbackKind, activeId) => {
      const mine = ownCompanies(get().companies);
      let company = companyForImport(read, mine, mine.find((c) => c.id === activeId));
      let made = false;
      if (!company) {
        company = companyFromRead(read);
        made = true;
      }
      const result = importedDocument(read, made ? company : await counted(company), file, fallbackKind, todayIso());
      const doc = { ...result.doc, lines: withCataloguePictures(result.doc.lines, get().products) };
      const next = result.company;
      await added(doc, next);
      if (made) await dropExample('companies');
      set({
        notice: made
          ? tr('{name} was added to Your companies from this PDF. Check its details there.', { name: next.name })
          : null,
      });
    },
    importPurchaseOrder: async (po, file, kind, activeId) => {
      const mine = ownCompanies(get().companies);
      const company = mine.find((c) => c.id === activeId) ?? mine[0];
      if (!company) {
        set({ tab: 'companies', notice: tr('First, add the company the proforma comes from. Then import the purchase order again.') });
        return;
      }
      const result = documentFromPurchaseOrder(po, await counted(company), file, kind, todayIso(), get().clients);
      const doc = { ...result.doc, lines: withCataloguePictures(result.doc.lines, get().products) };
      await added(doc, result.company);
      // Their header text the reader could not place: shown, never guessed into a field.
      // Our own name, as their form prints it: the company's name, its words, and its email's domain ("UNISIM").
      const domain = company.contact.email.split('@')[1]?.split('.')[0] ?? '';
      const own = new Set([company.name, ...company.name.split(/\s+/), domain].filter(Boolean).map((s) => s.toLowerCase()));
      const rest = [...new Map(po.unplaced.filter((t) => !own.has(t.toLowerCase()) && !t.toLowerCase().startsWith(company.name.toLowerCase())).map((t) => [t.toLowerCase(), t])).values()];
      set({
        notice: [
          po.number ? tr('Made from their purchase order {number}. Check the amounts against it.', { number: po.number }) : tr('Made from their purchase order. Check the amounts against it.'),
          rest.length ? tr('Also on it: {rest}. Put any that belong in For or Deliver to.', { rest: rest.join(', ') }) : '',
        ]
          .filter(Boolean)
          .join(' '),
      });
    },
    bringIn: async (companyIds, catalogue) => {
      if (getScope() === null) return;
      const theirs = upgrade(await loadAll(null));
      const ids = new Set(companyIds);
      const documents = theirs.documents.filter((d) => ids.has(d.companyId) && !d.example);
      const clientIds = new Set(documents.map((d) => d.clientId).filter(Boolean));
      const productIds = new Set(documents.flatMap((d) => d.lines.map((l) => l.productId)).filter(Boolean));
      const products = theirs.products.filter((p) => !p.example && (catalogue || productIds.has(p.id)));
      const folderIds = new Set(products.map((p) => p.folderId).filter(Boolean));
      const incoming = {
        companies: theirs.companies.filter((c) => ids.has(c.id)),
        clients: theirs.clients.filter((c) => clientIds.has(c.id)),
        products,
        folders: theirs.folders.filter((f) => catalogue || folderIds.has(f.id)),
        documents,
      };
      const { companies, clients, products: mineP, folders, documents: mineD } = get();
      const { write, added: n, updated } = mergeDataset({ companies, clients, products: mineP, folders, documents: mineD }, incoming);
      await putMany(write);
      set({
        companies: write.companies.reduce(upsert, companies),
        clients: write.clients.reduce(upsert, clients),
        products: write.products.reduce(upsert, mineP),
        folders: write.folders.reduce(upsert, folders),
        documents: write.documents.reduce(upsert, mineD),
        notice: tr('Brought in from this browser: {added} added, {updated} updated. Nothing here was deleted.', { added: n, updated }),
      });
    },
    markStep: (rootId, kind, mark) => {
      const root = get().documents.find((d) => d.id === rootId);
      if (!root) return;
      const journey = { ...root.journey };
      if (mark) journey[kind] = mark;
      else delete journey[kind];
      get().updateDocument({ ...root, journey });
    },
    duplicate: async (id, patch, sameProject = false) => {
      const source = get().documents.find((d) => d.id === id);
      const company = source && get().companies.find((c) => c.id === source.companyId);
      if (!source || !company) return;
      const { doc, company: next } = duplicateDocument(patch ? { ...source, ...patch } : source, await counted(company), todayIso(), sameProject);
      await added(doc, next);
    },

    duplicateMany: async (ids) => {
      const s = get();
      const picked = s.documents.filter((d) => ids.includes(d.id));
      const byProject = new Map<string, InvoiceDoc[]>();
      for (const d of picked) {
        const key = journeyOf(d, s.documents).root.id;
        byProject.set(key, [...(byProject.get(key) ?? []), d]);
      }
      const ticked = new Set(picked.map((d) => d.companyId));
      let companies = await Promise.all(s.companies.map((c) => (ticked.has(c.id) ? counted(c) : c)));
      const made: InvoiceDoc[] = [];
      for (const group of byProject.values()) {
        const out = duplicateJourney(group, companies, todayIso());
        companies = companies.map((c) => out.companies.find((n) => n.id === c.id) ?? c);
        made.push(...out.docs);
      }
      if (!made.length) return;
      const changed = companies.filter((c) => !s.companies.includes(c));
      set({
        documents: [...get().documents, ...made],
        companies: get().companies.map((c) => changed.find((n) => n.id === c.id) ?? c),
        // One document copied opens it, as Duplicate always has; a bigger
        // selection stays on the list, where the copies now show.
        ...(made.length === 1 ? { openId: made[0].id } : {}),
        tab: 'documents',
      });
      await putMany({ documents: made, companies: changed });
      await dropExample('documents');
    },

    makeDueRepeats: async (ids) => {
      const today = todayIso();
      const made: InvoiceDoc[] = [];
      const moved: InvoiceDoc[] = [];
      const changed = new Map<string, Company>();
      for (const source of dueRepeats(get().documents, today).filter((d) => ids.includes(d.id))) {
        const company = changed.get(source.companyId) ?? get().companies.find((c) => c.id === source.companyId);
        if (!company) continue;
        const out = makeRepeats(source, changed.has(company.id) ? company : await counted(company), today);
        changed.set(company.id, out.company);
        made.push(...out.docs);
        moved.push({ ...out.source, updatedAt: Date.now() });
      }
      if (!moved.length) return;
      set({
        documents: [...get().documents.map((d) => moved.find((m) => m.id === d.id) ?? d), ...made],
        companies: get().companies.map((c) => changed.get(c.id) ?? c),
        notice: trn(made.length, '{n} invoice made. Check it, then send it.', '{n} invoices made. Check them, then send them.'),
      });
      await putMany({ documents: [...moved, ...made], companies: [...changed.values()] });
    },

    loadExample: async (table = 'documents') => {
      const s = get();
      // One example of each kind at once: if this list has one, open/show it.
      const existing = s.documents.find((d) => d.example);
      if (table === 'documents' && existing) {
        set({ openId: existing.id, tab: 'documents' });
        return;
      }
      const { company, client, product, doc } = exampleData();
      // Only where the list has nothing of its own and no example yet — an
      // example never sits beside a real row of its kind.
      const wants = (t: Table, rows: { example?: boolean }[]) => (table === t || table === 'documents') && rows.length === 0;
      const write = {
        companies: wants('companies', s.companies) ? [company] : [],
        clients: wants('clients', s.clients) ? [client] : [],
        products: wants('products', s.products) ? [product] : [],
        documents: [] as InvoiceDoc[],
      };
      // The example document must point at a company that exists. When the
      // list already has one (the companies example, say), the fresh example
      // company above isn't written, so it hangs on to the one that is: until
      // 2026-11-20 it kept the unwritten id, and Duplicate found no company
      // and quietly did nothing. Same for the client (its snapshot stays).
      if (table === 'documents') {
        const issuer = write.companies.length ? company : s.companies.find((c) => c.example) ?? s.companies[0];
        const buyer = write.clients.length ? client : s.clients.find((c) => c.example);
        write.documents = [{
          ...doc,
          companyId: issuer?.id ?? doc.companyId,
          ...(buyer ? { clientId: buyer.id } : { clientId: undefined }),
        }];
      }
      set({
        companies: [...s.companies, ...write.companies],
        clients: [...s.clients, ...write.clients],
        products: [...s.products, ...write.products],
        documents: [...s.documents, ...write.documents],
        ...(table === 'documents' ? { openId: doc.id, tab: 'documents' as Tab } : {}),
      });
      await putMany(write);
    },
    backupJson: () => {
      const { companies, clients, products, folders, documents } = get();
      return JSON.stringify(makeBackup({ companies, clients, products, folders, documents }), null, 2);
    },
    restore: async (text) => {
      const incoming = upgrade(parseBackup(text));
      const { companies, clients, products, folders, documents } = get();
      const { write, added: n, updated } = mergeDataset({ companies, clients, products, folders, documents }, incoming);
      await putMany(write);
      set({
        companies: write.companies.reduce(upsert, companies),
        clients: write.clients.reduce(upsert, clients),
        products: write.products.reduce(upsert, products),
        folders: write.folders.reduce(upsert, folders),
        documents: write.documents.reduce(upsert, documents),
        notice:
          n + updated === 0
            ? tr('Nothing to restore: everything in that backup is already here.')
            : tr('Restored: {added} added, {updated} updated. Nothing already here was deleted.', { added: n, updated }),
      });
      // A restored real row counts as making one: the examples of those kinds go.
      for (const table of ['companies', 'clients', 'products', 'documents'] as const) {
        if (write[table].some((r) => !r.example)) await dropExample(table);
      }
    },
    setCloud: (patch) => set({ cloud: { ...get().cloud, ...patch } }),
    applyCloud: async (incoming) => {
      // Another device may still run a version from before discounts.
      const merge = { ...incoming, write: upgrade(incoming.write) };
      const s = get();
      const next = {} as Pick<AppState, 'companies' | 'clients' | 'products' | 'folders' | 'documents'>;
      for (const table of ['companies', 'clients', 'products', 'folders', 'documents'] as const) {
        const gone = new Set(merge.remove[table]);
        const rows = (s[table] as { id: string }[]).filter((r) => !gone.has(r.id));
        (next as Record<string, unknown>)[table] = (merge.write[table] as { id: string }[]).reduce(upsert, rows);
        if (gone.size) await removeMany(table, [...gone]);
      }
      await putMany(merge.write);
      const openId = s.openId && merge.remove.documents.includes(s.openId) ? null : s.openId;
      set({ ...next, openId });
      for (const table of ['companies', 'clients', 'products', 'documents'] as const) {
        if (merge.write[table].length) await dropExample(table);
      }
    },
    spreadsheet: (table, ids) => {
      const { companies, clients, products, folders, documents } = get();
      const all = { companies, clients, products, folders, documents };
      const data = table && ids ? selectionFor(all, table, ids) : all;
      // One company: named after it. Otherwise the app and the day.
      const one = table === 'companies' && ids?.length === 1 ? companies.find((c) => c.id === ids[0])?.name : undefined;
      const name = one ? `${one} — Universal Invoices ${todayIso()}.xlsx` : `Universal Invoices ${table && ids ? 'selection' : 'all'} ${todayIso()}.xlsx`;
      return { bytes: exportXlsx(data), name: name.replace(/[\\/:*?"<>|]/g, ' ') };
    },
    importSpreadsheet: async (bytes, confirm) => {
      const { companies, clients, products, folders, documents } = get();
      const plan = planImport({ companies, clients, products, folders, documents }, bytes);
      if (plan.added + plan.updated === 0) {
        set({ notice: tr('Nothing to import: everything in that spreadsheet is already here.') });
        return;
      }
      const n = (t: keyof typeof plan.write) => plan.write[t].length;
      const what = [
        n('companies') && trn(n('companies'), '{n} company', '{n} companies'),
        n('clients') && trn(n('clients'), '{n} client', '{n} clients'),
        n('products') && trn(n('products'), '{n} catalogue item', '{n} catalogue items'),
        n('folders') && trn(n('folders'), '{n} folder', '{n} folders'),
        n('documents') && trn(n('documents'), '{n} document', '{n} documents'),
      ]
        .filter(Boolean)
        .join(', ');
      const message = [
        tr('This spreadsheet adds {added} and updates {updated}: {what}.', { added: plan.added, updated: plan.updated, what }),
        ...plan.notes,
        tr('Nothing here is deleted. Import it?'),
      ].join('\n\n');
      if (!confirm(message)) return;
      await putMany(plan.write);
      set({
        companies: plan.write.companies.reduce(upsert, companies),
        clients: plan.write.clients.reduce(upsert, clients),
        products: plan.write.products.reduce(upsert, products),
        folders: plan.write.folders.reduce(upsert, folders),
        documents: plan.write.documents.reduce(upsert, documents),
        notice: tr('Imported: {added} added, {updated} updated. Nothing already here was deleted.', { added: plan.added, updated: plan.updated }),
      });
      for (const table of ['companies', 'clients', 'products', 'documents'] as const) {
        if (plan.write[table].length) await dropExample(table);
      }
    },
  };
});
