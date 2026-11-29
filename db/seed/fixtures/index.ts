// Single fixture module (T054, T068, T105). No Prisma or pg import. The mock bank APIs read only from here, as pure
// functions of customer_id and account_id, so the seeded complaints and the mocks cannot drift apart.
import { GOLD_CASES, GOLD_PRECEDENTS } from './gold.ts';
import { HARD_STOP_CASES } from './hard-stops.ts';
import { BANK_HOLIDAYS_2026, ANCHOR } from './builder.ts';
import type {
  CamsCard,
  FscCustomer,
  SeedCase,
  T24Account,
  T24Transaction,
  VerintTranscript,
} from './types.ts';

export * from './types.ts';
export {
  ANCHOR,
  BANK_HOLIDAYS_2026,
  buildCase,
  customerIdFor,
  accountIdFor,
  intentFor,
  ruleFor,
  markerSnippet,
} from './builder.ts';
export type { CaseSpec, LossSpec } from './builder.ts';
export { GOLD_CASES, GOLD_PRECEDENTS } from './gold.ts';
export { HARD_STOP_CASES, RECEIVED_47H59M_LEFT, RECEIVED_48H00M_LEFT } from './hard-stops.ts';
export { REVIEWERS, reviewerFor, type ReviewerFixture } from './reviewers.ts';

let extra: readonly SeedCase[] = [];

/** The 300-case generator registers its cases here (T104/T105) so the mocks serve them too. */
export const registerGeneratedCases = (cases: readonly SeedCase[]): void => {
  extra = cases;
  index = undefined;
};

export const allCases = (): readonly SeedCase[] => [...GOLD_CASES, ...HARD_STOP_CASES, ...extra];

interface Index {
  byComplaint: Map<string, SeedCase>;
  byCustomer: Map<string, SeedCase[]>;
  byAccount: Map<string, SeedCase>;
  byTranscript: Map<string, SeedCase>;
}
let index: Index | undefined;

const build = (): Index => {
  const i: Index = {
    byComplaint: new Map(),
    byCustomer: new Map(),
    byAccount: new Map(),
    byTranscript: new Map(),
  };
  for (const c of allCases()) {
    i.byComplaint.set(c.complaint_id, c);
    i.byCustomer.set(c.customer.customer_id, [...(i.byCustomer.get(c.customer.customer_id) ?? []), c]);
    for (const a of c.accounts) i.byAccount.set(a.account_id, c);
    if (c.transcript) i.byTranscript.set(c.transcript.transcript_ref, c);
  }
  return i;
};
const idx = (): Index => (index ??= build());

export const caseByComplaintId = (id: string): SeedCase | undefined => idx().byComplaint.get(id);
/** The first (earliest registered) case of a customer. A repeat complaint shares its customer with an earlier case. */
export const caseByCustomerId = (id: string): SeedCase | undefined => idx().byCustomer.get(id)?.[0];
const casesOfCustomer = (id: string): readonly SeedCase[] => idx().byCustomer.get(id) ?? [];
export const caseByAccountId = (id: string): SeedCase | undefined => idx().byAccount.get(id);
export const caseByTranscriptRef = (ref: string): SeedCase | undefined => idx().byTranscript.get(ref);

export const t24Accounts = (customerId: string): T24Account[] =>
  casesOfCustomer(customerId).flatMap((c) => c.accounts);

export const WINDOW_DAYS = 90;

/** T24 serves only the 90 days up to `asOf`; an older request range is truncated and `window_limited` is true. */
export const t24Transactions = (
  accountId: string,
  from: string,
  to: string,
  asOf: string,
): { transactions: T24Transaction[]; window_limited: boolean } => {
  const owner = caseByAccountId(accountId);
  if (!owner) return { transactions: [], window_limited: false };
  const windowStart = Date.parse(asOf) - WINDOW_DAYS * 86_400_000;
  const lo = Date.parse(from);
  const hi = Date.parse(to);
  const window_limited = lo < windowStart;
  const effectiveLo = Math.max(lo, windowStart);
  const transactions = owner.transactions
    .filter((t) => t.account_id === accountId)
    .filter((t) => {
      const at = Date.parse(t.posted_at);
      return at >= effectiveLo && at <= hi;
    })
    .sort((a, b) => a.posted_at.localeCompare(b.posted_at) || a.txn_id.localeCompare(b.txn_id));
  return { transactions, window_limited };
};

export const camsCards = (customerId: string): CamsCard[] =>
  casesOfCustomer(customerId).flatMap((c) => c.cards);
export const fscCustomer = (customerId: string): FscCustomer | undefined => caseByCustomerId(customerId)?.crm;

export const verintTranscript = (ref?: string, customerId?: string): VerintTranscript | undefined => {
  if (ref) return idx().byTranscript.get(ref)?.transcript;
  return customerId ? casesOfCustomer(customerId).find((c) => c.transcript)?.transcript : undefined;
};

export const goldPrecedents = () => GOLD_PRECEDENTS;
export const fixedAnchor = ANCHOR;
export const bankHolidays = (): readonly string[] => BANK_HOLIDAYS_2026;
