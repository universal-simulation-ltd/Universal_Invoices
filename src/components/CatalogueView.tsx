import { useCallback, useMemo, useState, type DragEvent, type MouseEvent } from 'react';
import { formatMoney } from '@unisim/doc';
import { GrowingTextarea, useScrollHint } from '@unisim/sdk';
import { arrange, flatten, step } from '../lib/arrange';
import { uid } from '../lib/convert';
import { fromHundredths, toHundredths } from '../lib/money';
import { codeFromFileName, isPicture, toStored } from '../lib/picture';
import type { CurrencyCode, Folder, NumberStyle, Product } from '../lib/types';
import { ownCompanies, useAppStore } from '../stores/appStore';
import { companiesOf, withCompanies } from '../lib/soldBy';
import { useActiveCompany } from './activeCompany';
import { CatalogueFromBefore } from './FromBefore';
import Toast from './Toast';
import ImagePicker from './ImagePicker';
import UnitSelect from './UnitSelect';
import { shownUnit } from '../lib/units';
import { saveSpreadsheet } from './exportSheet';
import RecordList, { type TreeNode } from './RecordList';
import { DecimalInput, Field, FolderIcon, Key, MoneyInput, btnGhost, btnPrimary, card, checkboxCls, confirmAction, inputCls, selectBase } from './ui';
import { tr, trn } from '../i18n/tr';

const PRODUCT_EDGE = 240;

const blankProduct = (): Product => ({ id: uid(), code: '', description: '', unit: '', unitPrice: 0, updatedAt: Date.now() });

/** Anything typed or dropped in — a row worth saving. */
const filled = (p: Product) => !!(p.code.trim() || p.description.trim() || p.image || p.unitPrice || p.unit.trim());

/** Pictures → new products, the file name (less its extension) as the code. */
async function productsFromPictures(files: File[]): Promise<{ made: Product[]; skipped: number }> {
  const made: Product[] = [];
  let skipped = 0;
  for (const f of files) {
    if (!isPicture(f)) {
      skipped++;
      continue;
    }
    try {
      made.push({ ...blankProduct(), code: codeFromFileName(f.name), image: await toStored(f, PRODUCT_EDGE) });
    } catch {
      skipped++;
    }
  }
  return { made, skipped };
}

const hasFiles = (e: DragEvent) => e.dataTransfer.types.includes('Files');

/**
 * Sold by: the companies a catalogue item is for (lib/soldBy.ts). None ticked
 * = all of them. A company's link sends only the items ticked for it.
 */
function SoldBy({ value, onChange }: { value: string[]; onChange: (ids: string[]) => void }) {
  const companies = ownCompanies(useAppStore((s) => s.companies));
  if (!companies.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-700 dark:text-slate-300">
      {companies.map((c) => (
        <label key={c.id} className="inline-flex items-center gap-2">
          <input
            type="checkbox"
            className={checkboxCls}
            checked={value.includes(c.id)}
            onChange={(e) => onChange(e.target.checked ? [...value, c.id] : value.filter((id) => id !== c.id))}
          />
          {c.name || tr('Unnamed company')}
        </label>
      ))}
      <span className="text-xs text-slate-500 dark:text-slate-400">
        {value.length ? tr('Offered on these companies’ documents, and sent with their links.') : tr('None ticked: offered for all your companies, and sent by no company’s link.')}
      </span>
    </div>
  );
}

/** What a new item is sold by: the active company, when there is one. */
function useNewSoldBy(): string[] {
  const { active } = useActiveCompany();
  return active && !active.example ? [active.id] : [];
}

/**
 * Add many at once (James, 2026-10-30: "when start typing in one, add another
 * product box beneath in case they want to do many"). Rows, not the full
 * form: the last row filling in adds a blank one under it, and Save keeps the
 * filled ones. Pictures dropped on the rows become rows of their own.
 */
