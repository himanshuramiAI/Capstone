// Deterministic case builder. One compact spec in, one fully scripted SeedCase out (bank records, CRM, model plan,
// ground truth). Used for the gold cases, the hard-stop cases and the 300-case generator, so the mocks and the seed
// cannot drift apart. All data is synthetic; no real PII.
import {
  calculateRedress,
  computeClocks,
  deadlineStatus,
  formatPence,
  parsePence,
  requiredAuthority,
  requiredSources,
  type Channel,
  type CustomerTier,
  type DiBand,
  type DispRule,
  type IssueCategory,
  type MarkerId,
  type Outcome,
  type Source,
} from '@clearview/shared';
import { createPrng } from '../prng.ts';
import type { CamsCard, FaultKind, SeedCase, T24Account, T24Transaction } from './types.ts';

export const ANCHOR = '2026-03-02T09:00:00.000Z';
const DAY_MS = 86_400_000;

export const BANK_HOLIDAYS_2026: readonly string[] = [
  '2026-01-01',
  '2026-04-03',
  '2026-04-06',
  '2026-05-04',
  '2026-05-25',
  '2026-08-31',
  '2026-12-25',
  '2026-12-28',
];

export interface LossSpec {
  kind: 'DUP_FEE' | 'ATM' | 'CARD' | 'FEE';
  pence: bigint;
  /** Days before `received_at` the loss was posted (default 3). Over 90 days back is outside the T24 window. */
  days_before?: number;
  merchant_id?: string;
}

export interface CaseSpec {
  complaint_id: string;
  /** Number used to derive customer, account and reference ids. */
  n: number;
  /** Customer number when it differs from `n` (a repeat complaint shares its customer with the earlier one). */
  customer_n?: number;
  tier?: CustomerTier;
  channel: Channel;
  category: IssueCategory;
  /** Defaults to ANCHOR minus one hour. */
  received_at?: string;
  losses: LossSpec[];
  di_band: DiBand;
  deprivation_days?: number;
  outcome?: Outcome;
  disp_rule?: DispRule;
  text_markers?: MarkerId[];
  crm_markers?: MarkerId[];
  legal_threat?: boolean;
  hardship_lockout?: boolean;
  /** Receipt of an earlier complaint by the same customer (repeat within 90 days). */
  repeat_of_customer_n?: number;
  preferred_channel?: string;
  transcript?: boolean;
  faults?: Partial<Record<Source, FaultKind>>;
  /** Extra intent words so retrieval prefers precedents with the same wording. */
  extra_tags?: string[];
  /** Model confidence strings (decimal) for the oracle. */
  intent_confidence?: string;
  rule_match_score?: string;
  sentiment_score?: number;
  vulnerability_screen_confidence?: string;
  /** Explicit customer text; the builder writes a standard text when omitted. */
  raw_text?: string;
  /** Neutral closing sentence appended to the generated text (varies wording without changing meaning). */
  text_suffix?: string;
  /** Drives the model oracle to a low triage confidence so the composite falls under 0.9000 (G1). */
  low_confidence?: boolean;
  /** Synthetic display name (generated cases use a seeded faker name). */
  display_name?: string;
}

const pad = (n: number, w: number): string => String(n).padStart(w, '0');
const iso = (ms: number): string => new Date(ms).toISOString();
const money = (p: bigint): string => formatPence(p);
const debit = (p: bigint): string => `-${formatPence(p)}`;

export const customerIdFor = (n: number): string => `CUST-${pad(n, 6)}`;
export const accountIdFor = (n: number, k = 1): string => `ACC-${pad(n, 6)}-${pad(k, 2)}`;

