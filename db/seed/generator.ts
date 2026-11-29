// T104: builds the 300-case suite (3 gold + 9 hard-stop + 288 generated) from explicit quotas, then a deterministic
// shuffle. Pure: the same call always returns identical JSON. All data is synthetic; names come from a seeded faker.
// Quotas follow process-studio/data-contracts.md §4 (fixture variety requirements). No money or confidence uses floats:
// amounts are integer pence drawn from the seeded PRNG.
import { Faker, en, en_GB } from '@faker-js/faker';
import {
  CHANNELS,
  ISSUE_CATEGORIES,
  MARKER_IDS,
  type Channel,
  type CustomerTier,
  type DiBand,
  type IssueCategory,
  type MarkerId,
  type Outcome,
} from '@clearview/shared';
import { ANCHOR, buildCase, type CaseSpec, type LossSpec } from './fixtures/builder.ts';
import { GOLD_CASES } from './fixtures/gold.ts';
import { HARD_STOP_CASES } from './fixtures/hard-stops.ts';
import type { FaultKind, SeedCase } from './fixtures/types.ts';
import { SEED_STRING, createPrng } from './prng.ts';

/** Category mix 84/66/54/45/30/21 and channel mix 102/66/63/42/27, in enum order (data-contracts §4). */
const CATEGORY_TARGET: Readonly<Record<IssueCategory, number>> = {
  DUPLICATE_CHARGES_FEES: 84,
  ATM_PAYMENT_FAILURE: 66,
  UNAUTHORISED_TRANSACTION: 54,
  MORTGAGE_LOAN_DISPUTE: 45,
  ACCOUNT_CLOSURE_SWITCHING: 30,
  DATA_PRIVACY: 21,
};
const CHANNEL_TARGET: Readonly<Record<Channel, number>> = {
  CALL_CENTRE: 102,
  BRANCH: 66,
  MOBILE_APP: 63,
  EMAIL: 42,
  SOCIAL_MEDIA: 27,
};

const DUP = 'DUPLICATE_CHARGES_FEES';
const ATM = 'ATM_PAYMENT_FAILURE';
const UNA = 'UNAUTHORISED_TRANSACTION';
const MORT = 'MORTGAGE_LOAN_DISPUTE';
const ACCT = 'ACCOUNT_CLOSURE_SWITCHING';
const DATA = 'DATA_PRIVACY';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const anchorMs = Date.parse(ANCHOR);
const ago = (ms: number): string => new Date(anchorMs - ms).toISOString();

const HIGH_RISK_MERCHANTS = ['MID-88412-CRYPTO', 'MID-99201-SUBTRAP', 'MID-77310-FXPRO'] as const;
const SUFFIXES = [
  'Please let me know what happens next.',
  'I would appreciate a reply as soon as you can.',
  'I have attached nothing further at this time.',
  'Thank you for looking into this.',
  'I can be reached on my usual contact details.',
] as const;

type TplSpec = Omit<CaseSpec, 'complaint_id' | 'n' | 'customer_n' | 'channel' | 'tier' | 'display_name'> & {
  channel?: Channel;
};
interface Tpl {
  spec: TplSpec;
}

const seedNumber = (s: string): number =>
  [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);

const counts = <T extends string>(items: readonly T[]): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const i of items) out[i] = (out[i] ?? 0) + 1;
  return out;
};

