// Tune this app: the phone app's last tab, and the only place it has options
// (the suite rule). The account heads it, because signing in is offered here
// and at "Send to be signed", nowhere else. Then your business, the language,
// a backup file, and Reset to defaults. The credit is the app's one link out.

import { useRef, useState, type ReactNode } from 'react';
import { DeleteAccountDialog, LANGUAGE_LABELS, offeredLanguages, resetWelcome, SignInDialog, signOut, useLanguage, useRateApp, useResetAppDefaults, useUniversal, useUser } from '@unisim/sdk';
import { saveBlob } from '@unisim/media/save';
import { useActiveCompany } from '../components/activeCompany';
import { todayIso } from '../lib/numbering';
import type { Company } from '../lib/types';
import { ownCompanies, useAppStore } from '../stores/appStore';
import { useThemeStore, type ThemePref } from '../stores/themeStore';
import { rich, tr } from '../i18n/tr';
import { BusinessPage } from './Editor';

type Language = ReturnType<typeof offeredLanguages>[number];

/** The languages offered here and on the welcome card, so the two agree. */
export const APP_LANGUAGES: readonly Language[] = offeredLanguages();

export function TuneTab() {
  const { supabase } = useUniversal();
  const { user } = useUser();
  const signedIn = !!user && !(user as { is_anonymous?: boolean }).is_anonymous;
  const { companies, saveCompany, backupJson, restore, notice, dismissNotice } = useAppStore();
  const mine = ownCompanies(companies);
  const { active, setActive } = useActiveCompany();
  const themePref = useThemeStore((s) => s.pref);
  const setThemePref = useThemeStore((s) => s.setPref);
  const { language, setLanguage } = useLanguage();
  const rate = useRateApp();
  // Appearance goes back with the rest.
  const reset = useResetAppDefaults(undefined, useThemeStore);
  const [signIn, setSignIn] = useState(false);
  const [deleting, setDeleting] = useState(false);
  /** The business page: one of yours, or 'new'. */
  const [business, setBusiness] = useState<Company | 'new' | null>(null);
  const [said, setSaid] = useState('');
  const file = useRef<HTMLInputElement>(null);

  return (
    <div className="ub-tune">
      <Group title={tr('Account')}>
        {signedIn ? (
          <>
            <p className="ub-tune-line">
              {user?.email}
              <small>{tr('Your companies come from this account.')}</small>
            </p>
            <Row label={tr('Sign out')} onClick={() => void signOut(supabase)} />
            <Row label={tr('Delete my account')} danger onClick={() => setDeleting(true)} />
          </>
        ) : (
          <Row label={tr('Sign in')} note={tr('Brings in your companies from your account, and lets you send a document to be signed. Your documents stay on this phone.')} onClick={() => setSignIn(true)} />
        )}
      </Group>

      <Group title={tr('Your business')}>
        {mine.length === 0 && <Row label={tr('Add your business')} onClick={() => setBusiness('new')} />}
        {mine.map((c) => (
          <Row
            key={c.id}
            label={c.name}
            note={mine.length === 1 ? tr('Name, address, bank and tax, as printed on every document.') : c.id === active?.id ? tr('New documents come from this company') : undefined}
            onClick={() => setBusiness(c)}
          />
        ))}
      </Group>

      <Group title={tr('Appearance')}>
        <label className="ub-tune-select">
          <select aria-label={tr('Appearance')} value={themePref} onChange={(e) => setThemePref(e.target.value as ThemePref)}>
            <option value="light">{tr('Light')}</option>
            <option value="dark">{tr('Dark')}</option>
            <option value="system">{tr('Match the phone')}</option>
          </select>
          <Chevron down />
        </label>
      </Group>

      <Group title={tr('Language')}>
        <label className="ub-tune-select">
          <select aria-label={tr('Language')} value={language} onChange={(e) => setLanguage(e.target.value as Language)}>
            {APP_LANGUAGES.map((code) => (
              <option key={code} value={code}>
                {LANGUAGE_LABELS[code] ?? code}
              </option>
            ))}
          </select>
          <Chevron down />
        </label>
      </Group>

      <Group title={tr('Backup')}>
        <Row
          label={tr('Save a backup file')}
          note={tr('Your business, clients and documents in one file. A job’s papers are not in it yet.')}
          onClick={() => saveBlob(new Blob([backupJson()], { type: 'application/json' }), `universal-business-${todayIso()}.json`)}
        />
        <Row label={tr('Restore from a backup file')} onClick={() => file.current?.click()} />
        <input
          ref={file}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(e) => {
            const picked = e.target.files?.[0];
            e.target.value = '';
            if (picked) void picked.text().then(restore).catch(() => setSaid(tr('That file is not a backup of this app.')));
          }}
        />
      </Group>
      {(notice || said) && (
        <p className="ub-tune-said" role="status">
          <span>{said || notice}</span>
          <button
            type="button"
            aria-label={tr('Close')}
            onClick={() => {
              setSaid('');
              dismissNotice();
            }}
          >
            ✕
          </button>
        </p>
      )}

      {rate && (
        <Group title={tr('Help')}>
          <Row label={rate.label} onClick={() => window.location.assign(rate.href)} />
        </Group>
      )}

      <button
        type="button"
        className="ub-tune-reset"
        onClick={() => {
          reset();
          // The welcome card comes back once, on the next launch.
          resetWelcome();
          setSaid(tr('Back to the defaults'));
        }}
      >
        {tr('Reset to defaults')}
      </button>
      <p className="ub-tune-note">{tr('Puts the language back to the suite’s and shows the welcome card once more. Your business and documents are left exactly as they are.')}</p>

      <p className="ub-credit">
        {rich('Drawn up by {james} and {team}.', {
          james: (
            <a href="https://jamesmarkey.co.uk" target="_blank" rel="noreferrer">
              James Markey MBE
            </a>
          ),
          team: (
            <a href="https://www.unisim.co.uk" target="_blank" rel="noreferrer">
              {tr('the UNI·SIM team')}
            </a>
          ),
        })}
      </p>

      <SignInDialog open={signIn} onClose={() => setSignIn(false)} />
      <DeleteAccountDialog open={deleting} onClose={() => setDeleting(false)} email={user?.email ?? undefined} />
      {business && (
        <BusinessPage
          company={business === 'new' ? undefined : business}
          onBack={() => setBusiness(null)}
          onSaved={(c) => {
            void saveCompany(c);
            setBusiness(null);
          }}
          onUse={business !== 'new' && mine.length > 1 && business.id !== active?.id ? () => (setActive(business.id), setBusiness(null)) : undefined}
        />
      )}
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="ub-tune-group">
      <h2 className="ub-h2">{title}</h2>
      <div className="ub-tune-card">{children}</div>
    </section>
  );
}

function Row({ label, note, danger, onClick }: { label: string; note?: string; danger?: boolean; onClick: () => void }) {
  return (
    <button type="button" className="ub-tune-row" data-danger={danger || undefined} onClick={onClick}>
      <span>
        {label}
        {note && <small>{note}</small>}
      </span>
      <Chevron />
    </button>
  );
}

const Chevron = ({ down }: { down?: boolean }) => (
  <svg aria-hidden="true" viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d={down ? 'M3 4.5 6 7.5l3-3' : 'M4.5 3 7.5 6l-3 3'} />
  </svg>
);
