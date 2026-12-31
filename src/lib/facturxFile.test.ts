import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRawStream, PDFStream, PDFString, decodePDFRawStream } from 'pdf-lib';
import { afterEach, describe, expect, it } from 'vitest';
import { setWords, type Words } from '../i18n/tr';
import fr from '../i18n/fr.json';
import { blankLine, newDocument } from './convert';
import { exampleData } from './example';
import { FACTURX_FILE_NAME, toFacturX } from './facturx';
import { checkFacturX } from './facturxCheck';
import { DECLARES_PDFA, FACTURX_PDF_READY, FACTURX_XMP_NS, embedFacturX, facturXGate, facturXOffered, facturXPdfFile, facturXXmlFile, facturXXmp } from './facturxFile';
import { FACTURX_WORDED, facturXProblemText, facturXWarningText } from './facturxWords';
import { renderPdf } from './pdf';
import type { Client, Company, InvoiceDoc } from './types';

// Every name and number here is made up. The IBAN is the usual French example one.
const seller = (patch: Partial<Company> = {}): Company => ({
  ...exampleData('2027-09-01').company,
  example: undefined,
  id: 'co',
  name: 'Atelier Exemple SAS',
  address: ['12 rue de la Paix', '75002 Paris', 'France'],
  country: 'FR',
  registeredCountry: 'FR',
  legalIds: { registration: '123 456 782 00011', vat: 'FR32 123456782' },
  bank: ['IBAN : FR76 3000 6000 0112 3456 7890 189'],
  ...patch,
  defaults: { ...exampleData('2027-09-01').company.defaults, language: 'fr', numberStyle: 'fr', currency: 'EUR', taxMode: 'standard', taxRate: 20, paymentTerms: 'Paiement à 30 jours', ...patch.defaults },
});
const buyer = (patch: Partial<Client> = {}): Client => ({ id: 'cl', name: 'Client Modèle SARL', reference: 'C-042', email: 'achats@example.org', address: ['5 avenue des Tests', '69001 Lyon', 'France'], vatNumber: 'FR05 987654321', country: 'FR', updatedAt: 0, ...patch });

function invoice(patch: Partial<InvoiceDoc> = {}, company = seller(), client = buyer(), kind: InvoiceDoc['kind'] = 'invoice'): InvoiceDoc {
  const { doc } = newDocument(kind, company, '2027-09-01', client);
  return { ...doc, lines: [{ ...blankLine(20), description: 'Atelier sur site, été', quantity: 2, unit: 'day', unitPrice: 95000 }], ...patch };
}

const NOW = new Date('2027-09-01T10:00:00Z');
const pdfOf = async (doc: InvoiceDoc) => renderPdf(doc).blob.arrayBuffer();

/** What a reader finds in the PDF: the embedded files, the catalog's /AF and the XMP packet. */
async function readBack(bytes: Uint8Array) {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  const names = pdf.catalog.lookup(PDFName.of('Names'), PDFDict).lookup(PDFName.of('EmbeddedFiles'), PDFDict).lookup(PDFName.of('Names'), PDFArray);
  const files = [];
  for (let i = 0; i < names.size(); i += 2) {
    const spec = names.lookup(i + 1, PDFDict);
    const stream = spec.lookup(PDFName.of('EF'), PDFDict).lookup(PDFName.of('F'), PDFStream) as PDFRawStream;
    files.push({
      name: (names.lookup(i) as PDFString | PDFHexString).decodeText(),
      unicodeName: (spec.lookup(PDFName.of('UF')) as PDFString | PDFHexString).decodeText(),
      relationship: spec.lookup(PDFName.of('AFRelationship'), PDFName).decodeText(),
      mime: stream.dict.lookup(PDFName.of('Subtype'), PDFName).decodeText(),
      hasModDate: stream.dict.lookup(PDFName.of('Params'), PDFDict).has(PDFName.of('ModDate')),
      bytes: decodePDFRawStream(stream).decode(),
      ref: names.get(i + 1),
    });
  }
  const af = pdf.catalog.lookup(PDFName.of('AF'), PDFArray);
  const meta = pdf.catalog.lookup(PDFName.of('Metadata'), PDFStream) as PDFRawStream;
  return {
    pdf,
    files,
    associated: Array.from({ length: af.size() }, (_, i) => af.get(i)),
    metaDict: meta.dict,
    xmp: new TextDecoder().decode(meta.contents),
    id: pdf.context.trailerInfo.ID,
  };
}