function NewProducts({ style, currency, onDone }: { style: NumberStyle; currency: CurrencyCode; onDone: () => void }) {
  const addProducts = useAppStore((s) => s.addProducts);
  const [rows, setRows] = useState<Product[]>(() => [blankProduct()]);
  const [soldBy, setSoldBy] = useState<string[]>(useNewSoldBy());
  const [over, setOver] = useState(false);
  const ready = rows.filter(filled);

  const update = (id: string, patch: Partial<Product>) =>
    setRows((rs) => {
      const next = rs.map((r) => (r.id === id ? { ...r, ...patch } : r));
      // Typing in the last row: a fresh one beneath, ready for the next.
      return filled(next[next.length - 1]) ? [...next, blankProduct()] : next;
    });
  const remove = (id: string) =>
    setRows((rs) => {
      const next = rs.filter((r) => r.id !== id);
      return next.length && !filled(next[next.length - 1]) ? next : [...next, blankProduct()];
    });

  return (
    <div
      className={`${card} space-y-3 ring-2 ${over ? 'ring-orange-400' : 'ring-orange-200 dark:ring-orange-900'}`}
      onDragOver={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        e.stopPropagation();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={async (e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        e.stopPropagation();
        setOver(false);
        const { made } = await productsFromPictures([...e.dataTransfer.files]);
        // Into the rows, before the blank one at the end.
        setRows((rs) => [...rs.filter(filled), ...made, blankProduct()]);
      }}
    >
      <p className="text-sm text-slate-600 dark:text-slate-400">{tr('A new row appears as you type. Drop pictures here to make a row of each: the file name becomes the code.')}</p>
      <div className="hidden grid-cols-[2.5rem_8rem_minmax(0,1fr)_6rem_8rem_4.5rem_2rem] gap-2 px-1 text-xs font-semibold uppercase tracking-wide text-slate-500 sm:grid dark:text-slate-400">
        <span />
        <span>{tr('Code')}</span>
        <span>{tr('Description')}</span>
        <span>{tr('Unit')}</span>
        <span>{tr('Price')}</span>
        <span>{tr('Tax %')}</span>
        <span />
      </div>
      {rows.map((p, i) => (
        <div
          key={p.id}
          className="grid grid-cols-[2.5rem_minmax(0,1fr)_2rem] items-center gap-2 border-t border-slate-100 pt-3 first-of-type:border-0 sm:grid-cols-[2.5rem_8rem_minmax(0,1fr)_6rem_8rem_4.5rem_2rem] sm:border-0 sm:pt-0 dark:border-slate-800"
          data-testid="new-product-row"
        >
          <ImagePicker compact value={p.image} onChange={(image) => update(p.id, { image })} maxEdge={PRODUCT_EDGE} label="picture" />
          <input className={inputCls} value={p.code} placeholder={tr('Code')} aria-label={tr('Code')} onChange={(e) => update(p.id, { code: e.target.value })} autoFocus={i === 0} />
          <button
            type="button"
            className="h-8 w-8 rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 sm:order-last dark:hover:bg-slate-800"
            aria-label={tr('Remove this row')}
            title={tr('Remove this row')}
            onClick={() => remove(p.id)}
          >
            ✕
          </button>
          <input
            className={`${inputCls} col-span-3 sm:col-span-1`}
            value={p.description}
            placeholder={tr('Description')}
            aria-label={tr('Description')}
            onChange={(e) => update(p.id, { description: e.target.value })}
          />
          {/* Their own row on a phone; the table's columns from sm up (`contents`). */}
          <div className="col-span-3 grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,1fr)] gap-2 sm:contents">
            <UnitSelect value={p.unit} onChange={(unit) => update(p.id, { unit })} />
            <MoneyInput value={fromHundredths(p.unitPrice, currency) || undefined} onChange={(v) => update(p.id, { unitPrice: toHundredths(v ?? 0, currency) })} style={style} currency={currency} placeholder={tr('Price')} ariaLabel={tr('Price')} />
            <DecimalInput value={p.taxRate} onChange={(taxRate) => update(p.id, { taxRate })} placeholder={tr('Tax %')} ariaLabel={tr('Tax %')} />
          </div>
        </div>
      ))}
      <div>
        <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{tr('Sold by')}</span>
        <SoldBy value={soldBy} onChange={setSoldBy} />
      </div>
      <div className="flex flex-wrap gap-2 pt-1">
        <button
          type="button"
          className={btnPrimary}
          disabled={!ready.length}
          onClick={async () => {
            await addProducts(ready.map((p) => withCompanies(p, soldBy)));
            onDone();
          }}
        >
          {ready.length > 1 ? trn(ready.length, 'Save {n} product', 'Save {n} products') : tr('Save')}
        </button>
        <button type="button" className={btnGhost} onClick={onDone}>{tr('Cancel')}</button>
      </div>
    </div>
  );
}

/**
 * Folded, a folder's products as small thumbnails on its heading's line
 * (James, 2026-12-10: "test having the thumbnails (small) in the same line as
 * the header of a group"): the folder shows what it holds without opening.
 * More than fit scroll sideways, the last one cut off under a fade.
 */
function FolderThumbs({ items, onOpen, currency, style }: { items: Product[]; onOpen?: () => void; currency: CurrencyCode; style: NumberStyle }) {
  const hint = useScrollHint<HTMLDivElement>();
  // Hovering a thumbnail shows a glimpse of the product (James, 2026-12-10:
  // "a hover on the thumbnail could show more info on that product"). Fixed,
  // not absolute: the strip scrolls sideways, so it would clip the card.
  const [glimpse, setGlimpse] = useState<{ p: Product; left: number; top: number } | null>(null);
  if (!items.length) return null;
  const show = (p: Product, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    const width = 256;
    setGlimpse({ p, left: Math.max(8, Math.min(r.left + r.width / 2 - width / 2, window.innerWidth - width - 8)), top: r.bottom + 8 });
  };
  const hide = () => setGlimpse(null);
  return (
    <>
      {/* A click opens the folder; the arrow before the name is the keyboard's way in. */}
      <div
        ref={hint.ref}
        aria-hidden="true"
        onClick={onOpen}
        onScroll={hide}
        className={`flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 ${hint.className}`}
        style={{ ...hint.style, overflowX: 'auto' }}
      >
        {items.map((p) => {
          const hover = { onMouseEnter: (e: MouseEvent<HTMLElement>) => show(p, e.currentTarget), onMouseLeave: hide };
          return p.image ? (
            <img
              key={p.id}
              src={p.image.dataUrl}
              alt={p.code}
              {...hover}
              className="h-7 w-7 shrink-0 rounded-md border border-slate-200 bg-white object-contain dark:border-slate-700"
            />
          ) : (
            <span
              key={p.id}
              {...hover}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white text-[10px] font-semibold uppercase text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400"
            >
              {p.code.trim().slice(0, 2) || '·'}
            </span>
          );
        })}
      </div>
      {glimpse && (<div
          role="tooltip"
          className="pointer-events-none fixed z-50 w-64 rounded-xl border border-slate-200 bg-white p-3 shadow-lg dark:border-slate-700 dark:bg-slate-900"
          style={{ left: glimpse.left, top: glimpse.top }}
        >
          {glimpse.p.image && <img src={glimpse.p.image.dataUrl} alt="" className="mb-2 h-28 w-full rounded-md bg-white object-contain" />}
          <div className="truncate font-medium text-slate-900 dark:text-slate-100">{glimpse.p.code || tr('No code')}</div>
          {glimpse.p.description.trim() && (<div className="mt-0.5 line-clamp-3 whitespace-pre-line text-sm text-slate-500 dark:text-slate-400">{glimpse.p.description.trim()}</div>)}
          <div className="tabular mt-1 text-sm">
            <span className="font-semibold text-slate-900 dark:text-slate-100">{formatMoney(fromHundredths(glimpse.p.unitPrice, currency), currency, style, true)}</span>
            {glimpse.p.unit && <span className="text-xs italic text-slate-500 dark:text-slate-400"> · {shownUnit(glimpse.p.unit)}</span>}
          </div>
        </div>)}
    </>
  );
}

/** A folder's heading: its name (click to rename), how many it holds, folded its thumbnails, Delete. */
function FolderTitle({ folder, count, items, onOpen, currency, style, fresh, onRenamed }: { folder: Folder; count: number; items?: Product[]; onOpen?: () => void; currency: CurrencyCode; style: NumberStyle; fresh: boolean; onRenamed: () => void }) {
  const { saveFolder, deleteFolder } = useAppStore();
  const [name, setName] = useState<string | null>(fresh ? folder.name : null);
  const done = async () => {
    const next = name?.trim();
    setName(null);
    onRenamed();
    if (next && next !== folder.name) await saveFolder({ ...folder, name: next });
  };
  return (
    <div className="flex items-center gap-2">
      {name !== null ? (<input
          className={`${inputCls} max-w-xs py-1`}
          value={name}
          aria-label={tr('Folder name')}
          autoFocus
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => void done()}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void done();
            if (e.key === 'Escape') {
              setName(null);
              onRenamed();
            }
          }}
        />) : (<button
          type="button"
          className="min-w-0 truncate rounded-md px-1 text-left font-semibold text-slate-900 hover:bg-slate-200 dark:text-slate-100 dark:hover:bg-slate-800"
          title={tr('Rename this folder')}
          onClick={() => setName(folder.name)}
        >
          {folder.name}
        </button>)}
      <span className="shrink-0 text-sm text-slate-500 dark:text-slate-400">{count}</span>
      {items && <FolderThumbs items={items} onOpen={onOpen} currency={currency} style={style} />}
      <button
        type="button"
        className="ml-auto shrink-0 rounded-md px-2 py-1 text-sm text-slate-500 dark:text-slate-400 hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-950 dark:hover:text-red-400"
        onClick={async () => {
          const what = count ? ` ${trn(count, 'Its {n} product moves out of it and is not deleted.', 'Its {n} products move out of it and are not deleted.')}` : '';
          if (confirmAction(tr('Delete the folder “{name}”?', { name: folder.name }) + what)) await deleteFolder(folder.id);
        }}
      >{tr('Delete folder')}</button>
    </div>
  );
}

