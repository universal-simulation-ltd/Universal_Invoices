import { useEffect, useRef, useState, type ReactNode } from 'react';
import { formatAddress, type AddressParts } from '../lib/address';
import { planFill, type FillPlan } from '../lib/companiesHouse';
import { franceQuery, lookUpFrance, showSiret, spacer, type FranceProblem, type FrenchCompany } from '../lib/franceLookup';
import { checkVat } from '../lib/vies';
import { btnGhost } from './ui';
import { msg, tr } from '../i18n/tr';

// Look up outside the UK (James, 2026-12-31): France from the government's
// company search, the rest of the EU from VIES. The UK's is `CompanyLookup`
// (BusinessFields.tsx); `CompaniesView` picks one by the registered country.

/** One gap for both: a button pressed twice sends its second request a second later. */
const pace = spacer(1000);

const FR_PROBLEM: Record<FranceProblem, string> = {
  invalid: msg('That is not a SIREN or a SIRET. A SIREN has 9 digits and a SIRET has 14.'),
  short: msg('Type a SIREN or a SIRET, or at least 3 letters of the company name.'),
  not_found: msg('The French company register has no company with that number.'),
  no_name: msg('The French company register has no company by that name.'),
  unpublished: msg('This entry is not published: its owner asked for their details to be kept off the public register. Type the details in.'),
  unavailable: msg('The French company register can’t be reached right now. Try again later, or type the details in.'),
};

const panelCls = 'mt-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-300';

type Offer = readonly [key: string, label: string, value: string];

/** Things to take or leave, each with its own button. */
function Offers({ heading, items, onTake, children }: { heading: string; items: Offer[]; onTake: (key: string) => void; children?: ReactNode }) {
  if (!items.length) return null;
  return (
    <>
      <p className="mt-1">{heading}</p>
      <ul className="mt-1 space-y-2">
        {items.map(([key, label, value]) => (
          <li key={key} className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="min-w-0 flex-1 basis-48">
              <span className="font-semibold">{label}</span> {value}
            </span>
            <button type="button" className={`${btnGhost} u-btn--sm shrink-0`} aria-label={tr('Use this: {label}', { label })} onClick={() => onTake(key)}>{tr('Use this')}</button>
          </li>
        ))}
      </ul>
      {children}
    </>
  );
}

interface FrancePatch {
  number?: string;
  name?: string;
  parts?: AddressParts;
  vat?: string;
}

/** What is being asked, as one word: an answer to another question is no answer to this one. */
const askedFor = (number: string, name: string) => {
  const q = franceQuery(number, name);
  return 'problem' in q ? '' : q.kind === 'name' ? `name ${q.text.toLowerCase()}` : q.number;
};

/**
 * Look up, for a French company: by the SIREN or SIRET in the box, or by the
 * company name when the box is empty. A number fills the empty boxes at once;
 * a name gives a few companies to choose from first. The VAT number is worked
 * out from the SIREN, so it is only ever offered, never filled in.
 */