describe('the Factur-X gate', () => {
  it('gives the XML of a document that passes, with what was left out', () => {
    const gate = facturXGate(invoice({ endUser: 'Le service achats' }));
    expect(gate.ok).toBe(true);
    if (!gate.ok) return;
    expect(checkFacturX(gate.xml)).toEqual([]);
    expect(gate.warnings.map((w) => w.code)).toEqual(['end-user']);
  });

  it('gives no file for a document with something missing, and says what', () => {
    const gate = facturXGate(invoice({ paymentTerms: '', dueDate: undefined }, seller({ legalIds: { registration: '123 456 782 00011' } }), buyer({ address: ['5 avenue des Tests', '69001 Lyon'], country: undefined })));
    expect(gate.ok).toBe(false);
    expect('xml' in gate).toBe(false);
    if (gate.ok) return;
    expect(gate.problems.map((p) => p.code).sort()).toEqual(['buyer-country', 'payment-terms', 'seller-vat']);
    expect(gate.findings).toEqual([]);
  });

  it('gives no file when the XML breaks a rule, whatever made it', () => {
    const gate = facturXGate(invoice(), () => [{ rule: 'BR-CO-15', message: 'The total with VAT is not the total without VAT plus the VAT' }]);
    expect(gate).toEqual({ ok: false, problems: [], findings: [{ rule: 'BR-CO-15', message: 'The total with VAT is not the total without VAT plus the VAT' }] });
  });

  it('is offered on an invoice or credit note of a French company, wherever the client is', () => {
    expect(facturXOffered(invoice())).toBe(true);
    expect(facturXOffered(invoice({}, seller(), buyer(), 'credit-note'))).toBe(true);
    expect(facturXOffered(invoice({}, seller(), buyer({ address: ['1 Main Street', 'Berlin', 'Germany'], country: 'DE' })))).toBe(true);
    expect(facturXOffered(invoice({}, seller({ country: 'RE', registeredCountry: 'FR', address: ['1 rue du Test', '97400 Saint-Denis', 'La Réunion'] })))).toBe(true);
    expect(facturXOffered(invoice({}, seller(), buyer(), 'quote'))).toBe(false);
    expect(facturXOffered(invoice({}, seller({ country: 'GB', registeredCountry: 'GB', address: ['1 Example Street', 'Bristol BS1 1AA', 'United Kingdom'] })))).toBe(false);
    // No country chosen: the address says so.
    expect(facturXOffered(invoice({}, seller({ country: undefined, registeredCountry: undefined })))).toBe(true);
  });
});

