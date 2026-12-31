import { FACTURX_PDF_READY, type FacturXGate } from '../lib/facturxFile';
import { facturXProblemText, facturXWarningText } from '../lib/facturxWords';
import { tr } from '../i18n/tr';
import { btnGhost, btnPrimary, sectionTitle } from './ui';

export type FacturXWant = 'pdf' | 'xml';

export interface FacturXOutcome {
  /** What the checks said of the document as saved. */
  gate: FacturXGate;
  /** The file that was downloaded, when the checks passed. */
  done?: { want: FacturXWant; name: string };
  /** The document has a signed copy, which the Factur-X PDF is not made from. */
  signed: boolean;
}

/**
 * What came of asking for a Factur-X file (docs/facturx.md). Only the XML is
 * offered today (FACTURX_PDF_READY): the PDF's button and its paragraph are
 * here for the day it is, and show nothing until then. Either what to
 * change on the document, with nothing downloaded, or what was downloaded and
 * what it is: a file this app made and checked, sent nowhere, and never called
 * compliant or certified.
 */
export default function FacturXDialog({ outcome, onDownload, onClose }: { outcome: FacturXOutcome; onDownload: (want: FacturXWant) => void; onClose: () => void }) {
  const { gate, done } = outcome;
  const list = 'list-disc space-y-1.5 pl-5 text-sm text-slate-800 dark:text-slate-200';
  const para = 'text-sm text-slate-700 dark:text-slate-300';
  return (
    <div
      className="fixed inset-0 z-[1000] flex items-end justify-center bg-slate-900/50 backdrop-blur-sm sm:items-center sm:p-6"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
    >
      <div role="dialog" aria-modal aria-label="Factur-X" className="max-h-[85vh] w-full max-w-lg space-y-3 overflow-y-auto rounded-t-2xl bg-white p-4 shadow-2xl sm:rounded-2xl sm:p-5 dark:bg-slate-900">
        {!gate.ok && gate.problems.length > 0 && (
          <>
            <h2 className={sectionTitle}>{tr('This document cannot be a Factur-X file yet')}</h2>
            <p className={para}>{tr('Nothing was downloaded. Change these, then try again.')}</p>
            <ul className={list} data-testid="facturx-problems">
              {gate.problems.map((p, i) => (
                <li key={`${p.code}-${i}`}>{facturXProblemText(p)}</li>
              ))}
            </ul>
          </>
        )}
        {!gate.ok && gate.problems.length === 0 && (
          <>
            <h2 className={sectionTitle}>{tr('This document cannot be a Factur-X file yet')}</h2>
            <p className={para}>{tr('The file this app made did not pass its own checks, so nothing was downloaded. This is a fault in the app, not in your document. Please tell us, with the rules below.')}</p>
            <ul className={list} data-testid="facturx-findings">
              {gate.findings.map((f, i) => (
                <li key={`${f.rule}-${i}`}>
                  <span className="font-mono text-xs">{f.rule}</span> {f.message}
                </li>
              ))}
            </ul>
          </>
        )}
        {gate.ok && (
          <>
            <h2 className={`${sectionTitle} break-words`}>{done ? tr('Downloaded: {name}', { name: done.name }) : 'Factur-X'}</h2>
            <p className={para}>{tr('The data follows the Factur-X EN 16931 profile and passed this app’s checks. They are this app’s own checks, not an official validator.')}</p>
            {done?.want === 'pdf' && (
              <p className={para}>
                {tr('The PDF holds the data as factur-x.xml. It is not yet a PDF/A-3 file, because its fonts are not embedded, so a platform that asks for PDF/A-3 may refuse it.')}
                {outcome.signed && <> {tr('It is made from the document as it stands, not from the signed copy.')}</>}
              </p>
            )}
            <p className={para}>{tr('This app makes the file and sends it nowhere. In France, an invoice between businesses has to go through an approved platform (plateforme agréée). This app is not one.')}</p>
            {gate.warnings.length > 0 && (
              <>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{tr('Left out of the file, or changed in it')}</h3>
                <ul className={list} data-testid="facturx-warnings">
                  {gate.warnings.map((w, i) => (
                    <li key={`${w.code}-${i}`}>{facturXWarningText(w)}</li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          {FACTURX_PDF_READY && gate.ok && done?.want !== 'pdf' && (<button type="button" className={btnGhost} onClick={() => onDownload('pdf')}>{tr('Download Factur-X')}</button>)}
          {gate.ok && done?.want !== 'xml' && (<button type="button" className={btnGhost} onClick={() => onDownload('xml')}>{tr('Download the XML')}</button>)}
          <button type="button" className={btnPrimary} onClick={onClose} autoFocus>{tr('Close')}</button>
        </div>
      </div>
    </div>
  );
}
