import { formatBytes } from '../lib/cloud';
import type { CloudState } from '../stores/appStore';
import { locale, tr } from '../i18n/tr';

const time = (ms: number) => {
  const d = new Date(ms);
  const today = new Date().toDateString() === d.toDateString();
  return today ? d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString(locale(), { day: 'numeric', month: 'short' });
};
const ofLimit = (c: CloudState) => (c.bytes !== null && c.limit ? tr('{used} of {limit}', { used: formatBytes(c.bytes), limit: formatBytes(c.limit) }) : '');

/** The footer's sentence. Null: say the usual "stays in this browser". */
export function cloudFooter(c: CloudState): string | null {
  switch (c.status) {
    case 'saved':
      return c.at ? tr('Backed up to your Universal ID ({when}).', { when: time(c.at) }) : tr('Backed up to your Universal ID.');
    case 'saving':
    case 'loading':
      return tr('Backing up to your Universal ID…');
    case 'waiting':
      return tr('Online backup starts once your two-step code is entered.');
    case 'too-large':
      return tr('Online backup paused: {why}.', { why: ofLimit(c) || tr('over the limit') });
    case 'error':
      return tr('Online backup could not be reached. Your work is safe in this browser.');
    default:
      return null;
  }
}

/** The Advanced menu row: label, the line under it, and what choosing it does. */
export function cloudMenu(c: CloudState): { label: string; info: string; action: 'off' | 'on' | 'retry' } | null {
  switch (c.status) {
    case 'signed-out':
    case 'unavailable':
    case 'waiting':
      return null;
    case 'off':
      return { label: tr('Turn on online backup'), info: tr('Keep a copy on your Universal ID, for your other devices (up to {limit})', { limit: c.limit ? formatBytes(c.limit) : '10 MB' }), action: 'on' };
    case 'too-large':
      return {
        label: tr('Online backup paused'),
        info: tr('{size}. Remove pictures you don’t need, or ask about Enterprise for more room. Choose to try again', { size: ofLimit(c) }),
        action: 'retry',
      };
    case 'error':
      return { label: tr('Online backup: retry'), info: c.message ?? tr('It could not be reached'), action: 'retry' };
    default:
      return {
        label: tr('Online backup is on'),
        info: [c.at ? tr('Saved {when}', { when: time(c.at) }) : tr('Saving'), ofLimit(c), tr('choose to turn it off (deletes the online copy)')].filter(Boolean).join(' · '),
        action: 'off',
      };
  }
}
