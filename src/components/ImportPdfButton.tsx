import { useRef, useState, type ReactNode } from 'react';
import type { BusinessDocKind } from '../lib/types';
import { useAppStore } from '../stores/appStore';
import { readAttachment } from './attachments';
import { Key, UploadIcon, btnGhost } from './ui';
import { tr } from '../i18n/tr';

/**
 * "Import document" (James, 2026-11-03, as "Import PDF"): a quote, estimate or
 * invoice made somewhere else, read into a document here (lib/readPdf.ts)
 * with the PDF kept beside it to check against. Read in this browser —
 * nothing uploaded.
 *
 * `before` draws something else that opens the same file picker, given
 * `pick`, ahead of the button (James, 2026-11-30: "add import into 'Import
 * Document' and into the list of new document" — Documents puts New document
 * there, whose list ends with Import document).
 */
export default function ImportPdfButton({
  kind,
  companyId,
  before,
}: {
  kind: BusinessDocKind | 'all';
  companyId?: string;
  before?: (pick: () => void) => ReactNode;
}) {
  const importRead = useAppStore((s) => s.importRead);
  const importPurchaseOrder = useAppStore((s) => s.importPurchaseOrder);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const read = async (files: File[]) => {
    setBusy(true);
    try {
      // pdf.js (1 MB) arrives with the first import, not with the app.
      const [{ readPdfText }, { readBusinessPdf, readPurchaseOrder }] = await Promise.all([import('../lib/pdfText'), import('../lib/readPdf')]);
      for (const f of files) {
        try {
          const pages = await readPdfText(await f.arrayBuffer());
          const found = readBusinessPdf(pages);
          // A client's purchase order (James, 2026-12-21): not one of our
          // kinds, so it becomes a new proforma to them rather than a copy.
          const po = found.kind ? null : readPurchaseOrder(pages);
          if (po) {
            const file = await readAttachment(f).catch(() => undefined);
            await importPurchaseOrder(po, file, kind === 'all' ? 'proforma' : kind, companyId);
            continue;
          }
          if (!found.lines.length && !found.number) {
            useAppStore.setState({ notice: tr('{name} has no text to read: it is a scan or a photo. Make the document with New document instead.', { name: f.name }) });
            continue;
          }
          // Too big to keep is still worth reading.
          const file = await readAttachment(f).catch(() => undefined);
          await importRead(found, file, kind === 'all' ? 'quote' : kind, companyId);
        } catch {
          useAppStore.setState({ notice: tr('{name} could not be read as a PDF.', { name: f.name }) });
        }
      }
    } finally {
      setBusy(false);
    }
  };

  const pick = () => input.current?.click();
  return (
    <>
      {before?.(pick)}
      <button type="button" className={btnGhost} disabled={busy} onClick={pick}>
        <Key>
          <UploadIcon />
        </Key>
        {busy ? tr('Reading…') : tr('Import document')}
      </button>
      <input
        ref={input}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          if (files.length) void read(files);
        }}
      />
    </>
  );
}
