import { useEffect, useRef, useState } from 'react';
import { imageToJpeg } from '@unisim/doc';
import { useOrg, useProfile, useUniversal, useUser } from '@unisim/sdk';
import { SHARED_FIELDS } from '../lib/companyShare';
import { uid } from '../lib/convert';
import { companyFromOrg, HUB_BUSINESS_COLUMNS, hubFieldsDiffer, liveFields, type HubBusiness, type LiveField, type OrgDetails } from '../lib/fromOrg';
import type { Company, StoredImage } from '../lib/types';
import { dismissedOrgs, setOrgDismissed, useAppStore } from '../stores/appStore';
import { btnGhost } from './ui';
import { rich, tr } from '../i18n/tr';

export const HUB_DETAILS = 'https://app.unisim.co.uk/business-details';

/**
 * The hub's structured business details (platform 0354): address parts,
 * registered country, numbers, bank rows and accounts, footer choice. Read
 * with our own query because the SDK's useOrg() selects only 0318's columns.
 * Re-read whenever useOrg() hands over a fresh org (it re-reads when you come
 * back to the tab, so a hub edit lands without a reload). `ready` is false
 * until the first answer; an error (0354 not applied) answers null, and the
 * printed lines are used as before.
 */
export function useHubBusiness(org: OrgDetails | null): { hub: HubBusiness | null; ready: boolean } {
  const { supabase } = useUniversal();
  const [state, setState] = useState<{ id: string | null; hub: HubBusiness | null; ready: boolean }>({ id: null, hub: null, ready: false });
  useEffect(() => {
    if (!org) return;
    let live = true;
    void Promise.resolve(
      supabase
        .from('organisations')
        .select(HUB_BUSINESS_COLUMNS)
        .eq('id', org.id)
        .maybeSingle(),
    )
      .then(({ data, error }: { data: HubBusiness | null; error: unknown }) => live && setState({ id: org.id, hub: error ? null : data, ready: true }))
      .catch(() => live && setState({ id: org.id, hub: null, ready: true }));
    return () => {
      live = false;
    };
  }, [org, supabase]);
  const mine = !!org && state.id === org.id;
  return { hub: mine ? state.hub : null, ready: mine && state.ready };
}

/** The hub's logo as the JPEG the PDF embeds. Undefined if it cannot be read (an SVG some browsers will not decode, a host without CORS). */
async function logoFrom(url: string | null | undefined): Promise<StoredImage | undefined> {
  if (!url) return undefined;
  try {
    const res = await fetch(url, { mode: 'cors' });
    if (!res.ok) return undefined;
    const { jpeg, width, height } = await imageToJpeg(await res.blob(), 0.9, 1200);
    let binary = '';
    for (let i = 0; i < jpeg.length; i += 0x8000) binary += String.fromCharCode(...jpeg.subarray(i, i + 0x8000));
    return { dataUrl: `data:image/jpeg;base64,${btoa(binary)}`, width, height };
  } catch {
    return undefined;
  }
}

/**
 * The signed-in Universal ID company, and which of a stored company's fields
 * are live right now: only while signed in to the company it came from. Signed
 * out, it is an ordinary company you can edit.
 */
export function useLiveOrg(): { org: OrgDetails | null; liveFor: (c: Company) => Set<LiveField> } {
  const { org } = useOrg();
  const { user } = useUser();
  const live = user && org ? (org as OrgDetails) : null;
  const fields = live ? liveFields(live) : null;
  return {
    org: live,
    // A company from someone's link follows theirs, signed in or not, until they stop sharing it.
    liveFor: (c) => (c.sharedFrom && !c.sharedFrom.ended ? (SHARED_FIELDS as Set<LiveField>) : live && fields && c.orgId === live.id ? fields : new Set()),
  };
}

/**
 * Keeps the Universal ID company in Your companies, live (James, 2026-10-30:
 * "No need for the 'use your company' just silently create it in companies as
 * the default, and no need to click to sync, just keep it in sync with the
 * company"). Signed in to a company, it is created the first time and updated
 * whenever the hub's details differ — useOrg re-reads them when you come back
 * to the tab, so an edit on the hub lands without a reload. Renders nothing.
 *
 * Documents are untouched: each keeps the snapshot it was made with.
 */