describe('the Factur-X PDF', () => {
  it('holds the XML as factur-x.xml, byte for byte', async () => {
    const doc = invoice();
    const gate = facturXGate(doc);
    if (!gate.ok) throw new Error('the fixture must pass');
    const { blob, name } = await facturXPdfFile(doc, gate.xml, NOW);
    expect(name).toBe(`${doc.number} - Client Modèle SARL factur-x.pdf`);
    expect(blob.type).toBe('application/pdf');
    const read = await readBack(new Uint8Array(await blob.arrayBuffer()));

    expect(read.files).toHaveLength(1);
    const [file] = read.files;
    expect(file.name).toBe(FACTURX_FILE_NAME);
    expect(file.unicodeName).toBe('factur-x.xml');
    expect(file.mime).toBe('text/xml');
    expect(file.hasModDate).toBe(true);
    // EN 16931 is "Alternative": the XML says what the page says.
    expect(file.relationship).toBe('Alternative');
    expect(read.associated).toEqual([file.ref]);
    const want = new TextEncoder().encode(gate.xml);
    expect(file.bytes.length).toBe(want.length);
    expect(Array.from(file.bytes)).toEqual(Array.from(want));
    // What comes out still passes, accents and all.
    expect(checkFacturX(new TextDecoder().decode(file.bytes))).toEqual([]);
  });

  it('keeps the page as it was', async () => {
    const doc = invoice();
    const plain = await PDFDocument.load(await pdfOf(doc));
    const made = await PDFDocument.load(await embedFacturX(await pdfOf(doc), toFacturX(doc).xml!, { title: doc.number, now: NOW }));
    expect(made.getPageCount()).toBe(plain.getPageCount());
    expect(made.getPage(0).getSize()).toEqual(plain.getPage(0).getSize());
  });

  it('carries the Factur-X metadata, and the same title and dates in the Info', async () => {
    const doc = invoice({ number: 'FA-2027-<1> & co' });
    const read = await readBack(await embedFacturX(await pdfOf(doc), toFacturX(doc).xml!, { title: doc.number, author: doc.issuer.name, now: NOW }));
    expect(read.metaDict.lookup(PDFName.of('Type'), PDFName).decodeText()).toBe('Metadata');
    expect(read.metaDict.lookup(PDFName.of('Subtype'), PDFName).decodeText()).toBe('XML');
    // Not compressed: the packet can be found without opening the PDF's objects.
    expect(read.metaDict.has(PDFName.of('Filter'))).toBe(false);

    const { xmp } = read;
    expect(xmp).toContain(`xmlns:fx="${FACTURX_XMP_NS}"`);
    expect(xmp).toContain('<fx:DocumentType>INVOICE</fx:DocumentType>');
    expect(xmp).toContain('<fx:DocumentFileName>factur-x.xml</fx:DocumentFileName>');
    expect(xmp).toContain('<fx:Version>1.0</fx:Version>');
    expect(xmp).toContain('<fx:ConformanceLevel>EN 16931</fx:ConformanceLevel>');
    expect(xmp).toContain(`<pdfaSchema:namespaceURI>${FACTURX_XMP_NS}</pdfaSchema:namespaceURI>`);
    expect(xmp).toContain('<rdf:li xml:lang="x-default">FA-2027-&lt;1&gt; &amp; co</rdf:li>');
    expect(xmp).toContain('<xmp:CreateDate>2027-09-01T10:00:00Z</xmp:CreateDate>');
    expect(xmp).toContain('<pdf:Producer>Universal Invoices</pdf:Producer>');
    // The packet is XML a parser takes.
    expect(xmp.startsWith('<?xpacket begin="\ufeff"')).toBe(true);
    expect(xmp.match(/<rdf:Description /g)).toHaveLength(xmp.match(/<\/rdf:Description>/g)!.length);

    expect(read.pdf.getTitle()).toBe(doc.number);
    expect(read.pdf.getAuthor()).toBe('Atelier Exemple SAS');
    expect(read.pdf.getProducer()).toBe('Universal Invoices');
    expect(read.pdf.getCreationDate()).toEqual(NOW);
    expect(read.pdf.getModificationDate()).toEqual(NOW);
    expect(read.id).toBeDefined();
  });

  it('does not say it is PDF/A while its fonts are not embedded', () => {
    // docs/facturx.md: turn DECLARES_PDFA on with the fonts and the output intent, not before.
    expect(DECLARES_PDFA).toBe(false);
    // Nor is the PDF offered on screen until it is one.
    expect(FACTURX_PDF_READY).toBe(false);
    expect(facturXXmp({ title: 'FA-1', author: '', producer: 'Universal Invoices', now: NOW })).not.toContain('pdfaid:');
  });

  it('is never made from XML that fails the checks', async () => {
    const doc = invoice();
    const broken = toFacturX(doc).xml!.replace(/<ram:GrandTotalAmount>[^<]+</, '<ram:GrandTotalAmount>1.00<');
    expect(checkFacturX(broken).length).toBeGreaterThan(0);
    await expect(embedFacturX(await pdfOf(doc), broken, { title: doc.number })).rejects.toThrow(/BR-CO-15/);
    await expect(embedFacturX(await pdfOf(doc), 'not xml', { title: doc.number })).rejects.toThrow(/shape/);
  });

  it('names the XML on its own after the document', async () => {
    const doc = invoice();
    const xml = toFacturX(doc).xml!;
    const file = facturXXmlFile(doc, xml);
    expect(file.name).toBe(`${doc.number} - Client Modèle SARL factur-x.xml`);
    expect(await file.blob.text()).toBe(xml);
  });
});

describe('what the checks say on screen', () => {
  afterEach(() => setWords('en', {}));

  it('has a sentence for every problem and warning lib/facturx.ts can raise', () => {
    // Every `problem('code'` and `warn('code'` in the source.
    const source = Object.values(import.meta.glob<string>('./facturx.ts', { query: '?raw', import: 'default', eager: true }))[0];
    const raised = (call: string) => [...new Set([...source.matchAll(new RegExp(`\\b${call}\\('([a-z-]+)'`, 'g'))].map((m) => m[1]))].sort();
    expect(raised('problem')).toEqual([...FACTURX_WORDED.problems].sort());
    expect(raised('warn')).toEqual([...FACTURX_WORDED.warnings].sort());
  });

  it('says them in the language on screen, with the line they are about', () => {
    const doc = invoice({ lines: [{ ...blankLine(20), description: 'Atelier', quantity: 1, unitPrice: 100 }, { ...blankLine(20), description: '', quantity: 1, unitPrice: 100 }] });
    const gate = facturXGate(doc);
    if (gate.ok) throw new Error('a line with no description must stop the file');
    expect(gate.problems.map(facturXProblemText)).toEqual(['Line 2 has no description. Say what is sold, or remove the line.']);
    setWords('fr', fr as unknown as Words);
    expect(gate.problems.map(facturXProblemText)).toEqual(['La ligne 2 n’a pas de description. Indiquez ce qui est vendu, ou supprimez la ligne.']);
    const named = toFacturX(invoice({ taxName: 'GST' })).warnings;
    expect(named.map(facturXWarningText)).toEqual(['La taxe s’appelle GST sur le document. Le fichier ne peut l’appeler que TVA.']);
  });

  it('falls back to the English message for a code it does not know', () => {
    expect(facturXProblemText({ code: 'new-check', message: 'Something new.' })).toBe('Something new.');
  });
});
