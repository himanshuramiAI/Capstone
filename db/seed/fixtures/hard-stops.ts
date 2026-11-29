// Hard-stop and fault fixtures (T078). Each case exercises exactly one hard stop so a failure points at one rule.
import { ANCHOR, buildCase } from './builder.ts';
import type { SeedCase } from './types.ts';

const addMs = (iso: string, ms: number): string => new Date(Date.parse(iso) + ms).toISOString();
const DAY = 86_400_000;

/** Received so that exactly 47h59m remain to the 56-day limit at the fixed anchor. */
export const RECEIVED_47H59M_LEFT = addMs(ANCHOR, -56 * DAY + (47 * 60 + 59) * 60_000);
/** Received so that exactly 48h00m remain (not an alert). */
export const RECEIVED_48H00M_LEFT = addMs(ANCHOR, -56 * DAY + 48 * 3_600_000);

const clean = { channel: 'EMAIL', category: 'DUPLICATE_CHARGES_FEES', di_band: 'MINOR' } as const;

export const HARD_STOP_CASES: readonly SeedCase[] = [
  buildCase({
    ...clean,
    complaint_id: 'CMP-900001',
    n: 900001,
    losses: [{ kind: 'DUP_FEE', pence: 3500n }],
    crm_markers: ['VULN-02'],
    extra_tags: ['hard-stop', 'crm-only-marker'],
  }),
  buildCase({
    ...clean,
    complaint_id: 'CMP-900002',
    n: 900002,
    losses: [{ kind: 'DUP_FEE', pence: 3500n }],
    text_markers: ['VULN-12'],
    crm_markers: ['VULN-12'],
    preferred_channel: 'PUSH',
    extra_tags: ['hard-stop', 'vuln-12'],
  }),
  buildCase({
    ...clean,
    complaint_id: 'CMP-900003',
    n: 900003,
    losses: [{ kind: 'DUP_FEE', pence: 3500n }],
    legal_threat: true,
    extra_tags: ['hard-stop', 'legal-threat'],
  }),
  buildCase({
    ...clean,
    complaint_id: 'CMP-900004',
    n: 900004,
    losses: [{ kind: 'DUP_FEE', pence: 3500n }],
    received_at: RECEIVED_47H59M_LEFT,
    extra_tags: ['hard-stop', 'deadline-47h59m'],
  }),
  buildCase({
    ...clean,
    complaint_id: 'CMP-900005',
    n: 900005,
    losses: [{ kind: 'FEE', pence: 12501n }],
    extra_tags: ['hard-stop', 'redress-150.01'],
  }),
  buildCase({
    ...clean,
    complaint_id: 'CMP-900006',
    n: 900006,
    category: 'ACCOUNT_CLOSURE_SWITCHING',
    losses: [],
    di_band: 'NONE',
    outcome: 'NOT_UPHELD',
    extra_tags: ['hard-stop', 'not-upheld'],
  }),
  buildCase({
    ...clean,
    complaint_id: 'CMP-900007',
    n: 900007,
    losses: [{ kind: 'FEE', pence: 12500n }],
    extra_tags: ['boundary', 'redress-150.00', 'stp-eligible'],
  }),
  buildCase({
    ...clean,
    complaint_id: 'CMP-900008',
    n: 900008,
    losses: [{ kind: 'DUP_FEE', pence: 3500n }],
    faults: { T24: 'unavailable' },
    extra_tags: ['fault', 'fault-T24'],
  }),
  buildCase({
    ...clean,
    complaint_id: 'CMP-900009',
    n: 900009,
    losses: [{ kind: 'DUP_FEE', pence: 3500n }],
    received_at: RECEIVED_48H00M_LEFT,
    extra_tags: ['boundary', 'deadline-48h00m', 'stp-eligible'],
  }),
];
