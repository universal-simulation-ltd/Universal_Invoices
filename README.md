# Universal Invoices

**Quotes, proformas, invoices and delivery notes as clean PDFs. No account, nothing uploaded.**

Set up your company once — logo, address, bank details, legal footer — keep a
catalogue of what you sell and a list of who you sell to, and make a numbered
document in a few clicks. The PDF is drawn in your browser and previewed live
beside the form. Each document shows its **project** — estimate, quote, pro
forma, invoice, delivery note — and the next step is made from it in a click,
every line carried across under a new number.

Part of the [Universal Apps](https://opensource.unisim.co.uk) suite, at
<https://opensource.unisim.co.uk/invoices>.

## What it does

- **Five kinds of document:** estimate, quote, proforma, invoice, delivery note
  (no prices, a "received by" box). Documents has a sidebar of the five, with a
  count each; pick one to see only those, and the New button makes that kind.
  On All, **New document** opens the five with a line on what each is for,
  and *Import document* at the foot of the list.
  Double-tap a kind to make Documents open on it.
- **Three views of a document, as tabs:** *Live edit* (the page itself,
  edited where you click — where a document opens on a computer), *Classic
  editor* (the form, beside the page on a wide screen — where it opens on a
  phone) and *PDF preview* (the PDF as it goes out, with Download PDF, Print
  and Share). Double-tap a tab, or use *Documents open on* in Tune this app,
  to open documents on it. **Export** on every document has Download PDF,
  Share document and Sign document.
- **The editor:** each section (From, Document, Client, Lines, Notes and
  more — the tax, the totals and overall discount, the signature space, the
  notes — and Payment details — the payment terms and bank) folds away, and
  keeps its edits until its own **Save** (or ⌘/Ctrl+S) — then the preview
  redraws; Download saves first. Hover a section, or type in it, and the
  preview marks and scrolls to the part of the PDF it fills in. Under the
  totals the PDF prints the signature space, then the notes as a full-width
  box, then the payment details — the same order as the sections. The notes
  take **bold**, *italic* and underline (the B, I and U buttons, or
  ⌘/Ctrl+B, I, U), and the PDF prints them so.
- **Editing on the page:** click a line on the preview to edit it in a card
  under the row, or drag it up or down to move it (on a phone, hold it, then
  drag). Click the company, the document's number and dates, the client, the
  payment terms and bank, the notes, or the totals (for the tax, the currency
  and a discount off the whole document), and those fields open on the page the same way. On a phone
  the card is a sheet along the bottom of the screen; drag its handle down to
  close it. Leaving the card saves, and the page redraws. The Lines section is
  a list of the lines: a click opens that line's card on the preview, or its
  fields under the row on a phone or while a signed copy is shown. *+ From
  catalogue* opens your catalogue as pictures, a group per folder (folded when
  the catalogue is big) with a search: each tap adds a line, Done saves them.
- **Sign:** opens Universal Signatures over the document; draw or pick your
  signature, place it, Sign — the signed copy comes back and is kept with the
  document. While the document is unchanged, the preview, Download and Share
  use it; edit it and it says the signature is on the earlier version. *Open
  in Universal PDF* hands the same PDF to Universal PDF for everything else.
- **The project:** above every document, its five steps from estimate to
  delivery note. A step is made here (*Make the invoice here*, which asks
  whether to base it on the step before — lines, prices, terms — or start
  fresh with only the client), or — when it was done somewhere else —
  uploaded (a PDF or a picture, kept with it), ticked *Done elsewhere*, or
  marked *Not needed*. There are no statuses to keep up: this is not
  accounting software.
- **Import document:** a quote, estimate, invoice or delivery note made somewhere
  else is read into a document you can edit — number, dates, client, lines,
  units, prices, notes, terms and bank details — with the PDF kept beside it.
  Until you tick *Checked — it matches* it shows the PDF's total against what
  the lines read come to, and making another document from it asks first.
  Read in your browser; a scan with no text cannot be read. A PDF's pictures
  are not read back: a line takes the picture of the catalogue item with its
  code, and any line's picture box offers Upload or one from your catalogue.
- **A link to each document:** signed in, *Share* (and every *Download PDF*)
  gives the document a link to its PDF, kept on your Universal ID and updated
  as you edit. It is **private** — it opens only for you, signed in — until
  you tick *Anyone with the link can open it*; *Stop sharing* deletes it, and
  so does deleting the document.
- **Share a company by link:** signed in, a company's Share gives a link
  that lets someone else make documents from it in their own Universal
  Invoices — no account needed on their side. Tick to send its catalogue (only
  the items whose Sold by includes that company — never another company's, nor
  one for all companies) and your clients with it, and to ask for a code as well (`XXXX-XXXX`, sent
  separately, so the link alone opens nothing). They add a copy to their
  companies, type their initials (added to their numbers, which start at 1, so
  they never match yours), and its details follow your changes while you share
  it. Their documents stay with them; you never see them. *Stop sharing*
  deletes the link; copies already added stay, as they were.
- **Bank accounts:** a company has its main account and can add more; a
  document's From section picks one, and its bank lines can be edited for
  that document alone.
- **Totals** always read Total excl. VAT, a row per VAT rate (VAT 0% when none
  is charged), then Total due.
- **Numbering per company per kind**, from a pattern: `DEV-{YYYY}{MM}{DD}-{N:5}`
  → `DEV-20260727-00406`.
- **Lines from your catalogue** (code, description, unit, catalogue price, a
  picture), or typed in.
- **Discounts** on a line (per unit) or on the whole document, typed as `10%`
  or as an amount. A discounted line prints the catalogue price struck through
  above the discounted one; a document discount shows as Subtotal → Discount,
  and VAT is charged on what is left.
- **Clients:** a customer name, and optionally an address, client number and
  the contact person — name, role and email, printed "Attn: name, role" under
  the address.
- **Tax:** no VAT for an export, with the exemption wording printed; reverse
  charge; or VAT per line, totalled per rate.
- **French overseas departments:** a document between mainland France and
  Guadeloupe, Martinique, Réunion, French Guiana or Mayotte asks what you are
  selling, because goods and services are taxed differently there, and links the
  official rule. It never guesses.
- **Overdue:** an invoice past its due date and not marked paid says so in the
  list, and one chip shows only those.
- **Payments so far:** an invoice or proforma takes each payment as it comes
  in (the day, the amount, a word on how). The PDF prints a row for each and
  the balance due, the list marks it Part paid, and the payment that settles
  it marks it paid in full.
- **Send by email, and reminders:** Export ▸ Send by email writes the message
  in the document's language and hands it, with the PDF, to your own mail. On
  a phone the share sheet takes both; on a computer the PDF is saved and your
  mail app opens with the message, for you to attach the file. An invoice with
  money still owed has Send a reminder, and the list shows when you last
  reminded. The app sends nothing itself: there is no mail server.
- **Invoices made again:** an invoice can repeat every week, month, 3 months
  or year. Nothing is made while the app is closed: when a copy is due, the
  Documents list says so and one press makes it, as a draft with a new number.
- **Reports:** a tab with what you invoiced before tax, the tax per rate, what
  you marked as received and who owes you what, per currency, with how late it
  is. Statement makes a client's statement as a PDF. It is a summary of the
  documents made here, not accounts.
- **Your colour on documents:** a company can have one colour for the title,
  the table's headings and the total due.
- **French late-payment wording:** on an invoice from a French company, Payment
  details offers the late-payment penalty, the early-payment discount and, for
  a business client, the fixed 40 € recovery charge, with a link to the
  official rule. It is added only when you press the button, never by itself, and stays
  editable.
- **Credit notes:** made from an invoice (⋯ ▸ Make a credit note), for all or
  part of it. It prints the invoice's number and date, takes a number of its
  own (`CN-…`, `AV-…` in French), and an invoice credited in full stops being
  overdue.
- **A draft in a link:** an AI agent, or a script, can write a document as a link
  that shows a card with **Add it** ([the format](docs/draft-link.md)). It never
  carries bank details, and nothing is saved until you add it.
- **Look up a UK company:** its registered name and address, from its company
  number. Only the number is sent, and only when you press Look up. Empty boxes
  are filled; anything different is offered, never replaced.
- **Look up a French or EU company:** a French company from its SIREN, SIRET or
  name, on the French government's open register; elsewhere in the EU a VAT
  number is checked with the European Commission's VIES service. Only what you
  look up is sent, and only when you press the button.
- **An invoice as data, for French companies:** an invoice or credit note from a
  French company can be downloaded as Factur-X XML beside its PDF. It is the XML
  on its own, not a PDF with the XML inside, and nothing is sent to a platform
  ([what is built](docs/facturx.md)).
- **Bank details in your order:** drag a line by its handle, or use the arrow
  keys. They print in that order.
- **Send to Universal Exports:** from a document's Export menu, to start a
  project there from its client, lines and terms. It passes through this
  browser only, and never carries the bank details.
- **The app in English, French, Spanish, Italian, German, Portuguese (Brazil and
  Portugal) and Turkish.** Choose it in Tune this app. The words are in
  `src/i18n`: the English sentence is the key, and a test fails when a language
  lacks one.
- **Documents in English, French, Spanish, Italian, German or Portuguese**,
  whatever the app's own language, independent of how numbers are written
  (`163 000 €` or `€163,000`). Not Turkish: the PDF's built-in font cannot
  spell it. Wording the app writes for you (the tax note, the legal footer)
  follows the language; a French company's tax note stays the French one. Twenty-one currencies:
  euro, pound, US dollar, rupee, Swiss franc, yen (whole yen, no decimals), and the Canadian, Australian,
  New Zealand, Singapore and Hong Kong dollars among them.
- **More than one company** if you trade under more than one name. One is
  **active** — new documents come from it, so there is no company to pick on
  each one. Documents shows one company's documents at a time: its Company
  dropdown switches the active company (as Your companies does).
- **Duplicate** a company, client or catalogue item to start a new one from it
  — or tick documents in the list and Duplicate them: a copy with a new number.
- **A catalogue that fills fast:** add several products at once in rows (a new
  row appears as you type in the last), drop a picture on a product to set it,
  or drop many pictures on the Catalogue tab to make one product each, coded by
  the file name.
- **Sold by:** each catalogue item says which of your companies sells it; a
  new one starts with the active company ticked. A document offers its own
  company's items, plus any with no company ticked (for all your companies —
  every item made before this). Tick several items to set Sold by for them
  all at once.
