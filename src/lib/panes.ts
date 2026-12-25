import { msg } from '../i18n/tr';

/**
 * The document editor's three views, as tabs on every screen (James,
 * 2026-11-30: "On desktop copy the format of mobile to have tabs on document
 * editor. Have 'Live edit' as default and 'Classic editor' as the other tab
 * and 'PDF preview' which is ready to download / print / share").
 *
 * - Live edit: the page itself, edited where you click on it.
 * - Classic editor: the form's sections — beside the page on a wide screen,
 *   on their own on a phone.
 * - PDF preview: the PDF as it goes out, with Download, Print and Share.
 *
 * A double tap on a tab makes it the one documents open on (the suite rule),
 * and "Documents open on" in Tune this app is the same choice.
 */
export type Pane = 'live' | 'classic' | 'preview';

export const PANES: readonly { value: Pane; label: string }[] = [
  { value: 'live', label: msg('Live edit') },
  { value: 'classic', label: msg('Classic editor') },
  { value: 'preview', label: msg('PDF preview') },
];

export const PANE_IDS: readonly Pane[] = PANES.map((p) => p.value);

/** The Tune this app row and the double tap share this id. */
export const PANE_VIEW_ID = 'editor-pane';

/**
 * Where a document opens until the person picks otherwise: Live edit (James's
 * default). A phone keeps the Classic editor it opened on before the tabs:
 * the whole A4 page across 375 px is small to edit on.
 */
export const paneFallback = (): Pane => (typeof window === 'undefined' || window.matchMedia('(min-width: 1024px)').matches ? 'live' : 'classic');
