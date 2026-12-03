// Shapes of the synthetic bank data (process-studio/data-contracts.md §4) and the per-case scripts.
// No Prisma or pg import: this module is shared by the seed, the mock bank APIs and the evaluation.
import type {
  Channel,
  CustomerTier,
  DiBand,
  DispRule,
  IssueCategory,
  MarkerId,
  Outcome,
  Source,
} from '@clearview/shared';

export type FaultKind = 'unavailable' | 'empty' | 'timeout';

export interface T24Account {
  account_id: string;
  customer_id: string;
  product: 'CURRENT_ACCOUNT' | 'SAVINGS' | 'MORTGAGE' | 'CREDIT_CARD';
  balance: string;
  currency: 'GBP';
  overdraft_limit: string;
  overdraft_status: 'NONE' | 'IN_OVERDRAFT' | 'OVER_LIMIT';
  opened_at: string;
}

export interface T24Transaction {
  txn_id: string;
  account_id: string;
  posted_at: string;
  amount: string;
  type: 'FEE' | 'CARD' | 'ATM' | 'TRANSFER' | 'INTEREST' | 'REFUND';
  description: string;
  fee_ledger_ref?: string;
}

export interface CamsCard {
  card_id: string;
  customer_id: string;
  status: string;
  authorisations: Array<{
    auth_id: string;
    merchant_id: string;
    merchant_name: string;
    amount: string;
    authorised_at: string;
    status: string;
  }>;
  atm_logs: Array<{
    log_id: string;
    atm_id: string;
    requested_amount: string;
    dispensed_amount: string;
    occurred_at: string;
    fault_code?: string;
  }>;
  chargebacks: Array<{
    chargeback_id: string;
    merchant_id: string;
    amount: string;
    status: string;
    opened_at: string;
  }>;
}

export interface FscCustomer {
  customer_id: string;
  kyc_tier: string;
  tier: CustomerTier;
  vulnerability_flags: MarkerId[];
  prior_cases: Array<{ case_id: string; received_at: string; issue_category: string; outcome: string }>;
  interaction_logs: Array<{ interaction_id: string; channel: string; occurred_at: string; summary: string }>;
  preferred_channel: string;
}

export interface VerintTranscript {
  transcript_ref: string;
  customer_id: string;
  call_started_at: string;
  duration_s: number;
  speech_to_text: string;
  asr_confidence: number;
  recording_ref: string;
}

/** What the synthetic model oracle will say for this case (used by tests and `npm run eval`). */
export interface ModelPlan {
  triage: {
    issue_category: IssueCategory;
    intent_summary: string;
    intent_confidence: string;
    sentiment_score: number;
    markers: Array<{ marker_id: MarkerId; confidence: string; evidence_snippet: string }>;
    possible_markers: Array<{ marker_id: MarkerId; confidence: string }>;
    vulnerability_screen_confidence: string;
    legal_threat: boolean;
    hardship_lockout: boolean;
  };
  evidence: {
    loss_refs: string[];
    deprived_of_funds: boolean;
    deprivation_days: number;
    high_risk_merchant_seen: boolean;
  };
  policy: {
    disp_rule: DispRule;
    outcome: Outcome;
    di_band: DiBand;
    rule_match_score: string;
  };
  draft: {
    subject: string;
    opening: string;
    outcome_statement: string;
    support_paragraph: string | null;
    closing: string;
  };
}

/** Held apart from application tables (schema ground_truth); never read by agents or the workbench. */
export interface GroundTruth {
  issue_category: IssueCategory;
  priority: 'P1' | 'P2' | 'P3';
  vulnerability_markers: MarkerId[];
  /** Subset of the markers present in the complaint text or transcript (what Triage can detect). */
  text_markers: MarkerId[];
  legal_threat: boolean;
  deadline_alert: boolean;
  expected_total_redress: string;
  expected_route: 'STP' | 'HITL';
  expected_required_authority: 'ANALYST' | 'TEAM_LEAD' | 'MANAGER' | 'INTERNAL_OMBUDSMAN';
  expected_outcome: Outcome;
}

export interface SeedCustomer {
  customer_id: string;
  tier: CustomerTier;
  display_name: string;
  kyc_tier: string;
  preferred_channel: string;
  crm_vulnerability_flags: MarkerId[];
  prior_complaint_ids: string[];
  account_ids: string[];
}

export interface SeedCase {
  complaint_id: string;
  customer: SeedCustomer;
  channel: Channel;
  received_at: string;
  raw_text: string;
  transcript_ref?: string;
  accounts: T24Account[];
  transactions: T24Transaction[];
  cards: CamsCard[];
  crm: FscCustomer;
  transcript?: VerintTranscript;
  faults: Partial<Record<Source, FaultKind>>;
  plan: ModelPlan;
  truth: GroundTruth;
  /** Free-text tags used by quota tests, such as `gold`, `hard-stop`, `window-limited`, `high-risk-merchant`. */
  tags: string[];
}