export default function CatalogueView() {
  const { products, folders, companies, saveProduct, deleteMany, loadExample, duplicateRow, addProducts, saveFolder, moveInCatalogue } = useAppStore();
  const newSoldBy = useNewSoldBy();
  const mine = ownCompanies(companies);
  const nameOf = new Map(mine.map((c) => [c.id, c.name || tr('Unnamed company')]));
  const [adding, setAdding] = useState(false);
  /** The folder just made: its name opens for typing. */
  const [fresh, setFresh] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const clearNotice = useCallback(() => setNotice(null), []);
  // Prices are typed in the first company's number style — the one you work in.
  const style: NumberStyle = companies[0]?.defaults.numberStyle ?? 'en';
  const currency = companies[0]?.defaults.currency ?? 'EUR';
  // Folders and products in the order they were dragged into (lib/arrange.ts).
  const entries = useMemo(() => arrange(products, folders), [products, folders]);
  const sorted = useMemo(() => flatten(entries), [entries]);
  const tree = useMemo(
    () => entries.map((e): TreeNode<Product> => (e.kind === 'folder' ? { kind: 'folder', id: e.folder.id, rows: e.items } : { kind: 'row', row: e.product })),
    [entries],
  );

  const newFolder = async () => {
    // At the top, above everything, so it is in view.
    const first = entries[0];
    const top = first ? ((first.kind === 'folder' ? first.folder.order : first.product.order) ?? 0) : 0;
    const folder: Folder = { id: uid(), name: tr('New folder'), order: Math.min(0, top) - 1, updatedAt: Date.now() };
    // Before it is saved: its heading reads `fresh` once, when it first appears.
    setFresh(folder.id);
    await saveFolder(folder);
  };

  /** Pictures dropped on the tab, not on a product: one new product each. */
  const dropPictures = async (files: File[]) => {
    const { made, skipped } = await productsFromPictures(files);
    if (made.length) await addProducts(made.map((p) => withCompanies(p, newSoldBy)));
    setNotice([
        made.length ? trn(made.length, 'Added {n} product from a picture, coded by its file name. Open it to add its price.', 'Added {n} products from pictures, each coded by its file name. Open one to add its price.') : '',
        skipped ? trn(skipped, '{n} file was not a picture this can use (PNG, JPEG, WebP or GIF).', '{n} files were not pictures this can use (PNG, JPEG, WebP or GIF).') : '',
      ]
        .filter(Boolean)
        .join(' '));
  };

  return (
    <div
      className="relative space-y-3"
      onDragOver={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        setOver(false);
        void dropPictures([...e.dataTransfer.files]);
      }}
    >
      {over && (<div className="pointer-events-none absolute inset-0 z-10 flex items-start justify-center rounded-2xl border-2 border-dashed border-orange-400 bg-orange-50/80 pt-24 text-sm font-semibold text-orange-900 dark:bg-orange-950/60 dark:text-orange-200">{tr('Drop pictures to make a product of each: the file name becomes its code. Drop on a product to change its picture.')}</div>)}
      <CatalogueFromBefore />
      <Toast message={notice} onDone={clearNotice} />
      <RecordList<Product>
        rows={sorted}
        tree={tree}
        onMove={(ids, target) => void moveInCatalogue(ids, target)}
        onStep={(id, dir) => {
          const target = step(products, folders, id, dir);
          if (target) void moveInCatalogue(id, target);
        }}
        folderHead={(id, count, open, toggle) => {
          const folder = folders.find((f) => f.id === id);
          const items = open ? undefined : (tree.find((n) => n.kind === 'folder' && n.id === id) as { rows: Product[] } | undefined)?.rows;
          return folder && <FolderTitle folder={folder} count={count} items={items} onOpen={toggle} currency={currency} style={style} fresh={fresh === id} onRenamed={() => setFresh(null)} />;
        }}
        toolbar={
          <button type="button" className={btnGhost} disabled={adding} onClick={() => void newFolder()}>
            <Key>
              <FolderIcon />
            </Key>{tr('New folder')}</button>
        }
        noun="product"
        make={() => withCompanies(blankProduct(), newSoldBy)}
        // Ticked items: tick a company for them all, or make them for all companies.
        selectionActions={
          mine.length
            ? (ids, clear) => (
                <select
                  className={`${selectBase} py-1.5 text-sm`}
                  value=""
                  aria-label={tr('Sold by')}
                  onChange={async (e) => {
                    const pick = e.target.value;
                    if (!pick) return;
                    for (const p of products.filter((x) => ids.includes(x.id))) {
                      const have = companiesOf(p, companies);
                      await saveProduct(withCompanies(p, pick === '*' ? [] : pick.startsWith('-') ? have.filter((id) => id !== pick.slice(1)) : [...have, pick]));
                    }
                    clear();
                  }}
                >
                  <option value="">{tr('Sold by…')}</option>
                  {mine.map((c) => (
                    <option key={c.id} value={c.id}>
                      + {c.name || tr('Unnamed company')}
                    </option>
                  ))}
                  {mine.map((c) => (
                    <option key={`-${c.id}`} value={`-${c.id}`}>
                      − {c.name || tr('Unnamed company')}
                    </option>
                  ))}
                  <option value="*">{tr('All companies (none ticked)')}</option>
                </select>
              )
            : undefined
        }
        emptyText={tr('What you sell, with its price and picture. A line on a document starts from here, then you can change it there. Drop pictures here to make a product of each.')}
        onSave={saveProduct}
        onDelete={(ids) => deleteMany('products', ids)}
        onExample={() => void loadExample('products')}
        onExport={(ids) => saveSpreadsheet('products', ids)}
        onDuplicate={(p) => duplicateRow('products', p.id)}
        onAdd={() => setAdding(true)}
        adding={adding ? <NewProducts style={style} currency={currency} onDone={() => setAdding(false)} /> : undefined}
        onDropFiles={async (p, files) => {
          const file = files.find(isPicture);
          if (!file) return;
          try {
            await saveProduct({ ...p, image: await toStored(file, PRODUCT_EDGE) });
          } catch {
            setNotice(tr('That picture could not be read. Try a PNG or JPEG.'));
          }
        }}
        summary={(p) => (
          <div className="flex items-center gap-3">
            {p.image ? (<img src={p.image.dataUrl} alt="" className="h-10 w-10 shrink-0 rounded-md object-contain" />) : (<span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500" aria-hidden>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 8 12 3 3 8v8l9 5 9-5V8Z" />
                  <path d="m3 8 9 5 9-5M12 13v8" />
                </svg>
              </span>)}
            <div className="min-w-0 flex-1">
              <div className="truncate font-medium text-slate-900 dark:text-slate-100" title={p.code || undefined}>
                {p.code || tr('No code')}
              </div>
              <div className="truncate text-sm text-slate-500 dark:text-slate-400">{p.description.split('\n')[0]}</div>
              {/* Which companies it is for — worth saying once there is more than one, or once it is ticked. */}
              {(mine.length > 1 || companiesOf(p, companies).length > 0) && !p.example && (<div className="truncate text-xs text-slate-500 dark:text-slate-400">
                  {companiesOf(p, companies).length ? companiesOf(p, companies).map((id) => nameOf.get(id) ?? '').filter(Boolean).join(' · ') : tr('All companies')}
                </div>)}
              {/* On a phone the price sits under the description, so the code
                  and description keep the row's width instead of squeezing
                  beside a wide price. */}
              <div className="tabular mt-0.5 truncate text-sm sm:hidden">
                <span className="font-semibold text-slate-900 dark:text-slate-100">{formatMoney(fromHundredths(p.unitPrice, currency), currency, style, true)}</span>
                {p.unit && <span className="text-xs italic text-slate-500 dark:text-slate-400"> · {shownUnit(p.unit)}</span>}
              </div>
            </div>
            <div className="tabular hidden shrink-0 text-right text-sm sm:block">
              <div className="font-semibold text-slate-900 dark:text-slate-100">{formatMoney(fromHundredths(p.unitPrice, currency), currency, style, true)}</div>
              {p.unit && <div className="text-xs italic text-slate-500 dark:text-slate-400">{shownUnit(p.unit)}</div>}
            </div>
          </div>
        )}
        form={(p, set) => (
          // The picture on the left with Remove under it; everything else in
          // one column on the right, Unit under Description (James, 2026-11-03).
          <div className="grid gap-3 sm:grid-cols-[auto_minmax(0,1fr)]">
            <div className="sm:row-span-3">
              <ImagePicker value={p.image} onChange={(image) => set({ image })} maxEdge={PRODUCT_EDGE} label="picture" stacked />
            </div>
            <Field label={tr('Code')}>
              <input className={inputCls} value={p.code} onChange={(e) => set({ code: e.target.value })} autoFocus />
            </Field>
            <Field label={tr('Description')} className="sm:col-start-2">
              <GrowingTextarea className={`${inputCls} resize-y`} rows={3} value={p.description} onChange={(e) => set({ description: e.target.value })} />
            </Field>
            <div className="grid gap-3 sm:col-start-2 sm:grid-cols-3">
              <Field label={tr('Unit')}>
                <UnitSelect value={p.unit} onChange={(unit) => set({ unit })} />
              </Field>
              <Field label={tr('Catalogue price')} hint={tr('Give a discount on the document.')}>
                <MoneyInput value={fromHundredths(p.unitPrice, currency)} onChange={(v) => set({ unitPrice: toHundredths(v ?? 0, currency) })} style={style} currency={currency} />
              </Field>
              <Field label={tr('Tax %')}>
                <DecimalInput value={p.taxRate} onChange={(taxRate) => set({ taxRate })} placeholder="-" />
              </Field>
            </div>
            <Field label={tr('Country of origin')} className="sm:col-start-2" hint={tr('Where it was made, for customs. Printed on a document only when you tick Show the country of origin there.')}>
              <input className={inputCls} value={p.origin ?? ''} placeholder={tr('e.g. France')} onChange={(e) => set({ origin: e.target.value || undefined })} />
            </Field>
            {mine.length > 0 && (<div className="sm:col-start-2">
                <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{tr('Sold by')}</span>
                <SoldBy value={companiesOf(p, companies)} onChange={(ids) => set({ companyIds: ids.length ? ids : undefined })} />
              </div>)}
          </div>
        )}
      />
    </div>
  );
}
