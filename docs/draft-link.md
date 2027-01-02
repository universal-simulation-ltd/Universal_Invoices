# Draft links

A link that offers a ready-written document to whoever opens it. An AI agent, a
script or a person can make one:

```
https://opensource.unisim.co.uk/invoices/#draft=<base64url of the JSON, gzipped or not>
```

The app shows a card with what the draft would make. Nothing is saved until
**Add it** is pressed. The document then gets its number, company details and
defaults exactly as one made with New document.

- The part after `#` stays in the browser. It is never sent to a server.
- A draft cannot carry the sender's details. There is no field for a company
  address, bank account, logo or document number. Anything like that is left
  out, and the card says so. They always come from the company of whoever opens
  the link.
- The same draft is added once. Opened again, the card says it is already there.
- Keep links under 30 KB. Some browsers and chat apps cut longer ones short.

## Making one

```
node scripts/draft-link.mjs draft.json --open
```

```
.\scripts\draft-link.ps1 draft.json -Open
```

Leave out `--open` or `-Open` to print the link instead. For names and codes the
app will recognise, use **Tune this app ▸ Advanced ▸ Copy for AI agent**. It
copies company, client and catalogue names, codes and prices with this format,
and no bank details, addresses or emails.

## The draft

Only `kind` is required.

| Field | What it is |
| --- | --- |
| `kind` | `estimate`, `quote`, `proforma`, `invoice`, `credit-note` or `delivery-note` |
| `company` | A company's name or id. Left out: the active one. No clear match: the card asks |
| `client` | A name, or `{ name, address: [lines], contact: { name, role }, email, vatNumber, country, reference }`. A saved client of that name is used as saved; any other becomes a new client |
| `date`, `validUntil`, `dueDate` | `YYYY-MM-DD` |
| `subject`, `reference`, `notes`, `paymentTerms` | Text. `reference` is the client's order number |
| `language` | `en` or `fr` |
| `currency` | The code of any currency the app offers: `EUR`, `GBP`, `USD`, `INR`, `JPY`… |
| `taxMode` | `standard`, `export-exempt` or `reverse-charge`. Left out: worked out from the company and the client |
| `discount` | `10` for 10%, or `{ "amount": 50 }` |
| `lines` | `[{ code, description, quantity, unit, unitPrice, taxRate, discount, origin }]` |
| `creditOf` | For a credit note: `{ number, date }` of the invoice |
| `draftId` | An id of your own, so the same draft is only added once |

A line's `code` is looked up in the catalogue and fills in the rest; anything
the line gives replaces it. `unitPrice` is a number in whole currency units,
such as `1250.50`. A value that cannot be read is left out and listed on the
card, never guessed.

```json
{
  "draftId": "example-1",
  "kind": "proforma",
  "client": { "name": "Example Clinic", "address": ["1 High Street", "Leeds", "United Kingdom"] },
  "subject": "Training kits",
  "currency": "GBP",
  "lines": [
    { "code": "KIT-1", "quantity": 2 },
    { "description": "Delivery", "unitPrice": 45 }
  ]
}
```
