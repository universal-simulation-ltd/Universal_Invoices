// BusinessApp.tsx: Universal Business's phone screens (shell.ts says when).
// Lazy-loaded by main.tsx, so the website never downloads it.
//
// The app opens on JOBS, not documents: each job says what it needs next
// (jobs.ts). A job opens as a page from the side with its track, its
// documents and, in thumb reach, the one thing to do next. No navbar, suite
// switcher or website popups (store-listings §7): pages and bottom sheets.
//
// So far: the job list, a job's page, Owed, the PDF of a document, "make the
// next document", "mark as paid", and "+" with the editor (Editor.tsx), and signing
// (Sign.tsx: on the glass, or sent to the client), and a job's papers
// (Papers.tsx: scan, compare, black out, lock). Still to come, in plan order:
// the native shell. Tune.tsx is the last tab; the welcome card shows once.

import { useEffect, useMemo, useState } from 'react';
import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';
import { PhonePage, SwipeGroup, SwipeRow, useLanguage, useUniversal, useUser, WelcomeCard } from '@unisim/sdk';
import { useActiveCompany } from '../components/activeCompany';
import PdfPreview from '../components/PdfPreview';
import { isOverdue } from '../lib/owed';
import { todayIso } from '../lib/numbering';
import { KIND_NAMES, type BusinessDocKind, type InvoiceDoc } from '../lib/types';
import { useAppStore } from '../stores/appStore';
import { useThemeStore } from '../stores/themeStore';
import { showDate, tr } from '../i18n/tr';
import { missingToSend } from './edit';
import { AccountCompanies } from './AccountCompanies';
import { hasBusiness, sendDocument } from './actions';
import { BusinessPage, DocEditor, NewSheet } from './Editor';
import { jobsOf, NEXT_WORDS, owedTotals, sectionsOf, STAGE_NAMES, STAGES, totalOf, type Job } from './jobs';
import { PaperScreens, PapersSection } from './Papers';
import { usePapers } from './paperStore';
import { SendToSignPage, SignPage } from './Sign';
import { checkSignRequests } from './signRequest';
import { canBeSigned, signedBlob } from './signing';
import appIcon from './app-icon.png';
import { phoneScreens } from './shell';
import { APP_LANGUAGES, TuneTab } from './Tune';
import './business.css';

type Tab = 'jobs' | 'owed' | 'tune';

// The welcome card: once, on the phone screens, never for a browser a test is driving.
const WELCOME_ON = (() => {
  try {
    return phoneScreens() && !navigator.webdriver;
  } catch {
    return false;
  }
})();

