# Factur-X: the invoice as data

French firms that charge VAT will have to send each other invoices as data, through an approved platform (plateforme agréée): larger firms from 1 September 2026, small firms and sole traders from 1 September 2027. Factur-X is one of the accepted formats: an ordinary PDF with an XML file inside it that says the same thing in a form software can read. The same format is called ZUGFeRD 2.x in Germany.

Two steps are built: the XML, and a way to download it. The app makes the file. It does not send it to a platform, and it does not call the file compliant or certified.

**What ships:** "Download the XML" in Export, and the screen that says what to change when a document cannot make a file.

**What is held:** "Download Factur-X", the invoice's PDF with the XML inside it (James, 2026-12-31). The code and its tests are in the repository, and nothing on screen offers it (`FACTURX_PDF_READY` in `src/lib/facturxFile.ts`, false). Factur-X is a PDF/A-3 file and ours is not one yet: the fonts are not embedded, there is no output intent, and so the file does not carry the PDF/A identification (`pdfaid`). A platform that checks the container would refuse it. See "The PDF" below.

## What is built

| File | What it does |
| --- | --- |
| `src/lib/facturx.ts` | `toFacturX(doc, options?)` turns an invoice or credit note into the XML. Pure: no network, no DOM. |
| `src/lib/facturxCheck.ts` | `checkFacturX(xml)` checks a file against the EN 16931 rules that can be worked out from the file alone. |
| `src/lib/facturx.test.ts` | Tests for both, and an optional run against the official schema. |
| `src/lib/facturxFile.ts` | The gate both downloads go through (`facturXGate`), the XML put inside the PDF (`embedFacturX`), the XMP metadata, and the two files with their names. |
| `src/lib/facturxWords.ts` | Each problem and warning in the app's own words, for the eight languages. |
| `src/components/FacturXDialog.tsx` | What the user sees after asking: what to change, or what was downloaded and what it is. |
| `src/lib/facturxFile.test.ts` | Tests for the gate, the PDF read back, the metadata and the words. |

`toFacturX` returns `{ xml, profile, guideline, problems, warnings }`.

- `problems` is what stops a valid file being made (no country for the client, no VAT number, a line with no description). When there is one, `xml` is `null`.
- `warnings` is what was left out of a file that is still valid (bank details with no IBAN, a delivery address with no country).
- Each has a stable `code` for a later screen to translate from, the EN 16931 rule when there is one, and a message in plain English.

## On screen

