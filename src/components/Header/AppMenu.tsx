import { useRef } from 'react';
import { AdvancedMenuItem } from '@unisim/sdk';
import { saveBlob } from '@unisim/media/save';
// Generated — `npm run credits` after any dependency change. Never edit it by
// hand: it is read off the installed tree.
import credits from '../../generated/credits.json';
import { agentBrief, agentList } from '../../lib/draft';
import { todayIso } from '../../lib/numbering';
import { useAppStore } from '../../stores/appStore';
import { useThemeStore } from '../../stores/themeStore';
import { useActiveCompany } from '../activeCompany';
import { saveSpreadsheet } from '../exportSheet';
import { cloudControls } from '../CloudBackup';
import { cloudMenu } from '../cloudText';
import { tr } from '../../i18n/tr';

// The rows of Tune this app ▸ Advanced: <UniversalAppsNavBar />'s `advanced`
// prop (SDK 0.308.0). ROWS ONLY. Until then they were the Advanced section of
// the actions pill, which held nothing else (James, 2026-12-16: Advanced and
// the knowledge base live in Tune). A row closes Tune once it has run; the
// Import row's file picker holds that close until the file is chosen.
//
// Everything is in Advanced (James, 2026-10-30): backing up and restoring is
// occasional, so it sits with About rather than up front; and the example is
// offered on the landing page while nothing is saved, not here.
//
// A spreadsheet export sits beside the backup (James, 2026-10-30): one sheet
// per list, to edit or to bring into another account. One Import takes both.

// About this app, at the foot of Tune this app (the navbar's `about`).
export const about = () => ({
  repo: 'https://github.com/universal-simulation-ltd/Universal_Invoices',
  subject: tr('Your companies, clients, catalogue and documents'),
  headline: tr('Other invoicing tools keep your customers and prices on their servers, behind a subscription.'),
  version: __APP_VERSION__,
  credits,
  noticesHref: 'https://github.com/universal-simulation-ltd/Universal_Invoices/blob/main/THIRD-PARTY-NOTICES.md',
});

export default function AppMenu() {
  const backupJson = useAppStore((s) => s.backupJson);
  const restore = useAppStore((s) => s.restore);
  const importSpreadsheet = useAppStore((s) => s.importSpreadsheet);
  const cloudRow = cloudMenu(useAppStore((s) => s.cloud));
  // The SDK rows are inline-styled, so they need the RESOLVED theme to match
  // a dark dropdown.
  const theme = useThemeStore((s) => s.effective);
  const notify = useAppStore((s) => s.notify);
  const { active } = useActiveCompany();
  const list = () => agentList(useAppStore.getState(), active);
  const appUrl = () => new URL(import.meta.env.BASE_URL, location.origin).href;
  const saveList = () => void saveBlob(new Blob([JSON.stringify(list(), null, 2)], { type: 'application/json' }), 'Universal Invoices list for an AI agent.json');
  const file = useRef<HTMLInputElement>(null);

  return (
    <>
        {cloudRow && (<AdvancedMenuItem
            theme={theme}
            icon={<span aria-hidden>☁</span>}
            label={cloudRow.label}
            info={cloudRow.info}
            onSelect={async () => {
              if (cloudRow.action === 'on') cloudControls.turnOn?.();
              else if (cloudRow.action === 'retry') cloudControls.syncNow?.();
              else if (window.confirm(tr('Turn off the online backup? The copy on your Universal ID is deleted; everything stays in this browser.'))) {
                await cloudControls.turnOff?.();
              }
            }}
          />)}
        <AdvancedMenuItem
          theme={theme}
          icon={<span aria-hidden>⤓</span>}
          label={tr('Export a backup')}
          info={tr('Everything, in one file: to keep, or to open on another device')}
          onSelect={() => void saveBlob(new Blob([backupJson()], { type: 'application/json' }), `Universal Invoices backup ${todayIso()}.json`)}
        />
        <AdvancedMenuItem
          theme={theme}
          icon={<span aria-hidden>▦</span>}
          label={tr('Export to a spreadsheet')}
          info={tr('Everything as .xlsx, a sheet per list: to edit, or to import into another account. Pictures stay out.')}
          onSelect={() => saveSpreadsheet()}
        />
        <AdvancedMenuItem
          theme={theme}
          icon={<span aria-hidden>⤒</span>}
          label={tr('Import…')}
          info={tr('A backup or a spreadsheet. Adds what is new and updates what changed; never deletes anything here')}
          onSelect={() => file.current?.click()}
        />
        <AdvancedMenuItem
          theme={theme}
          icon={<span aria-hidden>✎</span>}
          label={tr('Copy for AI agent')}
          info={tr('Names, codes and prices, and how to write a draft for you. Paste it to your AI agent. No bank details or addresses.')}
          onSelect={async () => {
            try {
              await navigator.clipboard.writeText(agentBrief(list(), appUrl()));
              notify(tr('Copied. Paste it to your AI agent, and it can write a draft for you as a link.'));
            } catch {
              saveList();
            }
          }}
        />
        {/* A phone has the clipboard; a file is for a computer. */}
        {window.matchMedia('(min-width: 768px)').matches && (<AdvancedMenuItem theme={theme} icon={<span aria-hidden>⤓</span>} label={tr('Save the AI agent list')} info={tr('The same names, codes and prices, as a .json file')} onSelect={() => saveList()} />)}
      <input
        ref={file}
        type="file"
        accept="application/json,.json,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          try {
            // A spreadsheet is a zip: "PK" first, whatever the file is called.
            const bytes = new Uint8Array(await f.arrayBuffer());
            if (bytes[0] === 0x50 && bytes[1] === 0x4b) await importSpreadsheet(bytes, (m) => window.confirm(m));
            else await restore(new TextDecoder().decode(bytes));
          } catch (err) {
            window.alert(err instanceof Error ? err.message : tr('That file could not be read.'));
          }
        }}
      />
    </>
  );
}