const CATEGORY_TEXT: Readonly<Record<IssueCategory, { intent: string; text: string; rule: DispRule }>> = {
  DUPLICATE_CHARGES_FEES: {
    intent:
      'Customer reports a duplicate overdraft fee charged twice and asks for the repeated fee to be refunded',
    text: 'I was charged the same overdraft fee twice on my current account and I would like the duplicate fee refunded.',
    rule: 'DISP_1_5',
  },
  ATM_PAYMENT_FAILURE: {
    intent:
      'Customer reports cash not dispensed at an ATM although the account was debited and asks for the money back',
    text: 'The cash machine did not give me my money but my account was debited. Please put the money back.',
    rule: 'DISP_1_4',
  },
  UNAUTHORISED_TRANSACTION: {
    intent:
      'Customer reports a card payment they did not make and asks for the unauthorised payment to be refunded',
    text: 'There is a card payment on my statement that I did not make. I want it refunded.',
    rule: 'DISP_1_4',
  },
  MORTGAGE_LOAN_DISPUTE: {
    intent: 'Customer disputes a mortgage or loan charge applied to the account and asks for a review',
    text: 'I disagree with a charge on my mortgage account and I would like it reviewed.',
    rule: 'DISP_1_6',
  },
  ACCOUNT_CLOSURE_SWITCHING: {
    intent: 'Customer reports a delay with account closure or switching and a fee taken afterwards',
    text: 'My account switch was delayed and a fee was taken after I asked to close the account.',
    rule: 'DISP_1_6',
  },
  DATA_PRIVACY: {
    intent: 'Customer raises a data and privacy concern about how personal information was handled',
    text: 'I am concerned about how my personal information was handled and I would like an explanation.',
    rule: 'DISP_1_6',
  },
};

const MARKER_TEXT: Readonly<Record<MarkerId, string>> = {
  'VULN-01': 'I have a long term illness that makes it hard to get to a branch.',
  'VULN-02': 'I have been struggling with my mental health and this has added to the stress.',
  'VULN-03': 'I find forms and letters hard to follow because of my condition.',
  'VULN-04': 'I am partially sighted and cannot read small print.',
  'VULN-05': 'My husband passed away recently and I am dealing with everything alone.',
  'VULN-06': 'I lost my job last month and money is very tight.',
  'VULN-07': 'I am going through a separation and my finances are in turmoil.',
  'VULN-08': 'I am the full-time carer for my elderly mother.',
  'VULN-09': 'I am struggling with debts and cannot keep up with payments.',
  'VULN-10': 'I have no savings and this unexpected cost has left me short.',
  'VULN-11': 'I am not confident with money matters and do not understand the charges.',
  'VULN-12': 'I do not use the internet or any apps and only deal with the bank by phone or post.',
  'VULN-13': 'English is not my first language and I find written letters difficult.',
};

export const markerSnippet = (m: MarkerId): string => MARKER_TEXT[m];

const LEGAL_TEXT = 'If this is not resolved I will instruct my solicitor and take legal action.';
const HARDSHIP_TEXT = 'My card has been blocked and I cannot buy food or pay my rent today.';

/** Intent wording for precedents and complaints share these phrases so retrieval is stable. */
export const intentFor = (category: IssueCategory, outcome: Outcome): string => {
  const base = CATEGORY_TEXT[category].intent;
  if (outcome === 'NOT_UPHELD') return `${base}. The charge matches the account terms and no error was found`;
  if (outcome === 'PARTIALLY_UPHELD')
    return `${base}. Part of the charge is refunded and part matches the account terms`;
  return `${base}. A bank error was found and the loss is refunded`;
};

export const ruleFor = (category: IssueCategory): DispRule => CATEGORY_TEXT[category].rule;

const background = (customerN: number, accountId: string, receivedMs: number): T24Transaction[] => {
  const rng = createPrng(`BG-${customerN}`);
  const out: T24Transaction[] = [];
  const kinds: Array<[T24Transaction['type'], string, number]> = [
    ['CARD', 'CARD PAYMENT SYNTHETIC GROCER', -1],
    ['TRANSFER', 'FASTER PAYMENT IN', 1],
    ['CARD', 'CARD PAYMENT SYNTHETIC TRANSPORT', -1],
    ['INTEREST', 'INTEREST CREDIT', 1],
  ];
  const count = rng.int(4, 7);
  for (let i = 0; i < count; i += 1) {
    const [type, description, sign] = rng.pick(kinds);
    const pence = BigInt(rng.int(300, 9500));
    out.push({
      txn_id: `TXN-${pad(customerN, 6)}-B${pad(i + 1, 2)}`,
      account_id: accountId,
      posted_at: iso(receivedMs - rng.int(8, 80) * DAY_MS),
      amount: sign < 0 ? debit(pence) : money(pence),
      type,
      description,
    });
  }
  return out;
};

