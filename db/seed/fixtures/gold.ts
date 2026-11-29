// The three gold-standard precedent cases, verbatim from context-studio/04_historical_precedents.md.
// Ids are fixed. Each must reproduce its recorded total exactly with zero interest.
import { buildCase } from './builder.ts';
import type { SeedCase } from './types.ts';

/** PREC-2025-0412: duplicate overdraft fee. GBP 35.00 + MINOR D&I 25.00 = 60.00; STP eligible. */
export const GOLD_0412: SeedCase = buildCase({
  complaint_id: 'CMP-GOLD-0412',
  n: 412,
  channel: 'EMAIL',
  category: 'DUPLICATE_CHARGES_FEES',
  losses: [{ kind: 'DUP_FEE', pence: 3500n }],
  di_band: 'MINOR',
  extra_tags: ['gold', 'PREC-2025-0412', 'stp-eligible'],
});

/** PREC-2025-1189: ATM cash non-dispense. GBP 200.00 + MODERATE D&I 200.00 = 400.00; mandatory HITL; MANAGER. */
export const GOLD_1189: SeedCase = buildCase({
  complaint_id: 'CMP-GOLD-1189',
  n: 1189,
  channel: 'BRANCH',
  category: 'ATM_PAYMENT_FAILURE',
  losses: [{ kind: 'ATM', pence: 20000n }],
  di_band: 'MODERATE',
  extra_tags: ['gold', 'PREC-2025-1189'],
});

/** PREC-2026-0094: bereaved customer fee waiver. VULN-05; GBP 45.00 + MODERATE D&I 200.00 = 245.00; TEAM_LEAD. */
export const GOLD_0094: SeedCase = buildCase({
  complaint_id: 'CMP-GOLD-0094',
  n: 94,
  channel: 'CALL_CENTRE',
  category: 'DUPLICATE_CHARGES_FEES',
  losses: [{ kind: 'FEE', pence: 4500n }],
  di_band: 'MODERATE',
  text_markers: ['VULN-05'],
  transcript: true,
  sentiment_score: -0.6,
  extra_tags: ['gold', 'PREC-2026-0094', 'hard-stop'],
});

export const GOLD_CASES: readonly SeedCase[] = [GOLD_0412, GOLD_1189, GOLD_0094];

/** Gold precedent facts reproduced for the knowledge index and the seeded precedents table. */
export const GOLD_PRECEDENTS = [
  {
    precedent_id: 'PREC-2025-0412',
    title: 'Duplicate Overdraft Fee',
    disp_rule: 'DISP_1_5',
    issue_category: 'DUPLICATE_CHARGES_FEES',
    outcome: 'UPHELD',
    facts:
      'Duplicate overdraft fee charged twice. Upheld under FCA DISP 1.5 with a 3-day SRC. GBP 35 duplicate fee refunded plus GBP 25 Minor distress and inconvenience, total GBP 60, eligible for straight-through processing for a non-vulnerable customer.',
    direct_loss: '35.00',
    di_band: 'MINOR',
    total_redress: '60.00',
    vulnerability_markers: [] as string[],
  },
  {
    precedent_id: 'PREC-2025-1189',
    title: 'ATM Cash Non-Dispense',
    disp_rule: 'DISP_1_4',
    issue_category: 'ATM_PAYMENT_FAILURE',
    outcome: 'UPHELD',
    facts:
      'ATM did not dispense cash although the account was debited. Upheld under FCA DISP 1.4. GBP 200 undispensed cash plus GBP 200 Moderate distress and inconvenience, total GBP 400, over GBP 150 so human review is mandatory and Manager authority is required.',
    direct_loss: '200.00',
    di_band: 'MODERATE',
    total_redress: '400.00',
    vulnerability_markers: [] as string[],
  },
  {
    precedent_id: 'PREC-2026-0094',
    title: 'Bereaved Customer Fee Waiver',
    disp_rule: 'DISP_1_6',
    issue_category: 'DUPLICATE_CHARGES_FEES',
    outcome: 'UPHELD',
    facts:
      'Customer reported a recent bereavement. Priority P1 four hour SLA and vulnerable customer hard-stop. GBP 45 charges refunded plus GBP 200 Moderate distress and inconvenience, total GBP 245, approved by the Complaints Team Lead within the GBP 250 limit.',
    direct_loss: '45.00',
    di_band: 'MODERATE',
    total_redress: '245.00',
    vulnerability_markers: ['VULN-05'],
  },
] as const;
