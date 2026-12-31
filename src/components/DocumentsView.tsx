import { useId, useMemo, useState } from 'react';
import { ChipToggle, SelectCheckbox, SelectionBar, useDefaultView, useScrollHint, useSelection, type ListSelection } from '@unisim/sdk';
import { computeTotals, formatMoney, wantsDecimals } from '@unisim/doc';
import { creditedState, isOverdue, isPartPaid } from '../lib/owed';
import { dueRepeats } from '../lib/recurring';
import { lastReminder } from '../lib/send';
import { groupByJourney } from '../lib/journey';
import { inRange, isSet, rangeLabel, type DateRange } from '../lib/dateRange';
import { DateFilterButton, DateFilterChip } from './DateFilter';
import { DOCUMENTS_VIEWS, DOCUMENTS_VIEW_VALUES, type DocumentsView as DocumentsViewKind } from '../lib/tabs';
import { useShownKinds } from './shownKinds';
import type { InvoiceDoc } from '../lib/types';
import { ownCompanies, useAppStore } from '../stores/appStore';
import { useActiveCompany } from './activeCompany';
import CompanySwitcher from './CompanySwitcher';
import ImportPdfButton from './ImportPdfButton';
import NewDocumentButton from './NewDocumentButton';
import { saveSpreadsheet } from './exportSheet';
import { EmptyState, ExampleChip, btnGhost, exampleBorder, inputCls, plainBorder } from './ui';
import { inSentence, rich, showDate, tr, trn } from '../i18n/tr';
import { NONE_OF_KIND, kindName } from '../i18n/names';


function total(doc: InvoiceDoc): string {
  if (doc.kind === 'delivery-note') return '—';
  const t = computeTotals(doc);
  return formatMoney(doc.kind === 'credit-note' ? -t.gross : t.gross, doc.currency, doc.numberStyle, wantsDecimals({ ...doc, decimals: undefined }));
}

/**
 * One document in the list. On its own it shows its client; in a journey the
 * journey's header does that, so it shows its number — and its columns are
 * pulled in by the extra indent, so date and total still line up.
 */
/** A small label on a row: "Most recent", "Paid", "Overdue". */
function RowTag({ children, tone = 'plain' }: { children: string; tone?: 'plain' | 'paid' | 'late' }) {
  const colours =
    tone === 'paid'
      ? 'border-emerald-300 text-emerald-700 dark:border-emerald-800 dark:text-emerald-400'
      : tone === 'late'
        ? 'border-red-300 text-red-700 dark:border-red-900 dark:text-red-400'
        : 'border-slate-300 text-slate-600 dark:border-slate-700 dark:text-slate-400';
  return <span className={`inline-flex shrink-0 items-center rounded-full border px-2 py-px text-[10px] font-semibold uppercase tracking-wide ${colours}`}>{children}</span>;
}