export default function BusinessApp() {
  const { init, loaded, documents, companies, loadExample, createDocument, saveCompany, updateDocument, deleteMany } = useAppStore();
  const { user } = useUser();
  const account = user && !(user as { is_anonymous?: boolean }).is_anonymous ? user.id : null;
  // One set of documents on the phone, signed in or not. The website keeps a
  // separate set per account and brings the signed-out one across with its
  // online copy (CloudBackup.tsx); the phone has no online copy, so scoping by
  // account here would make every job vanish at the moment of signing in.
  useEffect(() => {
    void init(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The phone's own bars follow the theme: dark glyphs on the paper, light ones
  // once it is dark (Tune > Appearance, or the account's choice).
  const theme = useThemeStore((s) => s.effective);
  useEffect(() => {
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#0f141d' : '#f6f4ee');
    if (Capacitor.isNativePlatform()) void SystemBars.setStyle({ style: theme === 'dark' ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(() => {});
  }, [theme]);

  // New documents come from the company chosen in Tune (it follows the account).
  const { active } = useActiveCompany();

  const [tab, setTab] = useState<Tab>('jobs');
  const [openJob, setOpenJob] = useState<string | null>(null);
  const [openDoc, setOpenDoc] = useState<string | null>(null);
  const [editDoc, setEditDoc] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  /** "+" was pressed with no business yet: its page first, then this kind. */
  const [askBusiness, setAskBusiness] = useState<BusinessDocKind | null>(null);
  const [undo, setUndo] = useState<InvoiceDoc | null>(null);
  const [signDoc, setSignDoc] = useState<string | null>(null);
  const [sendSign, setSendSign] = useState<string | null>(null);

  // Documents sent to be signed: ask the server what became of them when the
  // app opens and each time it comes back to the front. Signed in only.
  const { supabase } = useUniversal();
  useEffect(() => {
    if (!account || !loaded) return;
    const ask = () => {
      if (document.visibilityState !== 'visible') return;
      void checkSignRequests(supabase, useAppStore.getState().documents).then((changed) => changed.forEach(updateDocument));
    };
    ask();
    document.addEventListener('visibilitychange', ask);
    return () => document.removeEventListener('visibilitychange', ask);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account, loaded]);

  const jobs = useMemo(() => jobsOf(documents), [documents]);
  const sections = useMemo(() => sectionsOf(jobs), [jobs]);
  const job = openJob ? jobs.find((j) => j.docs.some((d) => d.id === openJob)) : undefined;
  const doc = openDoc ? documents.find((d) => d.id === openDoc) : undefined;
  const editing = editDoc ? documents.find((d) => d.id === editDoc) : undefined;
  const signing = signDoc ? documents.find((d) => d.id === signDoc) : undefined;
  const sending = sendSign ? documents.find((d) => d.id === sendSign) : undefined;

  // A new document opens in the editor, on its job's page.
  const create = async (kind: BusinessDocKind, companyId?: string) => {
    await createDocument(kind, companyId);
    const made = useAppStore.getState().openId;
    if (!made) return;
    setOpenJob(made);
    setEditDoc(made);
  };
  const pick = (kind: BusinessDocKind) => {
    setAdding(false);
    if (hasBusiness(companies)) void create(kind, active?.id);
    else setAskBusiness(kind);
  };

  // A draft opens to be edited; anything already sent opens as its PDF.
  const openDocument = (id: string) => {
    const d = documents.find((x) => x.id === id);
    if (d?.status === 'draft') setEditDoc(id);
    else setOpenDoc(id);
  };

  const remove = (d: InvoiceDoc) => {
    // Its papers stay with the job, on another of its documents.
    const mate = jobs.find((j) => j.docs.some((x) => x.id === d.id))?.docs.find((x) => x.id !== d.id);
    if (mate) void usePapers.getState().rehome(d.id, mate.id);
    void deleteMany('documents', [d.id]);
    setUndo(d);
  };
  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), 6000);
    return () => clearTimeout(t);
  }, [undo]);

  return (
    <div className="ub">
      <header className="ub-top">
        <h1>{tab === 'jobs' ? tr('Jobs') : tab === 'owed' ? tr('Owed') : tr('Tune this app')}</h1>
      </header>

      <main className="ub-main">
        {!loaded ? null : tab === 'tune' ? (
          <TuneTab />
        ) : tab === 'jobs' ? (
          jobs.length === 0 ? (
            <div className="ub-empty">
              <p className="ub-empty-title">{tr('No jobs yet')}</p>
              <p>{tr('A job starts with a quote and ends when it is paid.')}</p>
              <button type="button" className="ub-btn" onClick={() => void loadExample('documents')}>
                {tr('See an example')}
              </button>
            </div>
          ) : (
            <>
              <JobSection title={tr('Needs you')} jobs={sections.yours} onOpen={setOpenJob} />
              <JobSection title={tr('Waiting')} jobs={sections.waiting} onOpen={setOpenJob} />
              <JobSection title={tr('Finished')} jobs={sections.done} onOpen={setOpenJob} />
            </>
          )
        ) : (
          <Owed jobs={jobs} onOpen={setOpenJob} />
        )}
      </main>

      <nav className="ub-tabs" aria-label={tr('Sections')}>
        <button type="button" aria-current={tab === 'jobs' ? 'page' : undefined} onClick={() => setTab('jobs')}>
          <IconJobs />
          {tr('Jobs')}
        </button>
        <button type="button" aria-current={tab === 'owed' ? 'page' : undefined} onClick={() => setTab('owed')}>
          <IconOwed />
          {tr('Owed')}
        </button>
        <button type="button" aria-current={tab === 'tune' ? 'page' : undefined} onClick={() => setTab('tune')}>
          <IconTune />
          {tr('Tune')}
        </button>
      </nav>
      <AccountCompanies />
      <Welcome blocked={!!(openJob || adding || askBusiness)} />

      {tab === 'jobs' && loaded && (
        <button type="button" className="ub-fab" aria-label={tr('New')} onClick={() => setAdding(true)}>
          <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
            <path d="M12 5v14M5 12h14" />
          </svg>
        </button>
      )}
      {adding && <NewSheet onPick={pick} onClose={() => setAdding(false)} />}
      {askBusiness && (
        <BusinessPage
          onBack={() => setAskBusiness(null)}
          onSaved={(company) => {
            const kind = askBusiness;
            setAskBusiness(null);
            void saveCompany(company).then(() => create(kind, company.id));
          }}
        />
      )}

      {job && (
        <JobPage
          job={job}
          backLabel={tab === 'jobs' ? tr('Jobs') : tr('Owed')}
          onBack={() => setOpenJob(null)}
          onOpenDoc={openDocument}
          onEdit={setEditDoc}
          onFollow={setOpenJob}
          onRemove={remove}
          onSign={setSignDoc}
          onSendSign={setSendSign}
        />
      )}
      <PaperScreens documents={documents} />
      {signing && <SignPage doc={signing} onBack={() => setSignDoc(null)} onView={() => setOpenDoc(signing.id)} />}
      {sending && <SendToSignPage doc={sending} onBack={() => setSendSign(null)} />}
      {editing && <DocEditor doc={editing} backLabel={tr('Job')} onBack={() => setEditDoc(null)} onPreview={() => setOpenDoc(editing.id)} />}
      {doc && (
        <PhonePage
          title={`${tr(KIND_NAMES[doc.kind])} ${doc.number}`}
          onBack={() => setOpenDoc(null)}
          backLabel={tr('Back')}
          className="ub-page"
          bodyClassName="ub-pdf"
          actions={
            editDoc !== doc.id && (
              <button
                type="button"
                className="ub-link"
                onClick={() => {
                  setEditDoc(doc.id);
                  setOpenDoc(null);
                }}
              >
                {tr('Edit')}
              </button>
            )
          }
        >
          <PdfPreview doc={doc} highlight={null} file={signedBlob(doc)} />
        </PhonePage>
      )}
      {undo && (
        <div className="ub-undo" role="status">
          <span>{tr('Deleted')}</span>
          <button
            type="button"
            onClick={() => {
              updateDocument(undo);
              setUndo(null);
            }}
          >
            {tr('Undo')}
          </button>
        </div>
      )}
    </div>
  );
}

function JobSection({ title, jobs, onOpen }: { title: string; jobs: Job[]; onOpen: (id: string) => void }) {
  if (!jobs.length) return null;
  return (
    <section className="ub-section">
      <h2>
        {title} <span>{jobs.length}</span>
      </h2>
      <ul>
        {jobs.map((j) => (
          <li key={j.id}>
            <JobCard job={j} onOpen={onOpen} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What the job needs, with its date where one matters. */
function nextLine(job: Job): string {
  if (job.next === 'overdue' && job.unpaid?.dueDate) return tr('Overdue since {date}', { date: showDate(job.unpaid.dueDate) });
  if (job.next === 'await-payment' && job.unpaid?.dueDate) return tr('Due {date}', { date: showDate(job.unpaid.dueDate) });
  return tr(NEXT_WORDS[job.next]);
}

function JobCard({ job, onOpen }: { job: Job; onOpen: (id: string) => void }) {
  return (
    <button type="button" className={`ub-card${job.example ? ' is-example' : ''}`} data-turn={job.turn} onClick={() => onOpen(job.id)}>
      <span className="ub-card-head">
        <span className="ub-client">{job.client || tr('No client yet')}</span>
        {job.priced && <span className="ub-amount">{totalOf(job.priced)}</span>}
      </span>
      {job.subject && <span className="ub-subject">{job.subject}</span>}
      <Track job={job} />
      <span className="ub-next">
        {nextLine(job)}
        {job.example && <span className="ub-chip">{tr('Example')}</span>}
      </span>
    </button>
  );
}

/** Quote, Signed, Invoice, Paid: a dot each, filled once reached, joined by a rule. */
function Track({ job, labels = false }: { job: Job; labels?: boolean }) {
  return (
    <span className="ub-track" role="img" aria-label={STAGES.filter((s) => job.reached[s]).map((s) => tr(STAGE_NAMES[s])).join(', ')}>
      <span className="ub-track-line">
        {STAGES.map((s, i) => (
          <span key={s} className="ub-stage" data-on={job.reached[s] || undefined} data-joined={STAGES.slice(i + 1).some((later) => job.reached[later]) || undefined}>
            <i />
          </span>
        ))}
      </span>
      {labels && (
        <span className="ub-track-labels">
          {STAGES.map((s) => (
            <b key={s} data-on={job.reached[s] || undefined}>
              {tr(STAGE_NAMES[s])}
            </b>
          ))}
        </span>
      )}
    </span>
  );
}

function JobPage({
  job,
  backLabel,
  onBack,
  onOpenDoc,
  onEdit,
  onFollow,
  onRemove,
  onSign,
  onSendSign,
}: {
  job: Job;
  backLabel: string;
  onBack: () => void;
  onOpenDoc: (id: string) => void;
  onEdit: (id: string) => void;
  onFollow: (id: string) => void;
  onRemove: (doc: InvoiceDoc) => void;
  onSign: (id: string) => void;
  onSendSign: (id: string) => void;
}) {
  const { convert, updateDocument, documents } = useAppStore();
  const today = todayIso();
  const last = (kinds: BusinessDocKind[]) => [...job.docs].reverse().find((d) => kinds.includes(d.kind) && d.status !== 'cancelled');
  const source = last(['invoice']) ?? last(['proforma', 'quote', 'estimate']) ?? job.docs[job.docs.length - 1];

  // Making the next document can delete the example it came from, and with it
  // the id this page was opened by: follow the new document, so the page stays.
  const make = async (kind: BusinessDocKind) => {
    await convert(source.id, kind);
    const made = useAppStore.getState().openId;
    if (made) onFollow(made);
  };

  // The one thing to do next, where the thumb is; what else could be done sits quietly under it.
  type Action = { label: string; run: () => void };
  let action: Action | null = null;
  const also: Action[] = [];
  const offer = last(['quote', 'estimate', 'proforma']);
  const note = last(['delivery-note']);
  const makeInvoice: Action = { label: tr('Make the invoice'), run: () => void make('invoice') };
  if (job.unpaid) {
    const invoice = job.unpaid;
    action = { label: tr('Mark as paid'), run: () => updateDocument({ ...invoice, paid: { date: today }, status: 'paid' }) };
  } else if (offer && (job.next === 'send-quote' || job.next === 'await-signature')) {
    // Not ready to go (no client, no lines): open it to be finished.
    const ready = (run: () => void) => () => (missingToSend(offer).length ? onEdit(offer.id) : run());
    const inPerson: Action = { label: tr('Sign on this phone'), run: ready(() => onSign(offer.id)) };
    const byEmail: Action = { label: tr('Send to be signed'), run: ready(() => onSendSign(offer.id)) };
    if (job.next === 'send-quote') {
      action = { label: tr('Send the quote'), run: ready(() => sendDocument(offer)) };
      also.push(inPerson, byEmail);
    } else {
      action = inPerson;
      if (offer.signRequest?.state !== 'pending') also.push(byEmail);
      also.push(makeInvoice);
    }
  } else if (job.next === 'make-invoice' || job.next === 'send-quote' || job.next === 'await-signature') {
    action = makeInvoice;
  } else if (job.next === 'paid' && !job.delivered) {
    action = { label: tr('Make the delivery note'), run: () => void make('delivery-note') };
  }
  // A delivery is signed for when it is handed over.
  if (note && canBeSigned(note) && !note.signed) {
    const receipt: Action = { label: tr('Take a signature on delivery'), run: () => onSign(note.id) };
    if (action) also.push(receipt);
    else action = receipt;
  }

  return (
    <PhonePage
      title={job.client || tr('Job')}
      onBack={onBack}
      backLabel={backLabel}
      className="ub-page"
      bodyClassName="ub-job"
      footer={
        action && (
          <>
            {also.length > 0 && (
              <div className="ub-also">
                {also.map((a) => (
                  <button key={a.label} type="button" onClick={a.run}>
                    {a.label}
                  </button>
                ))}
              </div>
            )}
            <button type="button" className="ub-btn ub-btn-wide" onClick={action.run}>
              {action.label}
            </button>
          </>
        )
      }
    >
      <div className="ub-job-head" data-turn={job.turn}>
        {job.priced && <p className="ub-job-amount">{totalOf(job.priced)}</p>}
        {job.subject && <p className="ub-subject">{job.subject}</p>}
        <p className="ub-next">{nextLine(job)}</p>
        <Track job={job} labels />
      </div>

      <h2 className="ub-h2">{tr('Documents')}</h2>
      <SwipeGroup>
        <ul className="ub-docs">
          {job.docs.map((d) => (
            <li key={d.id}>
              <SwipeRow
                id={d.id}
                className="ub-swipe"
                frontClassName="ub-swipe-front"
                left={{ text: tr('Edit'), label: `${tr('Edit')} ${d.number}`, tone: 'neutral', onAction: () => onEdit(d.id) }}
                right={{ text: tr('Delete'), label: `${tr('Delete')} ${d.number}`, tone: 'danger', onAction: () => onRemove(d) }}
              >
                <button type="button" className="ub-doc" onClick={() => onOpenDoc(d.id)}>
                  <span className="ub-doc-main">
                    <b>{tr(KIND_NAMES[d.kind])}</b>
                    <span>
                      {d.number} · {showDate(d.date)}
                    </span>
                  </span>
                  <span className="ub-doc-side">
                    {d.kind !== 'delivery-note' && <span className="ub-amount">{totalOf(d)}</span>}
                    <DocMarks doc={d} documents={documents} today={today} />
                  </span>
                </button>
              </SwipeRow>
            </li>
          ))}
        </ul>
      </SwipeGroup>
      {!job.example && <PapersSection job={job} />}
    </PhonePage>
  );
}

function DocMarks({ doc, documents, today }: { doc: InvoiceDoc; documents: InvoiceDoc[]; today: string }) {
  const paid = !!doc.paid || doc.status === 'paid';
  return (
    <span className="ub-marks">
      {doc.status === 'draft' && <span className="ub-chip">{tr('Draft')}</span>}
      {doc.signed && <span className="ub-chip is-good">{tr('Signed')}</span>}
      {!doc.signed && doc.signRequest?.state === 'pending' && <span className="ub-chip">{tr('Sent to sign')}</span>}
      {paid && <span className="ub-chip is-good">{tr('Paid')}</span>}
      {!paid && isOverdue(doc, documents, today) && <span className="ub-chip is-late">{tr('Overdue')}</span>}
    </span>
  );
}

function Owed({ jobs, onOpen }: { jobs: Job[]; onOpen: (id: string) => void }) {
  const unpaid = jobs.filter((j) => j.unpaid);
  const totals = owedTotals(jobs);
  if (!unpaid.length) return <div className="ub-empty"><p className="ub-empty-title">{tr('Nothing is owed.')}</p></div>;
  const late = unpaid.filter((j) => j.turn === 'late');
  const rest = unpaid.filter((j) => j.turn !== 'late');
  return (
    <>
      {totals.length > 0 && (
        <div className="ub-owed">
          <p>{tr('Owed to you')}</p>
          {totals.map((t) => (
            <p key={t.currency} className="ub-owed-sum" data-late={t.late || undefined}>
              {t.text}
            </p>
          ))}
        </div>
      )}
      <JobSection title={tr('Overdue')} jobs={late} onOpen={onOpen} />
      <JobSection title={tr('Waiting to be paid')} jobs={rest} onOpen={onOpen} />
    </>
  );
}

const IconJobs = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M8 6h12M8 12h12M8 18h12" />
    <circle cx="4" cy="6" r="1.2" />
    <circle cx="4" cy="12" r="1.2" />
    <circle cx="4" cy="18" r="1.2" />
  </svg>
);
const IconTune = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
    <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
    <circle cx="15" cy="7" r="2" />
    <circle cx="9" cy="17" r="2" />
  </svg>
);

function Welcome({ blocked }: { blocked: boolean }) {
  const { language, setLanguage } = useLanguage();
  return (
    <WelcomeCard
      icon={appIcon}
      title={tr('Welcome to Universal Business')}
      body={tr('Quote, get it signed, invoice and get paid: each job in one place, on your phone.')}
      languages={APP_LANGUAGES}
      language={language}
      onLanguage={setLanguage}
      // The app's ink navies: white text is 15:1 and 12:1 on them.
      colors={['#14213a', '#1d3157']}
      enabled={WELCOME_ON}
      signOff
      blocked={blocked}
    />
  );
}

const IconOwed = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="6" width="18" height="13" rx="2" />
    <path d="M3 10h18M7 15h4" />
  </svg>
);