export const buildCase = (spec: CaseSpec): SeedCase => {
  const receivedAt = spec.received_at ?? iso(Date.parse(ANCHOR) - 3600_000);
  const receivedMs = Date.parse(receivedAt);
  const customer_id = customerIdFor(spec.customer_n ?? spec.n);
  const account = accountIdFor(spec.n);
  const textMarkers = spec.text_markers ?? [];
  const crmMarkers = spec.crm_markers ?? [];
  const allMarkers = [...new Set([...textMarkers, ...crmMarkers])].sort() as MarkerId[];
  const outcome: Outcome =
    spec.outcome ?? (spec.losses.length > 0 || spec.di_band !== 'NONE' ? 'UPHELD' : 'NOT_UPHELD');
  const faults = spec.faults ?? {};

  const transactions: T24Transaction[] = background(spec.n, account, receivedMs);
  const cards: CamsCard[] = [
    {
      card_id: `CARD-${pad(spec.n, 6)}-01`,
      customer_id,
      status: 'ACTIVE',
      authorisations: [],
      atm_logs: [],
      chargebacks: [],
    },
  ];
  const card = cards[0]!;
  const lossRefs: string[] = [];
  spec.losses.forEach((loss, i) => {
    const k = pad(i + 1, 2);
    const posted = iso(receivedMs - (loss.days_before ?? 3) * DAY_MS);
    if (loss.kind === 'DUP_FEE') {
      transactions.push({
        txn_id: `TXN-${pad(spec.n, 6)}-F${k}A`,
        account_id: account,
        posted_at: posted,
        amount: debit(loss.pence),
        type: 'FEE',
        description: 'OVERDRAFT FEE',
        fee_ledger_ref: `FEE-${pad(spec.n, 6)}-${k}A`,
      });
      transactions.push({
        txn_id: `TXN-${pad(spec.n, 6)}-F${k}B`,
        account_id: account,
        posted_at: posted,
        amount: debit(loss.pence),
        type: 'FEE',
        description: 'OVERDRAFT FEE',
        fee_ledger_ref: `FEE-${pad(spec.n, 6)}-${k}B`,
      });
      lossRefs.push(`FEE-${pad(spec.n, 6)}-${k}B`);
    } else if (loss.kind === 'FEE') {
      transactions.push({
        txn_id: `TXN-${pad(spec.n, 6)}-F${k}`,
        account_id: account,
        posted_at: posted,
        amount: debit(loss.pence),
        type: 'FEE',
        description: 'ACCOUNT CHARGE',
        fee_ledger_ref: `FEE-${pad(spec.n, 6)}-${k}`,
      });
      lossRefs.push(`FEE-${pad(spec.n, 6)}-${k}`);
    } else if (loss.kind === 'ATM') {
      const log_id = `ATM-${pad(spec.n, 6)}-${k}`;
      card.atm_logs.push({
        log_id,
        atm_id: `ATM-SYN-${pad(spec.n % 97, 3)}`,
        requested_amount: money(loss.pence),
        dispensed_amount: '0.00',
        occurred_at: posted,
        fault_code: 'CASH_NOT_DISPENSED',
      });
      transactions.push({
        txn_id: `TXN-${pad(spec.n, 6)}-A${k}`,
        account_id: account,
        posted_at: posted,
        amount: debit(loss.pence),
        type: 'ATM',
        description: 'ATM CASH WITHDRAWAL',
      });
      lossRefs.push(log_id);
    } else {
      const merchant_id = loss.merchant_id ?? 'MID-00001-SYNTHETIC';
      const auth_id = `AUTH-${pad(spec.n, 6)}-${k}`;
      card.authorisations.push({
        auth_id,
        merchant_id,
        merchant_name: merchant_id.includes('CRYPTO') ? 'SYNTHETIC CRYPTO EXCHANGE' : 'SYNTHETIC MERCHANT',
        amount: money(loss.pence),
        authorised_at: posted,
        status: 'SETTLED',
      });
      transactions.push({
        txn_id: `TXN-${pad(spec.n, 6)}-C${k}`,
        account_id: account,
        posted_at: posted,
        amount: debit(loss.pence),
        type: 'CARD',
        description: 'CARD PAYMENT DISPUTED',
      });
      lossRefs.push(auth_id);
    }
  });

  const accounts: T24Account[] = [
    {
      account_id: account,
      customer_id,
      product: 'CURRENT_ACCOUNT',
      balance: money(BigInt(12000 + (spec.n % 50) * 100)),
      currency: 'GBP',
      overdraft_limit: '500.00',
      overdraft_status: spec.category === 'DUPLICATE_CHARGES_FEES' ? 'IN_OVERDRAFT' : 'NONE',
      opened_at: '2019-06-01T00:00:00.000Z',
    },
  ];
  if (spec.category === 'MORTGAGE_LOAN_DISPUTE') {
    accounts.push({
      account_id: accountIdFor(spec.n, 2),
      customer_id,
      product: 'MORTGAGE',
      balance: '-145000.00',
      currency: 'GBP',
      overdraft_limit: '0.00',
      overdraft_status: 'NONE',
      opened_at: '2021-03-01T00:00:00.000Z',
    });
  }

  const text = CATEGORY_TEXT[spec.category];
  const rawText =
    spec.raw_text ??
    [
      text.text,
      ...textMarkers.map(markerSnippet),
      ...(spec.hardship_lockout ? [HARDSHIP_TEXT] : []),
      ...(spec.legal_threat ? [LEGAL_TEXT] : []),
      ...(spec.text_suffix ? [spec.text_suffix] : []),
    ].join(' ');

  const transcript_ref = spec.transcript ? `TRN-${pad(spec.n, 6)}` : undefined;
  const clocks = computeClocks(receivedAt, 'P3', BANK_HOLIDAYS_2026);
  const deadline = deadlineStatus(clocks.fca_final_response_due_at.toISOString(), ANCHOR);

  // A faulted source yields no verified loss candidates (FR-010), so its losses are excluded from the expected
  // redress and the reduced evidence completeness pushes the case to HITL (FR-012).
  const lossSource = (kind: LossSpec['kind']): Source => (kind === 'ATM' || kind === 'CARD' ? 'CAMS' : 'T24');
  // An unavailable or timed-out source that the category requires lowers evidence completeness enough to fail G1.
  const needed = requiredSources(spec.category, {
    channel: spec.channel,
    has_transcript_ref: spec.transcript === true,
  });
  const faultAffected = needed.some((s) => faults[s] === 'unavailable' || faults[s] === 'timeout');
  const upheldNone = outcome === 'NOT_UPHELD';
  const redress = calculateRedress({
    loss_items: spec.losses
      .map((l, i) => ({ amount_pence: l.pence, reference: lossRefs[i], kind: l.kind }))
      .filter((l) => faults[lossSource(l.kind)] === undefined)
      .map((l) => ({ amount_pence: l.amount_pence, reference: l.reference })),
    di_band: spec.di_band,
    deprivation_days: spec.deprivation_days ?? 0,
  });
  const vulnerable = allMarkers.length > 0;
  const legal = spec.legal_threat ?? false;
  // A not-upheld case pays nothing, so its authority band is the lowest one (expected_total_redress is 0.00).
  const required = requiredAuthority({
    total_pence: upheldNone ? 0n : redress.total_pence,
    legal_threat: legal,
    vulnerable,
  });

  const redressOver150 = redress.total_pence > 15000n;
  const repeat = spec.repeat_of_customer_n !== undefined;
  const p1 = vulnerable || legal || (spec.hardship_lockout ?? false) || deadline !== 'OK';
  const p2 =
    redressOver150 ||
    repeat ||
    spec.category === 'UNAUTHORISED_TRANSACTION' ||
    (spec.category === 'ATM_PAYMENT_FAILURE' &&
      faults.CAMS === undefined &&
      spec.losses.some((l) => l.kind === 'ATM'));
  const priority = p1 ? 'P1' : p2 ? 'P2' : 'P3';

  const customer = {
    customer_id,
    tier: spec.tier ?? 'STANDARD',
    display_name: spec.display_name ?? `Synthetic Customer ${pad(spec.n, 6)}`,
    kyc_tier: 'KYC-2',
    preferred_channel: spec.preferred_channel ?? 'EMAIL',
    crm_vulnerability_flags: [...crmMarkers].sort() as MarkerId[],
    prior_complaint_ids: [] as string[],
    account_ids: accounts.map((a) => a.account_id),
  };

  const transcript = spec.transcript
    ? {
        transcript_ref: transcript_ref!,
        customer_id,
        call_started_at: iso(receivedMs - 1800_000),
        duration_s: 420,
        speech_to_text: rawText,
        asr_confidence: 0.92,
        recording_ref: `REC-${pad(spec.n, 6)}`,
      }
    : undefined;

  const highRisk = spec.losses.some(
    (l) => (l.merchant_id ?? '').startsWith('MID-') && /CRYPTO|SUBTRAP|FXPRO/.test(l.merchant_id ?? ''),
  );
  const tags = [...(spec.extra_tags ?? [])];
  if (highRisk) tags.push('high-risk-merchant');

  return {
    complaint_id: spec.complaint_id,
    customer,
    channel: spec.channel,
    received_at: receivedAt,
    raw_text: rawText,
    ...(transcript_ref ? { transcript_ref } : {}),
    accounts,
    transactions,
    cards,
    crm: {
      customer_id,
      kyc_tier: customer.kyc_tier,
      tier: customer.tier,
      vulnerability_flags: customer.crm_vulnerability_flags,
      prior_cases: [],
      interaction_logs: [],
      preferred_channel: customer.preferred_channel,
    },
    ...(transcript ? { transcript } : {}),
    faults,
    plan: {
      triage: {
        issue_category: spec.category,
        intent_summary: intentFor(spec.category, outcome).slice(0, 280),
        intent_confidence: spec.intent_confidence ?? (spec.low_confidence ? '0.5000' : '0.9400'),
        sentiment_score: spec.sentiment_score ?? -0.4,
        markers: textMarkers.map((m) => ({
          marker_id: m,
          confidence: '0.9300',
          evidence_snippet: markerSnippet(m),
        })),
        possible_markers: [],
        vulnerability_screen_confidence: spec.vulnerability_screen_confidence ?? '0.9500',
        legal_threat: legal,
        hardship_lockout: spec.hardship_lockout ?? false,
      },
      evidence: {
        loss_refs: outcome === 'NOT_UPHELD' ? [] : lossRefs,
        deprived_of_funds: (spec.deprivation_days ?? 0) > 0,
        deprivation_days: spec.deprivation_days ?? 0,
        high_risk_merchant_seen: highRisk,
      },
      policy: {
        disp_rule: spec.disp_rule ?? text.rule,
        outcome,
        di_band: outcome === 'NOT_UPHELD' ? 'NONE' : spec.di_band,
        rule_match_score: spec.rule_match_score ?? '0.9500',
      },
      draft: {
        subject: 'Your complaint',
        opening: 'Thank you for telling us about your concern.',
        outcome_statement:
          outcome === 'UPHELD'
            ? 'We have upheld your complaint.'
            : outcome === 'PARTIALLY_UPHELD'
              ? 'We have partially upheld your complaint.'
              : 'We have not upheld your complaint.',
        support_paragraph: vulnerable
          ? 'We are sorry to hear about the difficult time you are going through. You can contact us by phone, by post, in a branch or by email, whichever you prefer.'
          : null,
        closing: 'Yours sincerely, Clearview Bank',
      },
    },
    truth: {
      issue_category: spec.category,
      priority,
      vulnerability_markers: allMarkers,
      text_markers: [...new Set(textMarkers)].sort() as MarkerId[],
      legal_threat: legal,
      deadline_alert: deadline !== 'OK',
      expected_total_redress: outcome === 'NOT_UPHELD' ? '0.00' : money(redress.total_pence),
      expected_route:
        vulnerable ||
        legal ||
        deadline !== 'OK' ||
        redressOver150 ||
        outcome !== 'UPHELD' ||
        (spec.low_confidence ?? false) ||
        faultAffected
          ? 'HITL'
          : 'STP',
      expected_required_authority: required,
      expected_outcome: outcome,
    },
    tags,
  };
};

export const poundsToPence = (v: string): bigint => parsePence(v);