export function FranceLookup({ number, name, parts, vat, offerVat = true, onApply }: { number: string; name: string; parts: AddressParts; vat: string; offerVat?: boolean; onApply: (patch: FrancePatch) => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [choices, setChoices] = useState<{ asked: string; companies: FrenchCompany[]; total: number } | null>(null);
  const [found, setFound] = useState<{ company: FrenchCompany; plan: FillPlan; filled: string[]; siret?: string; vat?: string } | null>(null);
  // The answer is weighed against the form as it is when it arrives.
  const form = useRef({ number, name, parts, vat, onApply });
  useEffect(() => {
    form.current = { number, name, parts, vat, onApply };
  });
  const shown = found && number.replace(/\D/g, '').startsWith(found.company.siren) ? found : null;
  const offered = choices && choices.asked === askedFor(number, name) ? choices : null;

  function settle(company: FrenchCompany) {
    const f = form.current;
    const plan = planFill(f, { number: company.siret, name: company.name, status: '', parts: company.parts });
    const typed = f.number.replace(/\D/g, '');
    f.onApply({ ...(typed ? {} : { number: showSiret(company.siret) }), ...plan.fill });
    setChoices(null);
    setFound({
      company,
      plan,
      filled: [!typed && 'SIRET', plan.fill.name && tr('company name'), plan.fill.parts && tr('address')].filter((x): x is string => !!x),
      // A SIREN typed in the SIRET box: the head office's SIRET is offered.
      siret: typed && typed !== company.siret ? company.siret : undefined,
      vat: offerVat && f.vat.replace(/[\s.]/g, '').toUpperCase() !== company.vat ? company.vat : undefined,
    });
  }

  async function look() {
    setProblem(null);
    setFound(null);
    setChoices(null);
    const query = franceQuery(number, name);
    if ('problem' in query) return setProblem(tr(FR_PROBLEM[query.problem]));
    const asked = askedFor(number, name);
    setBusy(true);
    await pace();
    const res = await lookUpFrance(query);
    setBusy(false);
    if (askedFor(form.current.number, form.current.name) !== asked) return;
    if (!res.ok) return setProblem(tr(FR_PROBLEM[res.reason]));
    if (query.kind === 'name') return setChoices({ asked, companies: res.companies, total: res.total });
    settle(res.companies[0]);
  }

  const take = (what: string) => {
    if (!shown) return;
    const { differs } = shown.plan;
    if (what === 'name') onApply({ name: differs.name });
    else if (what === 'parts') onApply({ parts: differs.parts });
    else if (what === 'siret' && shown.siret) onApply({ number: showSiret(shown.siret) });
    else if (what === 'vat') onApply({ vat: shown.vat });
    setFound({ ...shown, ...(what === 'siret' || what === 'vat' ? { [what]: undefined } : { plan: { ...shown.plan, differs: { ...differs, [what]: undefined } } }) });
  };

  const present = (items: (readonly [string, string, string | undefined | false])[]) => items.filter((i): i is Offer => !!i[2]);
  const differs = shown ? present([['name', tr('Company name'), shown.plan.differs.name], ['parts', tr('Address'), shown.plan.differs.parts && formatAddress(shown.plan.differs.parts, 'FR').join(', ')]]) : [];
  const extras = shown ? present([['siret', tr('SIRET (head office)'), shown.siret && showSiret(shown.siret)], ['vat', tr('VAT number, worked out from the SIREN'), shown.vat]]) : [];
  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={`${btnGhost} u-btn--sm shrink-0`} disabled={busy || !(number.trim() || name.trim())} onClick={() => void look()}>
          {busy ? tr('Looking up…') : tr('Look up')}
        </button>
        <span className="min-w-0 flex-1 text-xs text-slate-500 dark:text-slate-400">{tr('Fills the empty boxes from the French government’s company search. With no SIRET typed, it searches by the company name.')}</span>
      </div>
      <div aria-live="polite">
        {problem && !busy && <p className="mt-2 text-sm text-red-700 dark:text-red-400">{problem}</p>}
        {offered && !busy && (<div className={panelCls}>
            <p className="font-semibold text-slate-900 dark:text-slate-100">{tr('Which one is it?')}</p>
            <ul className="mt-1 space-y-2">
              {offered.companies.map((c) => (
                <li key={c.siren} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="min-w-0 flex-1 basis-48">
                    <span className="font-semibold">{c.name}</span> {[`SIREN ${c.siren}`, c.parts && `${c.parts.postcode} ${c.parts.town}`].filter(Boolean).join(', ')}
                  </span>
                  <button type="button" className={`${btnGhost} u-btn--sm shrink-0`} aria-label={tr('Use this: {label}', { label: c.name })} onClick={() => settle(c)}>{tr('Use this')}</button>
                </li>
              ))}
            </ul>
            {offered.total > offered.companies.length && <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{tr('These are the first of {total}. Add a word to the name, or type the SIREN, to narrow it down.', { total: offered.total })}</p>}
          </div>)}
        {shown && (<div className={panelCls}>
            <p className="font-semibold text-slate-900 dark:text-slate-100">{shown.company.name}</p>
            {!shown.company.active && <p className="mt-1 text-amber-800 dark:text-amber-300">{tr('The register lists this company as closed.')}</p>}
            {shown.filled.length > 0 && <p className="mt-1">{tr('Filled in: {filled}. Check it, then save.', { filled: shown.filled.join(', ') })}</p>}
            {shown.filled.length === 0 && differs.length === 0 && <p className="mt-1">{tr('Your details match the register.')}</p>}
            <Offers heading={tr('The register has something different:')} items={differs} onTake={take} />
            <Offers heading={tr('Also from the register, if you want it:')} items={extras} onTake={take}>
              {shown.vat && <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{tr('Not every firm is registered for VAT: use the VAT number only if it is yours.')}</p>}
            </Offers>
          </div>)}
      </div>
    </div>
  );
}