function DocRow({ d, sel, open, inJourney, latest }: { d: InvoiceDoc; sel: ListSelection; open: (id: string) => void; inJourney?: boolean; latest?: boolean }) {
  const documents = useAppStore((s) => s.documents);
  const credited = d.kind === 'invoice' ? creditedState(d, documents) : 'none';
  // Paid in full (James, 2026-12-21: "add a paid mark"), as the PDF's stamp says.
  const paid = d.paid && (d.kind === 'invoice' || d.kind === 'proforma') ? <RowTag tone="paid">{tr('Paid')}</RowTag> : null;
  const tags = (
    <>
      {paid}
      {(d.kind === 'invoice' || d.kind === 'proforma') && isPartPaid(d) && <RowTag>{tr('Part paid')}</RowTag>}
      {d.recurring && <RowTag>{tr('Repeats')}</RowTag>}
      {credited !== 'none' && <RowTag>{credited === 'full' ? tr('Credited') : tr('Part credited')}</RowTag>}
      {isOverdue(d, documents) && <RowTag tone="late">{tr('Overdue')}</RowTag>}
      {lastReminder(d) !== undefined && !d.paid && <RowTag>{tr('Reminded {date}', { date: showDate(new Date(lastReminder(d)!).toISOString().slice(0, 10)) })}</RowTag>}
    </>
  );
  return (
    // Each document is a row you tap to open it: the suite's Orbit corner
    // (BRANDING.md → Boxes, A). The tick box sits beside the row, outside its
    // button; the example keeps its dashed orange border on the box.
    <li className="flex items-center gap-3">
      <div className="flex items-center self-stretch pl-1">
        <SelectCheckbox checked={sel.has(d.id)} onChange={() => sel.toggle(d.id)} label={tr('Select {number}', { number: d.number })} />
      </div>
      <button
        type="button"
        onClick={() => open(d.id)}
        className={`u-box u-box--orbit u-box--row grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 bg-white px-4 text-left dark:bg-slate-900 ${
          d.example ? exampleBorder : plainBorder
        } ${inJourney ? 'py-2 sm:grid-cols-[7rem_minmax(0,1fr)_6rem_7rem]' : 'py-3 sm:grid-cols-[8rem_minmax(0,1fr)_6rem_7rem]'}`}
      >
        <span className="text-xs font-semibold uppercase tracking-wide text-orange-700 dark:text-orange-400">{kindName(d.kind)}</span>
        {/* On a phone: kind and date, then the client across, then the total. */}
        <span className="justify-self-end text-sm text-slate-600 sm:order-3 sm:justify-self-auto dark:text-slate-400">{showDate(d.date)}</span>
        {inJourney ? (<span className="flex min-w-0 items-center gap-2 text-sm text-slate-700 sm:order-2 dark:text-slate-300">
            <span className="truncate">{d.number}</span>
            {/* Folded, a project shows only its newest document: say so (James, 2026-12-21: "make it clear that the one document showing in a group is 'Most recent'"). */}
            {latest && <RowTag>{tr('Most recent')}</RowTag>}
            {tags}
          </span>) : (<span className="col-span-2 min-w-0 sm:order-2 sm:col-span-1">
            <span className="flex items-center gap-2">
              <span className="truncate font-medium text-slate-900 dark:text-slate-100">{d.client.name || tr('No client yet')}</span>
              {d.example && <ExampleChip />}
              {tags}
            </span>
            <span className="block truncate text-xs text-slate-500 dark:text-slate-400">
              {d.number}
              {d.subject ? ` · ${d.subject}` : ''}
            </span>
          </span>)}
        <span className={`tabular text-right text-sm font-semibold text-slate-900 sm:order-4 sm:col-span-1 dark:text-slate-100 ${inJourney ? '' : 'col-span-2'}`}>{total(d)}</span>
      </button>
    </li>
  );
}

/**
 * Documents made from each other, together (Documents ▸ All): the client and
 * subject once, with a tick box for the lot, then its documents. Folded, it
 * shows only its newest (James, 2026-11-03: "make any projects collapsible
 * and just show their latest document"); unfolded, all of them in project
 * order. Its newest document's subject wins — the latest word on the job.
 */