export function OrgSync({ phone = false, hold = false }: { phone?: boolean; hold?: boolean } = {}) {
  const { org } = useLiveOrg();
  const { hub, ready } = useHubBusiness(org);
  const { profile } = useProfile();
  const { user } = useUser();
  // The rows of the account signed in, not the last one's.
  // The phone app (native/AccountCompanies.tsx) keeps one set of rows, signed
  // in or not, so there the scope is not the account's.
  const loaded = useAppStore((s) => s.loaded && !!user && (phone || s.scope === user.id));
  const companies = useAppStore((s) => s.companies);
  const syncCompany = useAppStore((s) => s.syncCompany);
  const mergeLiveCopies = useAppStore((s) => s.mergeLiveCopies);
  const foldCompany = useAppStore((s) => s.foldCompany);
  // Signed in, the online copy is read first: it may already hold this
  // company from another device, and making a second one here is how The
  // Manager Abroad came to be listed twice (James, 2026-11-03). 'signed-out'
  // here means the backup has not started yet, and 'waiting' that it is
  // waiting for the two-step code before it may read.
  // The phone has no online copy of its own: it reads the account's companies
  // once itself, and says `hold` until it has.
  const cloudWaiting = useAppStore((s) => s.cloud.status === 'loading' || s.cloud.status === 'signed-out' || s.cloud.status === 'waiting');
  const cloudBusy = phone ? hold : cloudWaiting;
  const busy = useRef(false);

  useEffect(() => {
    if (!loaded || !org || !ready || busy.current || cloudBusy) return;
    if (dismissedOrgs().includes(org.id)) return;
    if (companies.filter((c) => c.orgId === org.id).length > 1) {
      busy.current = true;
      void mergeLiveCopies(org.id).finally(() => (busy.current = false));
      return;
    }
    // On the phone, the one business typed there before signing in is the
    // account's company when it has its name: it is linked, not listed twice.
    const named = (c: Company) => [org.name, org.legal_name].some((n) => !!n?.trim() && n.trim().toLowerCase() === c.name.trim().toLowerCase());
    const typed = phone ? companies.filter((c) => !c.example && !c.orgId && !c.sharedFrom) : [];
    const twin = typed.length === 1 && named(typed[0]) ? typed[0] : undefined;
    const byOrg = companies.find((c) => c.orgId === org.id);
    if (byOrg && twin) {
      // The account's copy already had it: the typed one's documents move to it.
      busy.current = true;
      void foldCompany(twin.id, byOrg.id).finally(() => (busy.current = false));
      return;
    }
    const linked = byOrg ?? twin;
    const next = companyFromOrg(org, linked, profile?.display_name ?? '', uid, hub);
    const logoUrl = org.logo_url ?? undefined;
    const logoChanged = logoUrl !== linked?.orgLogoUrl;
    if (linked && !logoChanged && !hubFieldsDiffer(next, linked)) return;
    busy.current = true;
    void (async () => {
      try {
        // A new hub logo replaces this one; a hub with none (or one that will
        // not load) leaves what is here alone.
        const logo = logoChanged ? ((await logoFrom(logoUrl)) ?? linked?.logo) : linked?.logo;
        await syncCompany({ ...next, logo, orgLogoUrl: logoUrl });
      } finally {
        busy.current = false;
      }
    })();
  }, [loaded, org, hub, ready, companies, profile?.display_name, syncCompany, mergeLiveCopies, foldCompany, cloudBusy, phone]);

  return null;
}

/**
 * Shown in Your companies only after the live company was deleted: the way to
 * have it back. Nothing for a guest, or while it is there.
 */
export function OrgRestore() {
  const { org } = useLiveOrg();
  const { hub } = useHubBusiness(org);
  const companies = useAppStore((s) => s.companies);
  const syncCompany = useAppStore((s) => s.syncCompany);
  const { profile } = useProfile();
  const [, rerender] = useState(0);
  if (!org || companies.some((c) => c.orgId === org.id) || !dismissedOrgs().includes(org.id)) return null;
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-sky-200 bg-sky-50/70 px-4 py-3 text-sm text-slate-800 dark:border-sky-900/60 dark:bg-sky-950/30 dark:text-slate-200">
      <span className="min-w-0 flex-1">
        {rich('{span}, your Universal ID company, is not in your list.', { span: <span className="font-semibold">{org.name}</span> })}</span>
      <button
        type="button"
        className={btnGhost}
        onClick={async () => {
          setOrgDismissed(org.id, false);
          const logo = await logoFrom(org.logo_url);
          await syncCompany({ ...companyFromOrg(org, undefined, profile?.display_name ?? '', uid, hub), logo, orgLogoUrl: org.logo_url ?? undefined });
          rerender((n) => n + 1);
        }}
      >{tr('Add it back, kept in sync')}</button>
    </div>
  );
}
