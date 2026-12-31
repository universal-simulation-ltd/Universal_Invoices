// Factur-X: the files to download. lib/facturx.ts writes the XML and
// lib/facturxCheck.ts checks it; this file is the one gate both downloads go
// through, and puts the XML inside the invoice's PDF.
//
// The gate: a document either gives a file that passed every check, or a list
// of what is wrong. Never both, and never a file that failed.
//
// The PDF is the app's own (lib/pdf.ts), opened with pdf-lib to add:
//   - the XML as an embedded file called `factur-x.xml`, listed in the
//     catalog's /AF with the relationship the EN 16931 profile uses;
//   - the XMP metadata Factur-X asks for (the `fx:` fields);
//   - a file identifier in the trailer.
//
// ⚠️ It is NOT a PDF/A-3 file, and does not say it is. PDF/A needs every font
// embedded and an output intent, and @unisim/doc draws with the standard
// Helvetica, which is not embedded. Until the PDF writer changes, the XMP
// leaves the PDF/A identification out (`DECLARES_PDFA`): a file that says it
// is PDF/A-3 and is not is worse than one that does not say. docs/facturx.md.

import { legalCountry } from './business';
import { pdfFileName } from './convert';
import { FACTURX_FILE_NAME, FACTURX_PROFILE, toFacturX, type FacturXIssue } from './facturx';
import { checkFacturX, type FacturXFinding } from './facturxCheck';
import { inFrance } from './france';
import { renderPdf } from './pdf';
import type { InvoiceDoc } from './types';

/** The XMP namespace of Factur-X 1.0. */
export const FACTURX_XMP_NS = 'urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#';
/** The version of the Factur-X XMP schema (not of the standard). */
export const FACTURX_XMP_VERSION = '1.0';
/** How the XML relates to the page: `Alternative` from BASIC up, `Data` for MINIMUM and BASIC WL. */
export const FACTURX_RELATIONSHIP = 'Alternative';
/**
 * Whether the XMP says the file is PDF/A-3B. False until the PDF is one:
 * turn it on with the fonts and the output intent, not before.
 */
export const DECLARES_PDFA: boolean = false;
/**
 * Whether the app offers the PDF at all. False (James, 2026-12-31): only the
 * XML ships until the PDF writer makes a real PDF/A-3. `embedFacturX` and its
 * tests stay, so turning this on is the whole of the change here.
 */
export const FACTURX_PDF_READY: boolean = false;

const FRENCH = new Set(['FR', 'GP', 'MQ', 'RE', 'GF', 'YT']);

/**
 * Whether the document is offered as Factur-X: an invoice or a credit note
 * from a French company. The buyer can be anywhere: the same format is
 * ZUGFeRD in Germany, and the checks say what a given document lacks.
 */
export function facturXOffered(doc: Pick<InvoiceDoc, 'kind' | 'issuer'>): boolean {
  if (doc.kind !== 'invoice' && doc.kind !== 'credit-note') return false;
  const country = legalCountry(doc.issuer);
  return country ? FRENCH.has(country) : inFrance([...doc.issuer.address, ...doc.issuer.footer]);
}

export type FacturXGate =
  | { ok: true; xml: string; warnings: FacturXIssue[] }
  | {
      ok: false;
      /** What to fill in or change on the document. */
      problems: FacturXIssue[];
      /** Rules the app's own file broke: a fault in the app, not something the user can fix. */
      findings: FacturXFinding[];
    };

/**
 * The XML of a document, only when it passed every check. `check` is the rule
 * checker, replaceable in tests.
 */
export function facturXGate(doc: InvoiceDoc, check: (xml: string) => FacturXFinding[] = checkFacturX): FacturXGate {
  const made = toFacturX(doc);
  if (made.problems.length || made.xml === null) return { ok: false, problems: made.problems, findings: [] };
  const findings = check(made.xml);
  if (findings.length) return { ok: false, problems: [], findings };
  return { ok: true, xml: made.xml, warnings: made.warnings };
}

const xmlEsc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** A date as XMP writes it: ISO 8601 in UTC, to the second. */
const xmpDate = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, 'Z');

export interface FacturXMeta {
  /** The PDF's title: the document's number. */
  title: string;
  /** The seller. */
  author?: string;
  producer?: string;
  /** When the file is made. */
  now?: Date;
}