- **Arrange the catalogue:** drag products by their handle into the order you
  want (a mouse, a finger or the ↑ ↓ keys), make folders and drag products into
  them — tick several and drag one to move them all. "Add from catalogue" on a
  document follows the same order, grouped by folder; the spreadsheet has a
  Folder column.
- **Tabs in your order:** drag a tab along the bar (on a phone, hold it first),
  or use Tune this app → Tab order. The eye on each row there hides a tab from
  the bar (struck through) or shows it again: hidden tabs wait, greyed, at the
  bottom of the list, and one shown again joins the end of the bar. Documents
  always shows; Opens on offers only the tabs on the bar. It follows your
  account when signed in, and Reset to defaults shows every tab again.
- **Spreadsheets in and out:** export one item, a selection or everything to an
  `.xlsx` workbook (Companies, Clients, Catalogue, Documents, Lines, Payments,
  plus a Read me sheet) — a company brings its documents, a document brings its
  company, client and catalogue items. Payments received, the repeat setting and
  the colour come with them. Pictures stay out; the backup has them.
- **Back up everything** to one JSON file, and restore it on another device.
  One **Import…** takes either a backup or a spreadsheet, tells you what it
  will add and update, and asks first — importing merges, it never deletes.

## Privacy

No account is needed. Signed out, there is no server for your documents: your
companies, clients, catalogue and documents live in this browser's IndexedDB,
and the PDF is made on your device. Clearing the site's data deletes them —
back up from Advanced.

