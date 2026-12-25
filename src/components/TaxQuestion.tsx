import { companyRate } from '../lib/business';
import { countryName } from '../lib/countries';
import { formatRate } from '@unisim/doc';
import { OVERSEAS_RULE_URL, type OverseasAnswer } from '../lib/overseas';
import type { Company } from '../lib/types';
import { btnGhost } from './ui';

const SUPPLY: Record<OverseasAnswer['supply'], string> = {
  goods: 'Goods sent there',
  'service-business': 'A service to a business',
  'service-consumer': 'A service to a private person',
};

/**
 * Between mainland France and an overseas department the VAT depends on what
 * is sold (lib/overseas.ts): asked, never guessed. The answer sets the tax
 * and every line's rate; the cross puts the question away and changes nothing.
 */
export default function TaxQuestion({
  question,
  company,
  onAnswer,
  onChecked,
}: {
  question: { place: string; ours: string; answers: OverseasAnswer[] };
  company: Company;
  onAnswer: (answer: OverseasAnswer) => void;
  onChecked: () => void;
}) {
  const there = question.place === 'FR' ? 'mainland France' : countryName(question.place);
  const here = question.ours === 'FR' ? 'mainland France' : countryName(question.ours);
  const says = (a: OverseasAnswer) => (a.mode === 'standard' ? `VAT ${formatRate(typeof a.rate === 'number' ? a.rate : companyRate(company), 'en')}%` : 'no VAT');
  const { answers } = question;
  return (
    <div role="note" className="flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100">
      <div className="min-w-0 flex-1 space-y-3">
        <p>
          <strong>Check the VAT: this goes from {here} to {there}.</strong>{' '}
          {answers.length ? 'French VAT depends on what you are selling. Pick one to set the tax on every line.' : 'French VAT does not follow the usual rules here. Set the tax yourself, and check it with your accountant.'}
        </p>
        {answers.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {answers.map((a) => (
              <button key={a.supply} type="button" className={btnGhost} onClick={() => onAnswer(a)}>
                {SUPPLY[a.supply]}: {says(a)}
              </button>
            ))}
          </div>
        )}
        <p className="text-xs">
          {answers.length > 0 && 'Reduced rates, and services with a rule of their own such as transport or work on a building, need setting by hand. '}
          {answers.length === 2 && 'For a service to a private person there, check with your accountant. '}
          <a className="font-medium underline" href={OVERSEAS_RULE_URL} target="_blank" rel="noreferrer">
            The official rule (BOFiP, in French)
          </a>
        </p>
      </div>
      <button type="button" className="-m-1 shrink-0 rounded p-2 leading-none hover:bg-amber-100 dark:hover:bg-amber-900/40" aria-label="I have checked the VAT" title="I have checked the VAT" onClick={onChecked}>
        ✕
      </button>
    </div>
  );
}
