// BusinessApp.tsx: Universal Business's phone screens (shell.ts says when).
// Lazy-loaded by main.tsx, so the website never downloads it.
//
// The app opens on JOBS, not documents: each job says what it needs next
// (jobs.ts). A job opens as a page from the side with its track, its
// documents and, in thumb reach, the one thing to do next. No navbar, suite
// switcher or website popups (store-listings §7): pages and bottom sheets.
//
// First slice (2026-12-31): the job list, a job's page, Owed, the PDF of a
// document, "make the next document" and "mark as paid", all on the existing
// store. Still to come, in plan order: the editor on phone screens, signing,
// Documents, Tune, the welcome card and the native shell.

import { useEffect, useMemo, useState } from 'react';
import { PhonePage, useUser } from '@unisim/sdk';
import PdfPreview from '../components/PdfPreview';
import { isOverdue } from '../lib/owed';
import { todayIso } from '../lib/numbering';
import { KIND_NAMES, type BusinessDocKind, type InvoiceDoc } from '../lib/types';
import { useAppStore } from '../stores/appStore';
import { showDate, tr } from '../i18n/tr';
import { jobsOf, NEXT_WORDS, owedTotals, sectionsOf, STAGE_NAMES, STAGES, totalOf, type Job } from './jobs';
import './business.css';

type Tab = 'jobs' | 'owed';

export default function BusinessApp() {
  const { init, loaded, documents, loadExample } = useAppStore();
  const { user, loading } = useUser();
  const account = user && !(user as { is_anonymous?: boolean }).is_anonymous ? user.id : null;
  useEffect(() => {
    if (!loading) void init(account);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, account]);

  const [tab, setTab] = useState<Tab>('jobs');
  const [openJob, setOpenJob] = useState<string | null>(null);
  const [openDoc, setOpenDoc] = useState<string | null>(null);

  const jobs = useMemo(() => jobsOf(documents), [documents]);
  const sections = useMemo(() => sectionsOf(jobs), [jobs]);
  const job = openJob ? jobs.find((j) => j.docs.some((d) => d.id === openJob)) : undefined;
  const doc = openDoc ? documents.find((d) => d.id === openDoc) : undefined;

  return (
    <div className="ub">
      <header className="ub-top">
        <h1>{tab === 'jobs' ? tr('Jobs') : tr('Owed')}</h1>
      </header>

      <main className="ub-main">
        {!loaded ? null : tab === 'jobs' ? (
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
      </nav>

      {job && <JobPage job={job} backLabel={tab === 'jobs' ? tr('Jobs') : tr('Owed')} onBack={() => setOpenJob(null)} onOpenDoc={setOpenDoc} onFollow={setOpenJob} />}
      {doc && (
        <PhonePage title={`${tr(KIND_NAMES[doc.kind])} ${doc.number}`} onBack={() => setOpenDoc(null)} backLabel={tr('Job')} className="ub-page" bodyClassName="ub-pdf">
          <PdfPreview doc={doc} highlight={null} />
        </PhonePage>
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

function JobPage({ job, backLabel, onBack, onOpenDoc, onFollow }: { job: Job; backLabel: string; onBack: () => void; onOpenDoc: (id: string) => void; onFollow: (id: string) => void }) {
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

  // The one thing to do next, where the thumb is.
  let action: { label: string; run: () => void } | null = null;
  if (job.unpaid) {
    const invoice = job.unpaid;
    action = { label: tr('Mark as paid'), run: () => updateDocument({ ...invoice, paid: { date: today }, status: 'paid' }) };
  } else if (job.next === 'make-invoice' || job.next === 'send-quote' || job.next === 'await-signature') {
    action = { label: tr('Make the invoice'), run: () => void make('invoice') };
  } else if (job.next === 'paid' && !job.delivered) {
    action = { label: tr('Make the delivery note'), run: () => void make('delivery-note') };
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
          <button type="button" className="ub-btn ub-btn-wide" onClick={action.run}>
            {action.label}
          </button>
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
      <ul className="ub-docs">
        {job.docs.map((d) => (
          <li key={d.id}>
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
          </li>
        ))}
      </ul>
    </PhonePage>
  );
}

function DocMarks({ doc, documents, today }: { doc: InvoiceDoc; documents: InvoiceDoc[]; today: string }) {
  const paid = !!doc.paid || doc.status === 'paid';
  return (
    <span className="ub-marks">
      {doc.signed && <span className="ub-chip">{tr('Signed')}</span>}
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
const IconOwed = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="6" width="18" height="13" rx="2" />
    <path d="M3 10h18M7 15h4" />
  </svg>
);