const VAT_PROBLEM = {
  invalid: msg('That is not a VAT number of the registered country.'),
  unavailable: msg('VIES can’t be reached right now. Try again later.'),
};

/**
 * Check VAT number, for the rest of the EU: VIES says whether the number is
 * valid and, for most countries, whose it is. Germany and Spain give no name.
 * Shown only where `viesAvailable` says the route exists.
 */
export function VatCheck({ country, vat, name, onApply }: { country: string; vat: string; name: string; onApply: (patch: { name?: string }) => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [found, setFound] = useState<{ asked: string; valid: boolean; name: string; address: string; filled: boolean; differs: boolean } | null>(null);
  const form = useRef({ vat, name, onApply });
  useEffect(() => {
    form.current = { vat, name, onApply };
  });
  const shown = found?.asked === vat ? found : null;

  async function look() {
    setProblem(null);
    setFound(null);
    setBusy(true);
    await pace();
    const res = await checkVat(country, vat);
    setBusy(false);
    if (form.current.vat !== vat) return;
    if (!res.ok) return setProblem(tr(VAT_PROBLEM[res.reason]));
    const plan = res.name ? planFill({ name: form.current.name, parts: {} }, { number: '', name: res.name, status: '', parts: null }) : { fill: {}, differs: {} };
    if (plan.fill.name) form.current.onApply({ name: plan.fill.name });
    setFound({ asked: vat, valid: res.valid, name: res.name, address: res.address, filled: !!plan.fill.name, differs: !!plan.differs.name });
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={`${btnGhost} u-btn--sm shrink-0`} disabled={busy || !vat.trim()} onClick={() => void look()}>
          {busy ? tr('Checking…') : tr('Check VAT number')}
        </button>
        <span className="min-w-0 flex-1 text-xs text-slate-500 dark:text-slate-400">{tr('Asks VIES, the European Commission’s service, whether the VAT number is valid.')}</span>
      </div>
      <div aria-live="polite">
        {problem && !busy && <p className="mt-2 text-sm text-red-700 dark:text-red-400">{problem}</p>}
        {shown && (<div className={panelCls}>
            {!shown.valid && <p className="text-amber-800 dark:text-amber-300">{tr('VIES says this VAT number is not valid.')}</p>}
            {shown.valid && !shown.name && <p>{tr('VIES says this VAT number is valid. It gives no name for this country.')}</p>}
            {shown.valid && shown.name && (<>
                <p>{tr('VIES says this VAT number is valid, and whose it is:')}</p>
                <p className="mt-1 font-semibold text-slate-900 dark:text-slate-100">{shown.name}</p>
                {shown.address && <p>{shown.address}</p>}
                {shown.filled && <p className="mt-1">{tr('Filled in: {filled}. Check it, then save.', { filled: tr('company name') })}</p>}
                {shown.differs && (<Offers
                    heading={tr('The register has something different:')}
                    items={[['name', tr('Company name'), shown.name]]}
                    onTake={() => {
                      onApply({ name: shown.name });
                      setFound({ ...shown, differs: false });
                    }}
                  />)}
              </>)}
          </div>)}
      </div>
    </div>
  );
}