/** The XMP packet: the document's title and dates, and the four Factur-X fields with the schema that describes them. */
export function facturXXmp(meta: Required<FacturXMeta>): string {
  const property = (name: string, description: string) =>
    `<rdf:li rdf:parseType="Resource"><pdfaProperty:name>${name}</pdfaProperty:name><pdfaProperty:valueType>Text</pdfaProperty:valueType><pdfaProperty:category>external</pdfaProperty:category><pdfaProperty:description>${description}</pdfaProperty:description></rdf:li>`;
  const when = xmpDate(meta.now);
  return [
    '<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?>',
    '<x:xmpmeta xmlns:x="adobe:ns:meta/">',
    '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">',
    DECLARES_PDFA
      ? '<rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/"><pdfaid:part>3</pdfaid:part><pdfaid:conformance>B</pdfaid:conformance></rdf:Description>'
      : '',
    '<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/">',
    `<dc:title><rdf:Alt><rdf:li xml:lang="x-default">${xmlEsc(meta.title)}</rdf:li></rdf:Alt></dc:title>`,
    meta.author ? `<dc:creator><rdf:Seq><rdf:li>${xmlEsc(meta.author)}</rdf:li></rdf:Seq></dc:creator>` : '',
    '</rdf:Description>',
    `<rdf:Description rdf:about="" xmlns:pdf="http://ns.adobe.com/pdf/1.3/"><pdf:Producer>${xmlEsc(meta.producer)}</pdf:Producer></rdf:Description>`,
    `<rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/"><xmp:CreatorTool>${xmlEsc(meta.producer)}</xmp:CreatorTool><xmp:CreateDate>${when}</xmp:CreateDate><xmp:ModifyDate>${when}</xmp:ModifyDate></rdf:Description>`,
    '<rdf:Description rdf:about="" xmlns:pdfaExtension="http://www.aiim.org/pdfa/ns/extension/" xmlns:pdfaSchema="http://www.aiim.org/pdfa/ns/schema#" xmlns:pdfaProperty="http://www.aiim.org/pdfa/ns/property#">',
    '<pdfaExtension:schemas><rdf:Bag><rdf:li rdf:parseType="Resource">',
    '<pdfaSchema:schema>Factur-X PDFA Extension Schema</pdfaSchema:schema>',
    `<pdfaSchema:namespaceURI>${FACTURX_XMP_NS}</pdfaSchema:namespaceURI>`,
    '<pdfaSchema:prefix>fx</pdfaSchema:prefix>',
    '<pdfaSchema:property><rdf:Seq>',
    property('DocumentFileName', 'The name of the embedded XML document'),
    property('DocumentType', 'The type of the hybrid document in capital letters, e.g. INVOICE or ORDER'),
    property('Version', 'The actual version of the standard applying to the embedded XML document'),
    property('ConformanceLevel', 'The conformance level of the embedded XML document'),
    '</rdf:Seq></pdfaSchema:property>',
    '</rdf:li></rdf:Bag></pdfaExtension:schemas>',
    '</rdf:Description>',
    `<rdf:Description rdf:about="" xmlns:fx="${FACTURX_XMP_NS}">`,
    // A credit note is an INVOICE here too: the type code inside the XML tells them apart.
    '<fx:DocumentType>INVOICE</fx:DocumentType>',
    `<fx:DocumentFileName>${FACTURX_FILE_NAME}</fx:DocumentFileName>`,
    `<fx:Version>${FACTURX_XMP_VERSION}</fx:Version>`,
    `<fx:ConformanceLevel>${FACTURX_PROFILE}</fx:ConformanceLevel>`,
    '</rdf:Description>',
    '</rdf:RDF>',
    '</x:xmpmeta>',
    '<?xpacket end="w"?>',
  ]
    .filter(Boolean)
    .join('\n');
}

/** 32 hex characters from some text: a file identifier, not a secret. */
function identifier(text: string): string {
  let out = '';
  for (let seed = 0; seed < 4; seed++) {
    let h = 0x811c9dc5 ^ (seed * 0x9e3779b1);
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
    out += (h >>> 0).toString(16).padStart(8, '0');
  }
  return out;
}

/**
 * A PDF with the Factur-X XML inside it. Throws when the XML does not pass
 * `checkFacturX`: a file that failed is never made, whoever calls this.
 */
export async function embedFacturX(pdf: Uint8Array | ArrayBuffer, xml: string, meta: FacturXMeta): Promise<Uint8Array> {
  const findings = checkFacturX(xml);
  if (findings.length) throw new Error(`The Factur-X XML fails ${findings.map((f) => f.rule).join(', ')}`);
  // pdf-lib is loaded only when a Factur-X file is asked for.
  const { AFRelationship, PDFDocument, PDFHexString, PDFName } = await import('pdf-lib');
  const full: Required<FacturXMeta> = { author: '', producer: 'Universal Invoices', now: new Date(), ...meta };
  // ⚠️ `updateMetadata: false`: pdf-lib otherwise names itself the producer, and the Info and the XMP must agree.
  const doc = await PDFDocument.load(pdf, { updateMetadata: false });
  doc.setTitle(full.title);
  if (full.author) doc.setAuthor(full.author);
  doc.setProducer(full.producer);
  doc.setCreator(full.producer);
  doc.setCreationDate(full.now);
  doc.setModificationDate(full.now);

  await doc.attach(new TextEncoder().encode(xml), FACTURX_FILE_NAME, {
    mimeType: 'text/xml',
    description: 'Factur-X invoice',
    creationDate: full.now,
    modificationDate: full.now,
    afRelationship: AFRelationship[FACTURX_RELATIONSHIP],
  });

  // Not compressed: a reader that does not open the PDF's objects can still find the packet.
  const xmp = doc.context.stream(new TextEncoder().encode(facturXXmp(full)), { Type: 'Metadata', Subtype: 'XML' });
  doc.catalog.set(PDFName.of('Metadata'), doc.context.register(xmp));

  const id = PDFHexString.of(identifier(`${full.title}\n${xmpDate(full.now)}\n${xml}`));
  doc.context.trailerInfo.ID = doc.context.obj([id, id]);
  // Plain objects, no object streams: the most readers can open it.
  return doc.save({ useObjectStreams: false });
}

export interface FacturXDownload {
  blob: Blob;
  name: string;
}

const baseName = (doc: InvoiceDoc) => pdfFileName(doc).replace(/\.pdf$/, '');

/** The XML on its own, named after the document. Inside the PDF it is `factur-x.xml`. */
export function facturXXmlFile(doc: InvoiceDoc, xml: string): FacturXDownload {
  return { blob: new Blob([xml], { type: 'application/xml' }), name: `${baseName(doc)} factur-x.xml` };
}

/** The document's PDF as it stands (not a signed copy), with the XML inside it. */
export async function facturXPdfFile(doc: InvoiceDoc, xml: string, now = new Date()): Promise<FacturXDownload> {
  const bytes = await embedFacturX(await renderPdf(doc).blob.arrayBuffer(), xml, { title: doc.number, author: doc.issuer.name, now });
  return { blob: new Blob([bytes as BlobPart], { type: 'application/pdf' }), name: `${baseName(doc)} factur-x.pdf` };
}