Signing in with a Universal ID is optional. It brings your Tuning and lets you
name the app ("Bradley's Invoices", the product's name, or your own) in Tune
this app; that choice, the rest of Tune this app (tab order and hidden tabs, Hide invoices,
Opens on; the newest change wins) and your Call me name are kept on your
Universal ID. If
your Universal ID belongs to a company, that company appears in Your companies
as the default "From", and its Business details from app.unisim.co.uk
(address, VAT and registration numbers, bank details, logo, footer) are read
into this browser and kept in step with the hub — those fields show a Synced chip
and are changed on the hub, not here. Delete it and it stays gone until you
choose "Add it back". Documents you have already made keep the details they
were made with. A spreadsheet export is a file on your device only.

**Online backup, signed in.** While you are signed in, a copy of your
companies, clients, catalogue and documents (pictures included) is kept on your
Universal ID, so your other devices get them too: a few seconds after each
change it is uploaded as one compressed file, and another device signed in to
the same Universal ID merges it in — the newer edit wins, and deletions travel.
It is protected by your account, like the rest of your Universal ID, but it is
not end-to-end encrypted. The limit is 10 MB (50 MB for organisations on
Enterprise); past it the backup pauses and says so. Advanced → "Online backup
is on" turns it off and deletes the copy; this browser keeps everything.
Deleting your Universal ID deletes the copy.

**Each account its own.** In one browser, each Universal ID keeps its own
companies, clients, catalogue and documents, and signed out keeps another set:
signing in to a second account never mixes the first one's in. The first time
a new account with no online copy is used, what you made here signed out is
copied into it.

**Share links.** A document's link holds its PDF on your Universal ID, read
back only through a check that it is shared or yours. Private until you share
it; stopping sharing, or deleting the document, deletes the copy.

**Company links.** A shared company (with its catalogue and clients, if you
chose to send them) is encrypted in your browser before it is stored on your
Universal ID: the key is in the part of the link after `#`, which browsers do
not send to the server, mixed with the code when you asked for one. So the
server keeps data it cannot read. Whoever has the link (and code) can read
it — that is the point. The documents they make are never uploaded to you.

## How it is built

Vite + React 18 + Tailwind 4, a PWA, on a Cloudflare Worker serving static
assets only. The PDF engine is `@unisim/doc`'s business-document module
(fixed-layout A4 on its own dependency-free PDF writer, totals in integer
cents), shared with the rest of the suite rather than copied into this repo.
Its layout was measured off a real Sellsy estimate and its self-tests hold every
landmark to it.

```
npm install
npm run dev        # or scripts/preview.ps1 / preview.sh — port 5213
npm test           # Vitest: numbering, money input, conversion, backups, spreadsheets
npm run build
```

## The phone app: Universal Business

`src/native/` holds the screens of **Universal Business**, a phone app built on
this code base. It opens on a list of **jobs** and what each one needs next
(send the quote, waiting for a signature, make the invoice, waiting to be
paid), worked out from the same documents the website keeps (`jobs.ts`), so the
two can never disagree. The website never downloads this folder.

- `npm run dev`, then add `?app` to the address to see the phone screens in a
  browser (`?app=0` turns it off again).
- `npm run build:native` builds it into `dist-native/` (relative paths, no
  service worker).
- `npm run cap:sync` builds it, copies it into the iPhone and Android projects
  (`ios/`, `android/`, bundle `uk.co.unisim.business`) and checks the result.
  Always this script, never a plain build and sync. Capacitor is pinned to the
  version the other suite apps use.

It is being built in steps. So far: the job list, a job's page with its track
and documents, the PDF of a document, "make the next document", "mark as paid",
what is owed, and "+" with an editor made for a phone (`Editor.tsx`, its rules
in `edit.ts`): a quote, invoice or delivery note as short cards and bottom
sheets, saved as you type, sent through the share sheet.

Signing (`Sign.tsx`): the client signs **on the phone's glass**, and the drawn
signature is put in the box the PDF prints for it (`signing.ts`), with no
account and nothing uploaded. Or the document is **sent to be signed** through
Universal Signatures' service (`signRequest.ts`), the one place the app asks
you to sign in; the app asks what became of it each time it comes to the front.

Papers (`Papers.tsx`): what a job keeps beside its quote and invoice. **Scan**
a contract from photos (corners found, then yours to move; colour, grey or
black and white), or add a PDF. Then **compare** two versions word by word,
**black out** what is private (the page leaves as a picture, so the words are
gone from the file, not covered), or **lock** a copy with a password (AES-256).
All four are Universal PDF's engine, copied into `src/native/pdfkit` (its
README says how to keep it in step); `paperTools.ts` is the only door to it.
Papers live on the phone in a database of their own (`paperStore.ts`), never in
the Invoices store, so the website's data, backups and online copy are
untouched. In the phone app "Scan a paper" opens the phone's own document
camera (`documentScanner.ts`; `DocumentScanner.swift` on iPhone, Google's ML Kit
scanner in `DocumentScannerPlugin.java` on Android, both copied from Universal
PDF); in a browser and the Simulator it stays the photo picker.

Tune this app (`Tune.tsx`) is the last tab: the account (sign in, sign out,
delete my account), your business, the language, a backup file, and Reset to
defaults. The phone keeps **one** set of documents whether signed in or not
(the website keeps one per account), and has no online copy: signing in is only
for "Send to be signed". The suite's welcome card shows once.

## Licence

[AGPL-3.0-or-later](LICENSE), with an added permission for app-store
distribution. Use it, change it, share it — and if you run a changed copy and
let other people use it over a network, offer them your source. Contributions:
see [CONTRIBUTING.md](CONTRIBUTING.md).
