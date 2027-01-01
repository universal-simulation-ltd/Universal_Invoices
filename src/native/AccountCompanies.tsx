// AccountCompanies.tsx: signed in, the phone takes its companies from the
// account (James, 2027-01-01: "Companies should sync from account").
//
// Two sources, in this order:
//   1. The account's online copy (the website's Your companies, lib/cloud.ts).
//      READ ONLY here, and companies only: the phone keeps no online copy of
//      its own, so nothing is uploaded, and a company deleted on the website
//      is not deleted here (a job on this phone may still be from it).
//   2. The Universal ID company, kept live from the Hub (OrgSync), once the
//      first read has finished, so the copy's linked company is the one it
//      updates instead of making a second.
//
// Asked when the app opens and each time it comes back to the front. Nothing
// is read while the session still owes its two-step code: a refused read is
// empty, which here only means "nothing to bring in yet".

import { useEffect, useRef, useState } from 'react';
import { useTwoStepDue, useUniversal, useUser } from '@unisim/sdk';
import { OrgSync } from '../components/OrgSync';
import { CLOUD_PRODUCT, CLOUD_TABLE, mergeCloud, unpack, type CloudPayload } from '../lib/cloud';
import type { Company } from '../lib/types';
import { useAppStore } from '../stores/appStore';

/** What the account's copy adds to, or updates in, this phone's companies. Pure. */
export function companiesFromAccount(local: Company[], copy: CloudPayload): Company[] {
  const none = { clients: [], products: [], folders: [], documents: [] };
  const merge = mergeCloud(
    { companies: local, ...none },
    [],
    { ...copy, ...none, deleted: copy.deleted.filter((t) => t.table === 'companies') },
  );
  return merge.write.companies;
}

export function AccountCompanies() {
  const { supabase } = useUniversal();
  const { user } = useUser();
  const uid = user && !(user as { is_anonymous?: boolean }).is_anonymous ? user.id : null;
  const loaded = useAppStore((s) => s.loaded);
  const applyCloud = useAppStore((s) => s.applyCloud);
  const twoStep = useTwoStepDue(supabase, uid);
  /** The account whose copy has been asked for once (whatever the answer). */
  const [asked, setAsked] = useState<string | null>(null);
  const running = useRef(false);
  /** The copy's `rev` last read, so an unchanged copy is not downloaded again. */
  const seen = useRef<{ uid: string; rev: unknown } | null>(null);

  useEffect(() => {
    if (!uid || !loaded || twoStep === 'checking') return;
    // The two-step code is still owed: the copy cannot be read yet (it is read
    // once the code is in), and the Hub company need not wait for it.
    if (twoStep === 'due') return setAsked(uid);
    let live = true;
    const ask = async () => {
      if (document.visibilityState !== 'visible' || running.current) return;
      running.current = true;
      try {
        const head = await supabase.from(CLOUD_TABLE).select('rev').eq('product', CLOUD_PRODUCT).maybeSingle();
        if (!live || head.error || !head.data) return;
        if (seen.current?.uid === uid && seen.current.rev === head.data.rev) return;
        const { data: row, error } = await supabase.from(CLOUD_TABLE).select('data, rev').eq('product', CLOUD_PRODUCT).maybeSingle();
        if (!live || error || !row?.data) return;
        const incoming = companiesFromAccount(useAppStore.getState().companies, unpack(row.data as string));
        if (incoming.length) {
          await applyCloud({
            write: { companies: incoming, clients: [], products: [], folders: [], documents: [] },
            remove: { companies: [], clients: [], products: [], folders: [], documents: [] },
            deleted: [],
            localAhead: false,
          });
        }
        seen.current = { uid, rev: row.rev };
      } catch {
        /* offline, or a copy from a newer version: the Hub company still comes */
      } finally {
        running.current = false;
        if (live) setAsked(uid);
      }
    };
    void ask();
    const again = () => void ask();
    document.addEventListener('visibilitychange', again);
    return () => {
      live = false;
      document.removeEventListener('visibilitychange', again);
    };
  }, [uid, loaded, twoStep, supabase, applyCloud]);

  if (!uid) return null;
  return <OrgSync phone hold={asked !== uid} />;
}