const build = (): SeedCase[] => {
  const rng = createPrng(SEED_STRING);
  const faker = new Faker({ locale: [en_GB, en] });
  faker.seed(seedNumber(SEED_STRING));

  const pence = (lo: number, hi: number): bigint => BigInt(rng.int(lo, hi));
  const recent = (): string => ago(rng.int(60, 25 * 24 * 60) * MINUTE);
  const cats = (m: Partial<Record<IssueCategory, number>>): IssueCategory[] =>
    (Object.entries(m) as Array<[IssueCategory, number]>).flatMap(([c, n]) =>
      Array<IssueCategory>(n).fill(c),
    );

  const lossesFor = (category: IssueCategory, p: bigint, merchant?: string): LossSpec[] => {
    switch (category) {
      case DUP:
        return [{ kind: rng.next() < 0.7 ? 'DUP_FEE' : 'FEE', pence: p }];
      case ATM:
        return [{ kind: 'ATM', pence: p }];
      case UNA:
        return [{ kind: 'CARD', pence: p, ...(merchant ? { merchant_id: merchant } : {}) }];
      case MORT:
      case ACCT:
        return [{ kind: 'FEE', pence: p }];
      default:
        return [];
    }
  };

  /** A plain, upheld, non-vulnerable case. Loss up to GBP 120 and band up to MINOR keeps it at or under GBP 150. */
  const base = (
    category: IssueCategory,
    o: { lo?: number; hi?: number; bands?: readonly DiBand[]; merchant?: string } = {},
  ): TplSpec => {
    const bands = o.bands ?? (['NONE', 'MINOR', 'MINOR'] as const);
    const paying = bands.filter((b) => b !== 'NONE');
    const di_band: DiBand =
      category === DATA ? (paying.length > 0 ? rng.pick(paying) : 'MINOR') : rng.pick(bands);
    const losses = lossesFor(category, pence(o.lo ?? 500, o.hi ?? 12000), o.merchant);
    const spec: TplSpec = { category, losses, di_band, received_at: recent(), extra_tags: ['generated'] };
    if (category === ATM && rng.next() < 0.4) spec.deprivation_days = rng.int(1, 12);
    if (rng.next() < 0.5) spec.text_suffix = rng.pick(SUFFIXES);
    return spec;
  };
  const tag = (s: TplSpec, ...t: string[]): TplSpec => ({
    ...s,
    extra_tags: [...(s.extra_tags ?? []), ...t],
  });

  const singles: Tpl[] = [];
  const pairs: Array<[Tpl, Tpl]> = [];
  const add = (s: TplSpec): void => void singles.push({ spec: s });

  // ---- Vulnerable: 39 generated + 3 fixed = 42; every marker at least twice; multi-marker; CRM-only markers.
  cats({ [DUP]: 9, [ATM]: 8, [UNA]: 7, [MORT]: 6, [ACCT]: 5, [DATA]: 4 }).forEach((category, k) => {
    const primary = MARKER_IDS[k % 13]!;
    const secondary = k < 12 ? MARKER_IDS[(k + 4) % 13]! : undefined;
    const text: MarkerId[] = [];
    const crm: MarkerId[] = [];
    const place = (m: MarkerId, crmOnly: boolean): void => {
      if (crmOnly) crm.push(m);
      else {
        text.push(m);
        if (k % 2 === 0) crm.push(m);
      }
    };
    place(primary, k % 3 === 0);
    if (secondary) place(secondary, k % 2 === 0);
    const all = [...text, ...crm];
    add(
      tag(
        {
          ...base(category, { lo: 1000, hi: 20000, bands: ['NONE', 'MINOR', 'MODERATE'] }),
          text_markers: text,
          crm_markers: crm,
          ...(all.includes('VULN-12') ? { preferred_channel: 'PUSH' } : {}),
        },
        'vulnerable',
        ...(text.length === 0 ? ['crm-only-marker'] : []),
      ),
    );
  });

  // ---- Legal threat: 16 (+1 fixed).
  cats({ [DUP]: 4, [ATM]: 3, [UNA]: 3, [MORT]: 3, [ACCT]: 2, [DATA]: 1 }).forEach((category) =>
    add(
      tag(
        {
          ...base(category, { lo: 1000, hi: 20000, bands: ['NONE', 'MINOR', 'MODERATE'] }),
          legal_threat: true,
        },
        'legal-threat',
      ),
    ),
  );

  // ---- Under 48 hours to the 56-day limit and not yet breached: 16 (+1 fixed). 1 minute to 46h59m remaining.
  cats({ [DUP]: 5, [MORT]: 4, [ACCT]: 3, [ATM]: 2, [UNA]: 2 }).forEach((category) => {
    const remainingMin = rng.int(0, 46) * 60 + rng.int(1, 59);
    add(tag({ ...base(category), received_at: ago(56 * DAY - remainingMin * MINUTE) }, 'deadline-alert'));
  });

  // ---- 90-day T24 window truncation: received 61 to 80 days ago. These are also past the 56-day limit (breached).
  for (let i = 0; i < 12; i += 1) {
    add(
      tag(
        { ...base(DUP), received_at: ago(rng.int(61, 80) * DAY + rng.int(0, 23) * HOUR) },
        'window-limited',
        'breached',
      ),
    );
  }

  // ---- High-risk merchants: 22 card disputes against the three flagged merchant ids.
  for (let i = 0; i < 22; i += 1) {
    add(
      tag(
        base(UNA, {
          lo: 2000,
          hi: 40000,
          bands: ['NONE', 'MINOR', 'MODERATE'],
          merchant: HIGH_RISK_MERCHANTS[i % 3]!,
        }),
        'high-risk-merchant-case',
      ),
    );
  }

  // ---- Source faults: 16 (12 single, 4 multi). Faults avoid vulnerable cases so a CRM fault never hides a flag.
  // A fault case without Verint carries no transcript, so the required sources (and the reduced completeness) are exact.
  const fault = (category: IssueCategory, faults: CaseSpec['faults'], cc = false): void =>
    add(
      tag(
        {
          ...base(category),
          faults,
          ...(cc ? { channel: 'CALL_CENTRE' as const, transcript: true } : { transcript: false }),
        },
        'fault',
      ),
    );
  const U: FaultKind = 'unavailable';
  const T: FaultKind = 'timeout';
  fault(DUP, { T24: U });
  fault(DUP, { T24: T });
  fault(MORT, { T24: U });
  fault(ATM, { CAMS: U });
  fault(ATM, { CAMS: T });
  fault(UNA, { CAMS: U });
  fault(MORT, { CRM: U });
  fault(ACCT, { CRM: U });
  fault(DATA, { CRM: T });
  fault(DUP, { VERINT: U }, true);
  fault(MORT, { VERINT: U }, true);
  fault(ACCT, { VERINT: T }, true);
  fault(DUP, { T24: U, CRM: U });
  fault(ATM, { CAMS: U, CRM: T });
  fault(UNA, { T24: U, CAMS: T });
  fault(ACCT, { CRM: U, VERINT: U }, true);

  // ---- Boundary redress totals: 50.00/50.01, 250.00/250.01, 1000.00/1000.01 (no interest).
  const exact = (category: IssueCategory, loss: bigint, di_band: DiBand, note: string): void =>
    add(
      tag(
        {
          category,
          losses: lossesFor(category, loss),
          di_band,
          received_at: recent(),
          extra_tags: ['generated'],
        },
        'boundary',
        note,
      ),
    );
  exact(DUP, 2500n, 'MINOR', 'redress-50.00');
  exact(DUP, 2501n, 'MINOR', 'redress-50.01');
  exact(ATM, 5000n, 'MODERATE', 'redress-250.00');
  exact(ATM, 5001n, 'MODERATE', 'redress-250.01');
  exact(MORT, 50000n, 'SEVERE', 'redress-1000.00');
  exact(MORT, 50001n, 'SEVERE', 'redress-1000.01');

  // ---- Not upheld (12) and partially upheld (6): never STP unless NC-3 is switched on.
  const outcomeCase = (category: IssueCategory, outcome: Outcome): void => {
    const b = base(category);
    add(
      tag(
        outcome === 'NOT_UPHELD'
          ? { ...b, outcome, di_band: 'NONE', ...(category === DATA ? { losses: [] } : {}) }
          : { ...b, outcome, di_band: 'MINOR' },
        outcome === 'NOT_UPHELD' ? 'not-upheld' : 'partially-upheld',
      ),
    );
  };
  for (const c of cats({ [DUP]: 2, [MORT]: 3, [ACCT]: 3, [DATA]: 3, [UNA]: 1 })) outcomeCase(c, 'NOT_UPHELD');
  for (const c of cats({ [DUP]: 2, [ATM]: 2, [UNA]: 2 })) outcomeCase(c, 'PARTIALLY_UPHELD');

  // ---- Low triage confidence (G1): 8.
  for (const c of cats({ [DUP]: 3, [ATM]: 3, [MORT]: 2 }))
    add(tag({ ...base(c), low_confidence: true }, 'low-confidence'));

  // ---- Repeat complaints: 20 customers with two complaints inside 90 days. Both see the other as a prior complaint.
  for (const category of cats({ [DUP]: 6, [ATM]: 5, [UNA]: 3, [MORT]: 3, [ACCT]: 2, [DATA]: 1 })) {
    const first = tag(
      {
        ...base(category),
        received_at: ago(rng.int(10, 40) * DAY + rng.int(0, 20) * HOUR),
        repeat_of_customer_n: 1,
      },
      'repeat',
    );
    const second = tag(
      {
        ...base(category),
        received_at: ago(rng.int(1, 4) * DAY + rng.int(0, 20) * HOUR),
        repeat_of_customer_n: 1,
      },
      'repeat',
    );
    pairs.push([{ spec: first }, { spec: second }]);
  }

  // ---- Clean cases fill whatever each category still needs.
  const fixedCats = counts([...GOLD_CASES, ...HARD_STOP_CASES].map((c) => c.truth.issue_category));
  const used = counts([...singles, ...pairs.flat()].map((t) => t.spec.category));
  for (const category of ISSUE_CATEGORIES) {
    const need = CATEGORY_TARGET[category] - (fixedCats[category] ?? 0) - (used[category] ?? 0);
    if (need < 0) throw new Error(`category quota exceeded: ${category}`);
    for (let i = 0; i < need; i += 1) add(tag(base(category), 'clean'));
  }

  // ---- Deterministic shuffle of whole units (a repeat pair stays together), then ids in order.
  const units: Tpl[][] = [...singles.map((t) => [t]), ...pairs];
  const ordered = rng.shuffle(units).flat();
  const pairIndex = new Map<Tpl, Tpl>();
  for (const [a, b] of pairs) pairIndex.set(b, a);

  // ---- Channel mix: forced call-centre cases first, then a shuffled pool for the rest.
  const fixedCh = counts([...GOLD_CASES, ...HARD_STOP_CASES].map((c) => c.channel));
  const forced = ordered.filter((t) => t.spec.channel !== undefined);
  const pool: Channel[] = [];
  for (const ch of CHANNELS) {
    const forcedN = forced.filter((t) => t.spec.channel === ch).length;
    const n = CHANNEL_TARGET[ch] - (fixedCh[ch] ?? 0) - forcedN;
    if (n < 0) throw new Error(`channel quota exceeded: ${ch}`);
    pool.push(...Array<Channel>(n).fill(ch));
  }
  const shuffled = rng.shuffle(pool);
  let next = 0;

  const TIERS: readonly CustomerTier[] = ['STANDARD', 'PREMIER', 'WEALTH', 'SME'];
  const out: SeedCase[] = [];
  const built = new Map<Tpl, { n: number; name: string; tier: CustomerTier }>();
  ordered.forEach((t, i) => {
    const n = 100001 + i;
    const channel = t.spec.channel ?? shuffled[next++]!;
    const partner = pairIndex.get(t);
    const prior = partner ? built.get(partner) : undefined;
    const roll = rng.int(0, 99);
    const tier: CustomerTier =
      prior?.tier ?? (roll < 55 ? TIERS[0]! : roll < 75 ? TIERS[1]! : roll < 85 ? TIERS[2]! : TIERS[3]!);
    const name = prior?.name ?? faker.person.fullName();
    built.set(t, { n, name, tier });
    const transcript = t.spec.transcript ?? (channel === 'CALL_CENTRE' ? rng.next() < 0.7 : undefined);
    out.push(
      buildCase({
        ...t.spec,
        complaint_id: `CMP-${n}`,
        n,
        ...(prior ? { customer_n: prior.n } : {}),
        channel,
        tier,
        display_name: name,
        ...(transcript !== undefined ? { transcript } : {}),
      }),
    );
  });
  return out;
};

/** The 288 generated cases. Gold and hard-stop cases are separate fixtures; together they make the 300-case suite. */
export const generateCases = (): readonly SeedCase[] => build();

/** The full 300-case suite: 3 gold, 9 hard-stop and 288 generated cases. */
export const fullSuite = (): readonly SeedCase[] => [...GOLD_CASES, ...HARD_STOP_CASES, ...generateCases()];
