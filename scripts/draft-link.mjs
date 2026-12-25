#!/usr/bin/env node
// A draft (JSON) in, a link out that offers it in Universal Invoices.
// The format: docs/draft-link.md.
//
//   Usage:  node scripts/draft-link.mjs <draft.json | -> [--open] [--base <app address>]
//
// "-" reads the draft from standard input. --open opens the link in the default
// browser instead of printing it. Nothing is sent anywhere.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const args = process.argv.slice(2);
const flag = (name) => {
  const at = args.indexOf(name);
  return at >= 0 ? args.splice(at, 1).length > 0 : false;
};
const open = flag('--open');
const at = args.indexOf('--base');
const base = at >= 0 ? args.splice(at, 2)[1] : 'https://opensource.unisim.co.uk/invoices/';
const [file] = args;
if (!file || !base) {
  console.error('Usage: node scripts/draft-link.mjs <draft.json | -> [--open] [--base <app address>]');
  process.exit(2);
}

let draft;
try {
  draft = JSON.parse(readFileSync(file === '-' ? 0 : file, 'utf8').replace(/^\uFEFF/, ''));
} catch (e) {
  console.error(`That draft could not be read: ${e.message}`);
  process.exit(1);
}
if (typeof draft?.kind !== 'string') {
  console.error('The draft needs a "kind": estimate, quote, proforma, invoice, credit-note or delivery-note.');
  process.exit(1);
}

const link = `${base}#draft=${gzipSync(JSON.stringify(draft), { level: 9 }).toString('base64url')}`;
if (link.length > 30_000) console.error(`Warning: this link is ${Math.round(link.length / 1000)} KB. Some browsers and chat apps cut links over 30 KB short.`);
if (!open) console.log(link);
else if (process.platform === 'darwin') execFileSync('open', [link]);
else if (process.platform === 'win32') execFileSync('rundll32', ['url.dll,FileProtocolHandler', link]);
else execFileSync('xdg-open', [link]);
