// T056: synthetic precedent set. 3 gold precedents verbatim from the knowledge base plus 197 generated records.
// Every record is synthetic (`synthetic: true`); the DB CHECK rejects anything else. Deterministic from CLEARVIEW-2026.
import { calculateRedress, formatPence, type DiBand, type DispRule, type IssueCategory, type Outcome } from '@clearview/shared';
import { createPrng } from './prng.ts';
import { GOLD_PRECEDENTS } from './fixtures/gold.ts';
import { intentFor, ruleFor } from './fixtures/builder.ts';

export interface PrecedentRecord {
  precedent_id: string;
  title: string;
  disp_rule: DispRule;
  issue_category: IssueCategory;
  outcome: Outcome;
  facts: string;
  direct_loss: string;
  di_band: DiBand;
  total_redress: string;
  vulnerability_markers: string[];
  synthetic: true;
  source_doc: string;
}

const CATEGORIES: readonly IssueCategory[] = [
  'DUPLICATE_CHARGES_FEES',
  'ATM_PAYMENT_FAILURE',
  'UNAUTHORISED_TRANSACTION',
  'MORTGAGE_LOAN_DISPUTE',
  'ACCOUNT_CLOSURE_SWITCHING',
  'DATA_PRIVACY',
];
const TITLE: Readonly<Record<IssueCategory, string>> = {
  DUPLICATE_CHARGES_FEES: 'Duplicate Fee',
  ATM_PAYMENT_FAILURE: 'ATM or Payment Failure',
  UNAUTHORISED_TRANSACTION: 'Unauthorised Transaction',
  MORTGAGE_LOAN_DISPUTE: 'Mortgage or Loan Dispute',
  ACCOUNT_CLOSURE_SWITCHING: 'Account Closure or Switching',
  DATA_PRIVACY: 'Data and Privacy',
};
const BANDS: readonly DiBand[] = ['NONE', 'MINOR', 'MODERATE', 'SEVERE'];
const MARKERS = ['VULN-01', 'VULN-05', 'VULN-06', 'VULN-09', 'VULN-12'] as const;

export const GENERATED_PRECEDENT_COUNT = 197;

export const generatedPrecedents = (): PrecedentRecord[] => {
  const rng = createPrng('CLEARVIEW-2026:precedents');
  const out: PrecedentRecord[] = [];
  for (let i = 0; i < GENERATED_PRECEDENT_COUNT; i += 1) {
    const category = CATEGORIES[i % CATEGORIES.length]!;
    const roll = rng.int(0, 9);
    const outcome: Outcome = roll < 7 ? 'UPHELD' : roll < 9 ? 'PARTIALLY_UPHELD' : 'NOT_UPHELD';
    const lossPence = outcome === 'NOT_UPHELD' ? 0n : BigInt(rng.int(500, 60000));
    const band: DiBand = outcome === 'NOT_UPHELD' ? 'NONE' : rng.pick(BANDS);
    const days = outcome === 'NOT_UPHELD' ? 0 : rng.pick([0, 0, 0, 14, 30]);
    const r = calculateRedress({ loss_items: [{ amount_pence: lossPence, reference: 'SYN' }], di_band: band, deprivation_days: days });
    const marker = rng.int(0, 9) === 0 ? [rng.pick(MARKERS)] : [];
    const year = 2023 + (i % 4);
    const id = `PREC-${year}-${String(2000 + i).padStart(4, '0')}`;
    out.push({
      precedent_id: id,
      title: `${TITLE[category]} (synthetic ${i + 1})`,
      disp_rule: ruleFor(category),
      issue_category: category,
      outcome,
      facts: `${intentFor(category, outcome)}. Direct loss GBP ${formatPence(r.direct_loss_pence)}, distress and inconvenience band ${band}, total GBP ${formatPence(r.total_pence)}.`,
      direct_loss: formatPence(r.direct_loss_pence),
      di_band: band,
      total_redress: formatPence(r.total_pence),
      vulnerability_markers: marker,
      synthetic: true,
      source_doc: 'context-studio/precedents/ (generated, synthetic)',
    });
  }
  return out;
};

export const goldPrecedentRecords = (): PrecedentRecord[] =>
  GOLD_PRECEDENTS.map((p) => ({
    precedent_id: p.precedent_id,
    title: p.title,
    disp_rule: p.disp_rule,
    issue_category: p.issue_category,
    outcome: p.outcome,
    facts: p.facts,
    direct_loss: p.direct_loss,
    di_band: p.di_band,
    total_redress: p.total_redress,
    vulnerability_markers: [...p.vulnerability_markers],
    synthetic: true as const,
    source_doc: 'context-studio/04_historical_precedents.md',
  }));

export const allPrecedents = (): PrecedentRecord[] => [...goldPrecedentRecords(), ...generatedPrecedents()];

/** Markdown for one precedent, as written to context-studio/precedents/<id>.md. */
export const precedentMarkdown = (p: PrecedentRecord): string =>
  [
    `# ${p.precedent_id}: ${p.title}`,
    '',
    '- **synthetic:** true',
    `- **disp_rule:** ${p.disp_rule}`,
    `- **issue_category:** ${p.issue_category}`,
    `- **outcome:** ${p.outcome}`,
    `- **direct_loss:** ${p.direct_loss}`,
    `- **di_band:** ${p.di_band}`,
    `- **total_redress:** ${p.total_redress}`,
    `- **vulnerability_markers:** ${p.vulnerability_markers.join(', ') || 'none'}`,
    '',
    p.facts,
    '',
  ].join('\n');
