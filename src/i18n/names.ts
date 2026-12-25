// Names the app says in many places: kinds of document, and what lists and
// picture boxes hold. Whole sentences per name, not a name dropped into one:
// "new", "this" and "a" change with it in most languages. Pure.

import { KIND_NAMES, type BusinessDocKind } from '../lib/types';
import { msg, tr } from './tr';

/** "Invoice", in the language on screen. The one on a PDF is the document's own (lib/pdf.ts). */
export const kindName = (kind: BusinessDocKind) => tr(KIND_NAMES[kind]);

export const NEW_KIND: Record<BusinessDocKind, string> = {
  quote: msg('New quote'),
  estimate: msg('New estimate'),
  proforma: msg('New proforma'),
  invoice: msg('New invoice'),
  'credit-note': msg('New credit note'),
  'delivery-note': msg('New delivery note'),
};

export const NONE_OF_KIND: Record<BusinessDocKind | 'all', string> = {
  all: msg('No documents yet.'),
  quote: msg('No quotes yet.'),
  estimate: msg('No estimates yet.'),
  proforma: msg('No proformas yet.'),
  invoice: msg('No invoices yet.'),
  'credit-note': msg('No credit notes yet.'),
  'delivery-note': msg('No delivery notes yet.'),
};

export type Noun = 'company' | 'client' | 'product';
export const NOUNS: Record<Noun, { one: string; many: string; add: string; none: string; move: string; select: string; remove: string }> = {
  company: {
    one: msg('company'),
    many: msg('companies'),
    add: msg('Add a company'),
    none: msg('No companies yet'),
    move: msg('Move this company'),
    select: msg('Select this company'),
    remove: msg('Delete this company? This cannot be undone.'),
  },
  client: {
    one: msg('client'),
    many: msg('clients'),
    add: msg('Add a client'),
    none: msg('No clients yet'),
    move: msg('Move this client'),
    select: msg('Select this client'),
    remove: msg('Delete this client? This cannot be undone.'),
  },
  product: {
    one: msg('product'),
    many: msg('products'),
    add: msg('Add a product'),
    none: msg('No products yet'),
    move: msg('Move this product'),
    select: msg('Select this product'),
    remove: msg('Delete this product? This cannot be undone.'),
  },
};

export const PICTURES: Record<'picture' | 'logo', { add: string; change: string; drop: string; choose: string }> = {
  picture: {
    add: msg('Add a picture, or drop one here'),
    change: msg('Change the picture, or drop one here'),
    drop: msg('Add or drop a picture'),
    choose: msg('Choose a picture'),
  },
  logo: {
    add: msg('Add a logo, or drop one here'),
    change: msg('Change the logo, or drop one here'),
    drop: msg('Add or drop a logo'),
    choose: msg('Choose a logo'),
  },
};