function JourneyGroup({ docs, sel, open, folded, onToggle }: { docs: InvoiceDoc[]; sel: ListSelection; open: (id: string) => void; folded: boolean; onToggle: () => void }) {
  const newest = docs.reduce((a, b) => (b.createdAt > a.createdAt ? b : a));
  const all = docs.every((d) => sel.has(d.id));
  const body = useId();
  return (
    // A project: its heading (fold / unfold, not open), then its documents,
    // each an Orbit row, drawn in from the left under a rule as the
    // catalogue's folders are. Their right edges stay in line with the
    // documents on their own, so the dates and totals still line up.
    <li>
      <div className="flex items-center gap-3">
        <div className="flex items-center self-stretch pl-1">
          <SelectCheckbox
            checked={all}
            onChange={() => docs.filter((d) => sel.has(d.id) === all).forEach((d) => sel.toggle(d.id))}
            label={trn(docs.length, 'Select {n} document for {client}', 'Select the {n} documents for {client}', { client: newest.client.name || tr('this client') })}
          />
        </div>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={!folded}
          aria-controls={body}
          className="flex min-w-0 flex-1 items-baseline justify-between gap-3 px-1 pb-1 pt-2 text-left"
        >
          <span className="min-w-0">
            {/* The chevron by the name, so a project reads as a group at a glance (James, 2026-11-16). */}
            <span className="flex items-center gap-2">
              <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden className={`shrink-0 text-slate-500 transition-transform dark:text-slate-400 ${folded ? '-rotate-90' : ''}`}>
                <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span className="truncate font-medium text-slate-900 dark:text-slate-100">{newest.client.name || tr('No client yet')}</span>
              {newest.example && <ExampleChip />}
            </span>
            {newest.subject && <span className="block truncate pl-5 text-xs text-slate-500 dark:text-slate-400">{newest.subject}</span>}
          </span>
          <span className="shrink-0 text-xs text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200">
            {folded ? tr('Project: show all {n}', { n: docs.length }) : trn(docs.length, 'Project: {n} document', 'Project: {n} documents')}
          </span>
        </button>
      </div>
      <ul id={body} className="ml-3 mt-1 space-y-2 border-l-2 border-slate-200 pl-3 sm:pl-4 dark:border-slate-800">
        {(folded ? [newest] : docs).map((d) => (
          <DocRow key={d.id} d={d} sel={sel} open={open} inJourney latest={folded} />
        ))}
        {/* ...and that there is more under it, with a way in (James, 2026-12-21: "it's not obvious you can open the group and it's not just 1 item"). */}
        {folded && (<li>
            <button type="button" onClick={onToggle} aria-expanded={false} aria-controls={body} className="flex items-center gap-1.5 px-1 py-0.5 text-xs font-medium text-orange-700 hover:text-orange-800 dark:text-orange-400 dark:hover:text-orange-300">
              <svg width="10" height="10" viewBox="0 0 12 12" aria-hidden className="shrink-0">
                <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              {trn(docs.length - 1, '{n} earlier document in this project', '{n} earlier documents in this project')}
            </button>
          </li>)}
      </ul>
    </li>
  );
}