Export, on an invoice or a credit note of a French company (`facturXOffered`: the company's country is France or an overseas department, or, with no country chosen, its address or footer says France). The client can be anywhere.

- **Download the XML**: the XML on its own, named `<number> - <client> factur-x.xml`.
- **Download Factur-X** (held, not on screen): the invoice's PDF with the XML inside it, named `<number> - <client> factur-x.pdf`.

It saves the document first, like Download PDF, then runs the gate:

1. `toFacturX` has a problem (no country for the client, no VAT number, a line with no description): nothing downloads, and a dialog lists each problem with what to change. The sentence comes from the issue's `code` (`facturxWords.ts`); a line number or the name of a tax travels in the issue's `vars`.
2. The XML is made and `checkFacturX` finds a broken rule: nothing downloads, and the dialog says it is a fault in the app, with the rule numbers. This should not happen; it is there so a wrong file never leaves.
3. Both pass: the file downloads, and the dialog says what it is. The data follows the Factur-X EN 16931 profile and passed this app's checks, which are its own and not an official validator. The app sends the file nowhere, and an invoice between French businesses has to go through an approved platform. Then what was left out (`warnings`). The dialog does not mention the PDF while it is held.

`embedFacturX` checks the XML again and throws if it fails, so no other caller can make a PDF from a file that failed.

The held PDF is made from the document as it stands, never from a signed copy: a signed copy is a different file, and adding to it would break its signature.

## The PDF (held: built and tested, not offered)

The page is the app's own (`renderPdf`, `@unisim/doc`). `pdf-lib`, already in the app for the phone's PDF tools, opens it and adds:

| What | How |
| --- | --- |
| The XML | An embedded file `factur-x.xml`, MIME type `text/xml`, with its dates, in the catalog's `/Names /EmbeddedFiles`. |
| The relationship | `/AFRelationship /Alternative` on the file, and the file listed in the catalog's `/AF`. `Alternative` is what Factur-X asks of every profile from BASIC up. |
| The metadata | An XMP packet in the catalog's `/Metadata`, not compressed: `fx:DocumentType` INVOICE, `fx:DocumentFileName` factur-x.xml, `fx:Version` 1.0, `fx:ConformanceLevel` EN 16931, under the namespace `urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#`, with the extension schema that describes those four fields, and the title, author, producer and dates. |
| The Info dictionary | The same title, author, producer and dates as the XMP. |
| A file identifier | `/ID` in the trailer. |

### It is not PDF/A-3, and does not say it is

Factur-X is a PDF/A-3 file. This one is an ordinary PDF 1.7 with the XML attached and the Factur-X metadata. A PDF/A validator such as veraPDF would report:

- **Fonts are not embedded.** `@unisim/doc` draws with the standard Helvetica and names the standard Times and Courier too, none of them embedded. PDF/A requires every font to be in the file. This is a change to the PDF writer in `@unisim/doc`, and it means shipping font files (four weights of a face with Helvetica's widths, or a new layout).
- **No output intent.** The page uses device RGB with no colour profile. PDF/A wants an output intent with an ICC profile (sRGB). There is no ICC profile in the suite today.
- **No PDF/A identification.** The XMP leaves out `pdfaid:part` 3 and `pdfaid:conformance` B on purpose (`DECLARES_PDFA` in `facturxFile.ts`, false). A file that says it is PDF/A-3 and is not is worse than one that does not say. Turn it on in the same change as the fonts and the output intent, and only when a validator passes.
- Likely smaller things, not looked at one by one because the two above block first: the link annotations' print flag, and whatever else the validator lists once the fonts are in.

What this means in practice: software that looks for `factur-x.xml` among the attachments finds it and can read it. A platform or a validator that checks the PDF/A-3 container will refuse the file. The XML on its own has no such limit, which is why it alone ships.

Read back with an independent reader (pdf.js, in `pdfjs-dist`): one attachment, `factur-x.xml`, the same bytes as the XML download; the four `fx:` fields in the metadata.

## The format

- UN/CEFACT Cross Industry Invoice D16B, root `rsm:CrossIndustryInvoice`.
- Profile: **EN 16931** (also called COMFORT). Guideline ID `urn:cen.eu:en16931:2017`.
- The file is called `factur-x.xml` once it is inside the PDF (`FACTURX_FILE_NAME`).

### Why EN 16931 and not a smaller profile

The app's invoice has everything the profile requires: numbered lines with a quantity, a unit, a price and a VAT rate; a VAT breakdown per rate; the seller and buyer with their addresses; the totals. BASIC, BASIC WL and MINIMUM carry less, and MINIMUM and BASIC WL are not full invoices in French or German law. What the model lacks (listed below) is optional in EN 16931, or is needed by every profile alike, so a smaller profile would not help. When something required is missing from one document, `toFacturX` says so in `problems` and does not fall back to a smaller profile.

## How the fields map

| The app | Factur-X | EN 16931 term |
| --- | --- | --- |
| `kind` | `TypeCode`: 380 invoice, 381 credit note. Other kinds are refused. | BT-3 |
| `number`, `date` | `ExchangedDocument/ID`, `IssueDateTime` in format 102 (`YYYYMMDD`) | BT-1, BT-2 |
| `subject`, `notes` (markup removed) | `IncludedNote`, one each | BT-22 |
| `currency` | `InvoiceCurrencyCode`, and on the VAT total | BT-5 |
| `reference` (their PO number) | `BuyerOrderReferencedDocument` | BT-13 |
| `creditOf` | `InvoiceReferencedDocument`, number and date | BT-25, BT-26 |
| `issuer.name`, `shortName` | Seller `Name`, `TradingBusinessName` | BT-27, BT-28 |
| `issuer.legalIds.registration` | French SIRET of 14 digits: SIREN as the legal ID (scheme 0002) and the SIRET as a global ID (scheme 0009). Elsewhere: the number as typed. | BT-30, BT-29 |
| `issuer.legalIds.vat` | `SpecifiedTaxRegistration`, scheme VA, spaces removed | BT-31 |
| `issuer.contact` | `DefinedTradeContact` | BT-41 to BT-43 |
| `issuer.address`, `client.address` | Split into street, postcode, town and country by `splitAddress` | BG-5, BG-8 |
| `client.name`, `client.reference` | Buyer `Name`, `ID` | BT-44, BT-46 |
| `client.vatNumber` | Buyer `SpecifiedTaxRegistration`, scheme VA | BT-48 |
| `client.contact` | Buyer `DefinedTradeContact` | BT-56, BT-58 |
| `deliverTo` | `ShipToTradeParty` address, when its last line names a country | BG-15 |
| `issuer.bank` | When a line holds a valid IBAN: payment means 30 (credit transfer), IBAN, BIC, account name. Not on a credit note. | BG-16, BG-17 |
| `paymentTerms`, `dueDate` | `SpecifiedTradePaymentTerms` | BT-20, BT-9 |
| `deposit` | A sentence added to the payment terms. The whole total stays due. | BT-20 |
| `paid` | `TotalPrepaidAmount` is the total and `DuePayableAmount` is 0.00 | BT-113, BT-115 |
| Line `code`, `description` | `SellerAssignedID`; first line of the description is the `Name`, the rest the `Description` | BT-155, BT-153, BT-154 |
| Line `origin` | `OriginTradeCountry`, when it names a country | BT-159 |
| Line `quantity`, `unit` | `BilledQuantity` with a unit code | BT-129, BT-130 |
| Line `unitPrice`, `discount` | Gross price, the discount off it, net price | BT-148, BT-147, BT-146 |
| Line `taxRate` | Line VAT category and rate | BT-151, BT-152 |
| `discount` on the document | One allowance per VAT rate, reason code 95 (discount) | BG-20 |

### Unit codes (UN/ECE Recommendation 20)

| Unit | Code | | Unit | Code |
| --- | --- | --- | --- | --- |
| hour | HUR | | item | H87 |
| day | DAY | | set | SET |
| week | WEE | | person | IE |
| month | MON | | package | LS (lump sum) |
| year | ANN | | unit, licence, seat, session, half day, anything typed by hand | C62 (one) |

### VAT

The app has three tax modes. EN 16931 has a category code for each reason VAT is or is not charged, so the mode alone is not always enough. `facturXVat` decides, from the mode, the wording of the tax note and where the two parties are:

| The app | Category | Reason code |
| --- | --- | --- |
| VAT on each line, rate above 0 | S, standard rate | none |
| VAT on each line, rate of 0 | Z, zero rated | none |
| Reverse charge | AE | VATEX-EU-AE |
| No VAT, and the note cites art. 293 B (the French small business scheme) | E, exempt | VATEX-FR-FRANCHISE |
| No VAT, and VAT does not apply at all: the note says "non applicable" or cites art. 259 or 294, 1; or the seller is in French Guiana or Mayotte; or the overseas question was answered "a service to a business" with no VAT | O, outside the scope | VATEX-EU-O |
| No VAT, and the note names an export or cites art. 262 or 146; or the buyer is outside the seller's VAT area (which includes goods to the overseas departments) | G, export | VATEX-EU-G |
| No VAT, and nothing says why | E, exempt | none |

The exemption reason text (BT-120) is the tax note printed on the document, or a short default when it is empty. `options.category` overrides the category for a document with no VAT.

For category O the rules forbid VAT numbers, so they are left out of the file and a warning says so.

K (goods sent to a business in another EU country) is never written. It needs the date and country of delivery, and the app does not know whether a document sells goods or services. Such a document comes out as AE, which is right for services and wrong for goods.

### Totals and rounding

The totals are the PDF's own (`computeTotals` in `@unisim/doc`), so the file and the page cannot disagree:

- A line's net amount is quantity times net price, rounded to the cent once.
- A discount on the whole document comes off each rate in proportion. The file carries it as one allowance per rate, each the difference between that rate's lines and its base, so the allowances add up to the discount exactly.
- VAT is worked out once per rate on that rate's base and rounded to the cent, not per line.
- The total with VAT is the total without VAT plus the VAT of each rate.

A negative unit price is written as a positive price with a negative quantity, because prices may not be negative.

## Validation

0. **Before every download.** The gate above: `toFacturX`, then `checkFacturX`.
1. **In the tests, always.** Every file the tests make goes through `checkFacturX`, which checks the shape (well formed, the four namespaces, every element in schema order), the code lists (type code, currency, country, VAT category, date format 102) and the business rules that are arithmetic or presence: BR-01 to BR-16, BR-21 to BR-28, BR-CO-09 to BR-CO-18, BR-CO-25, BR-CO-26, the 02, 05, 08, 09 and 10 rules of each VAT category, and at most two decimals on amounts. Other tests break a good file in one place and check that the right rule fires.
2. **Against the official schema, on request.** The Factur-X 1.09 EN 16931 XSD is not in this repository: its licence was not checked for redistribution, and it is 850 KB. With a copy on disk (it is in the Factur-X package from fnfe-mpe.org and in the ZUGFeRD package from ferd-net.de) and `xmllint` installed, this runs eight kinds of document through it:

   ```
   cd /Users/jamesmarkey/Github/UNISIM/Universal_Apps/Universal_Invoices && FACTURX_XSD="/path/to/Factur-X_EN16931.xsd" npm test -- facturx
   ```

   All eight validated when this was written. The XSD checks structure and order only. It does not check code lists or arithmetic: a file with an invented type code passes it.
3. **Not done: a PDF/A validator.** veraPDF is not installed and not in the repository. It would fail today, for the reasons under "The PDF". No online validator was used: an invoice is not sent to someone else's server to be checked.
4. **Not done: the official Schematron.** The business rules proper are published as a Schematron (an XSLT 2.0 file in the same packages). Running it needs an XSLT 2.0 processor such as Saxon. It has not been run. Until it has, `checkFacturX` is our own reading of the rules, not proof.

## What the model is missing

Nothing below was added: the invoice model is unchanged.

Needed for French e-invoicing, and absent:

- **The buyer's SIREN** (BT-47). A client has a VAT number and nothing else. The platforms route an invoice by the buyer's SIREN.
- **Electronic addresses** of the seller and buyer (BT-34, BT-49): where the platform delivers. They come from the platform's directory.
- **The kind of sale**: goods, services or both. The reform asks for it, and it decides K against AE above.
- **A delivery or service date** (BT-72) or an invoicing period. French law asks for it on an invoice.
- **The French legal mentions as coded notes**: late payment penalty (PMD), the 40 euro recovery fee (PMT), early payment discount (AAB). They sit in free text today, when they are there.
- **The client's country as a field on the document.** The client record has one, the copy kept on the document does not, so it is read from the last line of the address. No country, no file.

Would make a better file, and absent:

- Structured addresses on the document. The lines are split back into postcode and town on a best effort.
- Payment means other than an IBAN. A UK sort code and account number are left out.
- A buyer reference or service code (BT-10), which French public bodies require (Chorus Pro).
- An exemption reason code chosen by the user. Today it is worked out from the wording of the note.
- Tax other than VAT. A document that calls its tax GST is written as VAT, with a warning.
- "For:" (the end user) has no place in the profile and is left out.

## Next steps

1. Run the official Schematron over the test files (needs Saxon or a hosted validator, and a decision to allow it).
2. Make the PDF a real PDF/A-3: embedded fonts and an output intent in `@unisim/doc`, then `DECLARES_PDFA` on, then veraPDF over the result, then `FACTURX_PDF_READY` on to put Download Factur-X in the menu. The attachment, the relationship and the XMP are done.
3. Add the missing fields above, starting with the buyer's SIREN, the delivery date and the kind of sale.
4. Done: the screen that shows `problems` and `warnings` before a file is made.
5. The approved platform. A file alone does not meet the duty: the invoice has to go through a plateforme agréée, which also reports to the tax office. That means choosing one (or more), an account for the user there, and its API. This app has no server, so that step needs a design of its own.
