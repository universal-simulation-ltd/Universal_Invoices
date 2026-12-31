// Sign.tsx: getting a document signed, two ways.
//
// SignPage: the client signs on this phone's glass, in person. No account, and
// nothing leaves the phone. A quote becomes accepted; a delivery note becomes
// received.
//
// SendToSignPage: the client is somewhere else. Their link is emailed through
// Universal Signatures, which needs the sender signed in (the one place this
// app asks for an account).

import { useRef, useState } from 'react';
import { PhonePage, SignInDialog, useUniversal } from '@unisim/sdk';
import { pdfFileName } from '../lib/convert';
import { KIND_NAMES, type InvoiceDoc } from '../lib/types';
import { useAppStore } from '../stores/appStore';
import { locale, msg, tr } from '../i18n/tr';
import { totalOf } from './jobs';
import { SignPad, type SignPadHandle } from './SignPad';
import { sendToBeSigned, type SendFailure } from './signRequest';
import { stampSignature, withSignedCopy } from './signing';

export function SignPage({ doc, onBack, onView }: { doc: InvoiceDoc; onBack: () => void; onView: () => void }) {
  const { updateDocument, storeNow } = useAppStore();
  const pad = useRef<SignPadHandle>(null);
  const [png, setPng] = useState<string | null>(null);
  const [name, setName] = useState(doc.client.contact?.name ?? '');
  const [busy, setBusy] = useState(false);
  const [nudge, setNudge] = useState(false);
  const delivery = doc.kind === 'delivery-note';

  const sign = async () => {
    if (!png) return setNudge(true);
    setBusy(true);
    try {
      const when = new Date().toLocaleString(locale(), { dateStyle: 'short', timeStyle: 'short' });
      const by = name.trim();
      const caption = by ? `${by}, ${when}` : when;
      const bytes = await stampSignature(doc, png, caption);
      updateDocument(withSignedCopy(doc, bytes, pdfFileName(doc), by ? { by } : {}));
      await storeNow(doc.id);
      onBack();
    } finally {
      setBusy(false);
    }
  };

  return (
    <PhonePage
      title={tr('Sign')}
      onBack={onBack}
      backLabel={tr('Back')}
      className="ub-page"
      bodyClassName="ub-form"
      actions={
        <button type="button" className="ub-link" onClick={onView}>
          {tr('Preview')}
        </button>
      }
      footer={
        <>
          {nudge && !png && <p className="ub-nudge">{tr('Draw a signature first.')}</p>}
          <button type="button" className="ub-btn ub-btn-wide" disabled={busy} onClick={() => void sign()}>
            {tr('Sign')}
          </button>
        </>
      }
    >
      <div className="ub-sign-head">
        <p>
          {tr(KIND_NAMES[doc.kind])} {doc.number}
        </p>
        {!delivery && <p className="ub-job-amount">{totalOf(doc)}</p>}
        <p className="ub-lede">{delivery ? tr('Signing confirms the delivery was received.') : tr('Signing accepts this offer.')}</p>
      </div>
      <label className="ub-field">
        <span>{tr('Name of the person signing')}</span>
        <input className="ub-input" value={name} autoComplete="off" autoCapitalize="words" onChange={(e) => setName(e.target.value)} />
      </label>
      <div className="ub-field">
        <span>{tr('Signature')}</span>
        <div className="ub-pad-wrap">
          <SignPad ref={pad} label={tr('Signature')} onChange={setPng} />
          {!png && <span className="ub-pad-hint">{tr('Sign here')}</span>}
        </div>
      </div>
      <div className="ub-adds">
        <button type="button" className="ub-add" onClick={() => pad.current?.clear()}>
          {tr('Clear')}
        </button>
      </div>
    </PhonePage>
  );
}

const NOT_SENT = msg('It could not be sent. Check the connection and try again.');
const FAILURES: Record<SendFailure, string> = {
  rate_limited: msg('You have sent as many as one day allows. Try again tomorrow.'),
  storage: NOT_SENT,
  create: NOT_SENT,
  email: NOT_SENT,
  prepare: NOT_SENT,
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function SendToSignPage({ doc, onBack }: { doc: InvoiceDoc; onBack: () => void }) {
  const { supabase, session, activeOrgId } = useUniversal();
  const { updateDocument } = useAppStore();
  const [to, setTo] = useState(doc.client.contact?.email ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signIn, setSignIn] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const user = session?.user && session.user.is_anonymous !== true ? session.user : null;
  const verified = !!user?.email_confirmed_at;
  const ready = EMAIL.test(to.trim());

  const send = async () => {
    if (!user?.email || !ready || busy) return;
    setBusy(true);
    setError(null);
    const address = to.trim();
    const result = await sendToBeSigned(supabase, { doc, to: address, sender: { id: user.id, email: user.email }, orgId: activeOrgId ?? null });
    setBusy(false);
    if (!result.ok) return setError(tr(FAILURES[result.why]));
    // The address is kept with the document, so it is there next time.
    const client = { ...doc.client, contact: { name: doc.client.contact?.name ?? '', role: doc.client.contact?.role ?? '', email: address } };
    updateDocument({ ...doc, client, signature: true, status: doc.status === 'draft' ? 'sent' : doc.status, signRequest: result.request });
    setSent(address);
  };

  return (
    <PhonePage
      title={tr('Send to be signed')}
      onBack={onBack}
      backLabel={tr('Back')}
      className="ub-page"
      bodyClassName="ub-form"
      footerOverKeyboard
      footer={
        sent ? null : !user ? (
          <button type="button" className="ub-btn ub-btn-wide" onClick={() => setSignIn(true)}>
            {tr('Sign in to send')}
          </button>
        ) : (
          <button type="button" className="ub-btn ub-btn-wide" disabled={!ready || !verified || busy} onClick={() => void send()}>
            {busy ? tr('Sending…') : tr('Send')}
          </button>
        )
      }
    >
      <div className="ub-sign-head">
        <p>
          {tr(KIND_NAMES[doc.kind])} {doc.number}
        </p>
        {doc.kind !== 'delivery-note' && <p className="ub-job-amount">{totalOf(doc)}</p>}
      </div>
      {sent ? (
        <p className="ub-lede" role="status">
          {tr('Sent to {email}. It shows as signed here once they have signed.', { email: sent })}
        </p>
      ) : (
        <>
          <p className="ub-lede">{tr('They get a link by email and sign in their browser. No account for them.')}</p>
          <label className="ub-field">
            <span>{tr('Their email')}</span>
            <input className="ub-input" type="email" inputMode="email" autoComplete="off" autoCapitalize="none" value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
          {!user && <p className="ub-lede">{tr('Sending needs your account, so they can see who it is from. Everything else in this app works without one.')}</p>}
          {user && !verified && <p className="ub-nudge">{tr('Confirm your own email address first, from the message we sent you.')}</p>}
          {error && (
            <p className="ub-nudge" role="alert">
              {error}
            </p>
          )}
        </>
      )}
      <SignInDialog open={signIn} onClose={() => setSignIn(false)} />
    </PhonePage>
  );
}