export default function DocumentsView() {
  const { companies, documents, createDocument, open, setTab, loadExample, deleteMany, duplicateMany, makeDueRepeats } = useAppStore();
  // The sidebar's kind. A double tap makes it what Documents opens on.
  const shows = useDefaultView<DocumentsViewKind>('documents-kind', 'all', { views: DOCUMENTS_VIEW_VALUES });
  const { hideInvoices } = useShownKinds();
  const [kind, setKind] = useState<DocumentsViewKind>(shows.defaultView);
  const [query, setQuery] = useState('');
  const [dates, setDates] = useState<DateRange>({});
  // Overdue invoices only. The chip shows while there are any, or while it is on.
  const [late, setLate] = useState(false);
  // Projects open by hand, by their first document. The rest are folded to their newest.
  const [unfolded, setUnfolded] = useState<Set<string>>(new Set());
  const toggleProject = (id: string) =>
    setUnfolded((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const mine = ownCompanies(companies);
  // One company's documents at a time (James, 2026-11-03: "show a dropdown of
  // the available companies and in the list only show the documents from
  // that company, don't put them all together"). It is the active company —
  // the one new documents come from, as in Your companies.
  const { active: fromCompany, setActive } = useActiveCompany();
  const hint = useScrollHint<HTMLElement>();
  // The date and Overdue chips in the toolbar: a row of their own that scrolls.
  const filtersHint = useScrollHint<HTMLDivElement>();
  // Documents whose company has been deleted get an entry of their own.
  const [others, setOthers] = useState(false);
  const orphan = (d: InvoiceDoc) => !d.example && !mine.some((c) => c.id === d.companyId);
  const orphans = documents.filter(orphan).length;
  const showOthers = others && orphans > 0;
  const scoped = useMemo(
    () => (mine.length === 0 ? documents : documents.filter((d) => d.example || (showOthers ? orphan(d) : d.companyId === fromCompany?.id))),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `orphan` reads `mine`, which follows `companies`
    [documents, companies, fromCompany?.id, showOthers],
  );

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: scoped.length };
    for (const d of scoped) c[d.kind] = (c[d.kind] ?? 0) + 1;
    return c;
  }, [scoped]);

  const repeats = useMemo(() => dueRepeats(scoped), [scoped]);
  const overdue = useMemo(() => new Set(scoped.filter((d) => isOverdue(d, documents)).map((d) => d.id)), [scoped, documents]);
  const canBeLate = kind === 'all' || kind === 'invoice';
  const onlyLate = late && canBeLate;
  const showLate = canBeLate && (overdue.size > 0 || onlyLate);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return scoped
      .filter((d) => kind === 'all' || d.kind === kind)
      .filter((d) => !q || [d.number, d.client.name, d.subject].some((s) => s.toLowerCase().includes(q)))
      .filter((d) => inRange(d.date, dates))
      .filter((d) => !onlyLate || overdue.has(d.id))
      .sort((a, b) => (b.date === a.date ? b.createdAt - a.createdAt : b.date.localeCompare(a.date)));
  }, [scoped, kind, query, dates, onlyLate, overdue]);
  // A search or a date range shows every match, so its projects are open.
  const filtering = !!query.trim() || isSet(dates) || onlyLate;
  const sel = useSelection(rows.map((d) => d.id));
  // All lists by journey; one kind is a plain list (a journey has one of each, mostly).
  const groups = useMemo(() => (kind === 'all' ? groupByJourney(rows, documents) : rows.map((d) => [d])), [kind, rows, documents]);

  // "New …" is always here. With no company of your own yet, it opens the
  // company form first (the store's companyPrompt) and the document after.
  // "Import document" on its own button and at the foot of New document's list.
  const newButton = (
    <ImportPdfButton
      kind={kind}
      companyId={fromCompany?.id}
      before={(pick) => <NewDocumentButton kind={kind} onNew={(k) => void createDocument(k, fromCompany?.id)} onImport={pick} />}
    />
  );
  // The active company by its logo; a click lists them all, with theirs
  // (James, 2026-11-04). Picking one there is Your companies' "Make active".
  const from = fromCompany && (
    <CompanySwitcher
      companies={mine}
      active={fromCompany}
      others={showOthers}
      orphans={orphans}
      onPick={(id) => {
        setOthers(false);
        setActive(id);
      }}
      onOthers={() => setOthers(true)}
      onManage={() => setTab('companies')}
    />
  );

  if (documents.length === 0) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          {newButton}
          {from}
        </div>
        {/* The example lives here, not in the menu (James, 2026-10-30): offered
            while nothing is saved, gone once there is something of your own. */}
        <EmptyState
          title={tr('No documents yet')}
          action={<button type="button" className={btnGhost} onClick={() => void loadExample('documents')}>{tr('See an example')}</button>}
        >
          {mine.length ? tr('Start with an estimate or a quote from New document, or use Import document to bring in one made elsewhere. Each document shows its project, from estimate to delivery note.') : tr('Your company’s name, address, logo and bank details go on every document: the first new document asks for them. Everything stays in this browser; sign in, and your company’s details come with you.')}
        </EmptyState>
      </div>
    );
  }

  return (
    // The kinds are a sidebar beside the list from md up, and a sideways row of
    // chips above it on a phone (cut off at the edge, with a fade, so it reads
    // as a row that scrolls — the suite rule).
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-[12rem_minmax(0,1fr)] md:gap-6">
      <nav
        ref={hint.ref}
        aria-label={tr('Kinds of document')}
        style={hint.style}
        className={`u-tabs ${hint.className} md:flex-col md:self-start md:overflow-visible`}
      >
        {/* Invoices hidden in Tune this app leave the sidebar while there are none. */}
        {DOCUMENTS_VIEWS.filter((v) => !(hideInvoices && (v.value === 'invoice' || v.value === 'credit-note') && !counts[v.value] && kind !== v.value)).map((v) => {
          const on = kind === v.value;
          return (
            <button
              key={v.value}
              type="button"
              {...shows.buttonProps(v.value, tr(v.label))}
              onClick={() => {
                shows.tap(v.value);
                setKind(v.value);
              }}
              aria-current={on ? 'true' : undefined}
              className="u-tab justify-between gap-3"
            >
              <span className="whitespace-nowrap">{tr(v.label)}</span>
              <span className={`tabular text-xs ${on ? '' : 'opacity-75'}`}>{counts[v.value] ?? 0}</span>
            </button>
          );
        })}
      </nav>

      <div className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          {newButton}
          <div className="relative order-last w-full sm:order-none sm:w-auto sm:min-w-[12rem] sm:max-w-xs sm:flex-1">
            <input className={`${inputCls} pr-10`} placeholder={tr('Search number, client, subject')} value={query} onChange={(e) => setQuery(e.target.value)} aria-label={tr('Search')} />
            <DateFilterButton range={dates} onChange={setDates} />
          </div>
          {/* What the list is narrowed to: one line that scrolls sideways when the
              two don't fit (a narrow phone, a long language), never a second
              line; the buttons round it still wrap (BRANDING.md, Chips). The
              padding keeps a chip's focus ring inside the scroller. */}
          {(isSet(dates) || showLate) && (
            <div
              ref={filtersHint.ref}
              style={filtersHint.style}
              className={`order-last -m-1.5 flex min-w-0 max-w-full items-center gap-2 overflow-x-auto p-1.5 sm:order-none ${filtersHint.className}`}
            >
              <DateFilterChip range={dates} onClear={() => setDates({})} />
              {showLate && (
                <ChipToggle selected={onlyLate} onClick={() => setLate((l) => !l)}>
                  {rich('Overdue {span}', { span: <span className="tabular">{overdue.size}</span> })}
                </ChipToggle>
              )}
            </div>
          )}
          {from}
          <div className="ml-auto">
            <SelectionBar
              sel={sel}
              total={rows.length}
              noun={{ one: tr('document'), other: tr('documents') }}
              onDelete={(ids) => deleteMany('documents', ids)}
              onExport={(ids) => saveSpreadsheet('documents', ids)}
              // A copy with a new number — what "Make… → A copy" was in the editor
              // (James, 2026-11-03). A ticked project is copied AS a project, its
              // copies linked into their own journey (James, 2026-11-10).
              onDuplicate={(ids) => duplicateMany(ids)}
            />
          </div>
        </div>
        {/* Invoices set to be made again, with a copy due (lib/recurring.ts): said here, made on a press. */}
        {repeats.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-orange-300 bg-orange-50 px-4 py-3 text-sm text-slate-800 dark:border-orange-900 dark:bg-orange-950/40 dark:text-slate-200">
            <span>{trn(repeats.length, '{n} invoice is due to be made again.', '{n} invoices are due to be made again.')}</span>
            <button type="button" className={btnGhost} onClick={() => void makeDueRepeats(repeats.map((d) => d.id))}>{trn(repeats.length, 'Make it', 'Make them')}</button>
          </div>
        )}
        <div>
          <ul className="space-y-2">
            {groups.map((g) =>
              g.length > 1 ? (
                <JourneyGroup key={g[0].id} docs={g} sel={sel} open={open} folded={!filtering && !unfolded.has(g[0].id)} onToggle={() => toggleProject(g[0].id)} />
              ) : (
                <DocRow key={g[0].id} d={g[0]} sel={sel} open={open} />
              ),
            )}
            {rows.length === 0 && (<li className="u-box u-box--frame u-box--empty bg-white text-sm text-slate-500 dark:bg-slate-900 dark:text-slate-400">
                {filtering ? onlyLate ? tr('Nothing overdue here.') : isSet(dates) && !query.trim() ? tr('Nothing dated {range}.', { range: inSentence(rangeLabel(dates)) }) : tr('Nothing matches.') : mine.length > 1 && fromCompany && !showOthers ? tr('Nothing here from {company} yet.', { company: fromCompany.name }) : tr(NONE_OF_KIND[kind])}
              </li>)}
          </ul>
        </div>
      </div>
    </div>
  );
}
