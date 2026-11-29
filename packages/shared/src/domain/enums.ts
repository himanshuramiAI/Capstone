// Single source of enums and constants (data-contracts §1 and §3). Names are verbatim; do not rename.

export const CHANNELS = ['CALL_CENTRE', 'BRANCH', 'MOBILE_APP', 'EMAIL', 'SOCIAL_MEDIA'] as const;
export type Channel = (typeof CHANNELS)[number];

export const CUSTOMER_TIERS = ['STANDARD', 'PREMIER', 'WEALTH', 'SME'] as const;
export type CustomerTier = (typeof CUSTOMER_TIERS)[number];

export const ISSUE_CATEGORIES = [
  'DUPLICATE_CHARGES_FEES',
  'ATM_PAYMENT_FAILURE',
  'UNAUTHORISED_TRANSACTION',
  'MORTGAGE_LOAN_DISPUTE',
  'ACCOUNT_CLOSURE_SWITCHING',
  'DATA_PRIVACY',
] as const;
export type IssueCategory = (typeof ISSUE_CATEGORIES)[number];

export const PRIORITIES = ['P1', 'P2', 'P3'] as const;
export type Priority = (typeof PRIORITIES)[number];

export const SENTIMENTS = ['NEGATIVE', 'NEUTRAL', 'POSITIVE'] as const;
export type Sentiment = (typeof SENTIMENTS)[number];

export const SOURCES = ['T24', 'CAMS', 'CRM', 'VERINT'] as const;
export type Source = (typeof SOURCES)[number];

export const SOURCE_STATUSES = ['AVAILABLE', 'EMPTY', 'UNAVAILABLE', 'NOT_REQUIRED'] as const;
export type SourceStatus = (typeof SOURCE_STATUSES)[number];

export const DISP_RULES = ['DISP_1_4', 'DISP_1_5', 'DISP_1_6'] as const;
export type DispRule = (typeof DISP_RULES)[number];

export const OUTCOMES = ['UPHELD', 'PARTIALLY_UPHELD', 'NOT_UPHELD'] as const;
export type Outcome = (typeof OUTCOMES)[number];

export const DI_BANDS = ['NONE', 'MINOR', 'MODERATE', 'SEVERE'] as const;
export type DiBand = (typeof DI_BANDS)[number];
/** D&I band amounts in integer pence (BR-03). Only these four amounts are valid. */
export const DI_BAND_PENCE: Readonly<Record<DiBand, bigint>> = {
  NONE: 0n,
  MINOR: 2500n,
  MODERATE: 20000n,
  SEVERE: 50000n,
};

/** Ordered lowest to highest (BR-05). */
export const AUTHORITIES = ['ANALYST', 'TEAM_LEAD', 'MANAGER', 'INTERNAL_OMBUDSMAN'] as const;
export type Authority = (typeof AUTHORITIES)[number];
export const authorityLevel = (a: Authority): number => AUTHORITIES.indexOf(a);

export const APPROVAL_BASES = [
  'SYSTEM_STP_AUTO',
  'HUMAN_ANALYST',
  'HUMAN_TEAM_LEAD',
  'HUMAN_MANAGER',
  'HUMAN_INTERNAL_OMBUDSMAN',
] as const;
export type ApprovalBasis = (typeof APPROVAL_BASES)[number];

export const ROUTES = ['STP', 'HITL'] as const;
export type Route = (typeof ROUTES)[number];

export const LETTER_TYPES = ['SRC', 'FINAL_RESPONSE'] as const;
export type LetterType = (typeof LETTER_TYPES)[number];

export const MARKER_IDS = [
  'VULN-01',
  'VULN-02',
  'VULN-03',
  'VULN-04',
  'VULN-05',
  'VULN-06',
  'VULN-07',
  'VULN-08',
  'VULN-09',
  'VULN-10',
  'VULN-11',
  'VULN-12',
  'VULN-13',
] as const;
export type MarkerId = (typeof MARKER_IDS)[number];

export const FCA_DRIVERS = ['HEALTH', 'LIFE_EVENTS', 'RESILIENCE', 'CAPABILITY'] as const;
export type FcaDriver = (typeof FCA_DRIVERS)[number];

/** BR-07 marker to FCA FG21/1 driver map. */
export const MARKER_FCA_DRIVER: Readonly<Record<MarkerId, FcaDriver>> = {
  'VULN-01': 'HEALTH',
  'VULN-02': 'HEALTH',
  'VULN-03': 'HEALTH',
  'VULN-04': 'HEALTH',
  'VULN-05': 'LIFE_EVENTS',
  'VULN-06': 'LIFE_EVENTS',
  'VULN-07': 'LIFE_EVENTS',
  'VULN-08': 'LIFE_EVENTS',
  'VULN-09': 'RESILIENCE',
  'VULN-10': 'RESILIENCE',
  'VULN-11': 'CAPABILITY',
  'VULN-12': 'CAPABILITY',
  'VULN-13': 'CAPABILITY',
};

export const GATE_REASONS = [
  'LOW_CONFIDENCE',
  'REDRESS_OVER_150',
  'VULNERABILITY',
  'LEGAL_THREAT',
  'DEADLINE_ALERT',
  'NOT_UPHELD_REVIEW',
  'AGENT_FAILURE',
  'AUDIT_FAILURE',
  'DISPATCH_FAILED',
  'LETTER_COMPLIANCE_FAIL',
] as const;
export type GateReason = (typeof GATE_REASONS)[number];

export const CASE_STATUSES = [
  'RECEIVED',
  'TRIAGED',
  'EVIDENCED',
  'POLICY_ASSESSED',
  'DRAFTED',
  'GATE_EVALUATED',
  'STP_APPROVED',
  'HITL_PENDING',
  'IN_REVIEW',
  'HUMAN_APPROVED',
  'DISPATCHED',
  'RETRIAGE_REQUESTED',
  'ESCALATED',
  'PIPELINE_FAILED',
] as const;
export type CaseStatus = (typeof CASE_STATUSES)[number];

export const AUDIT_EVENT_TYPES = [
  'COMPLAINT_RECEIVED',
  'AGENT_STARTED',
  'AGENT_COMPLETED',
  'AGENT_FAILED',
  'PRIORITY_ASSIGNED',
  'PRIORITY_UPGRADED',
  'VULNERABILITY_DETECTED',
  'VULN_LATE_DETECTION',
  'LEGAL_THREAT_FLAGGED',
  'DEADLINE_ALERT_RAISED',
  'SOURCE_QUERIED',
  'REDRESS_CALCULATED',
  'GATE_EVALUATED',
  'STP_APPROVED',
  'HITL_QUEUED',
  'REVIEW_OPENED',
  'REDRESS_OVERRIDDEN',
  'LETTER_EDITED',
  'HUMAN_APPROVED',
  'RETRIAGE_REQUESTED',
  'ESCALATED',
  'DISPATCHED',
  'DISPATCH_FAILED',
  'NOTIFICATION_SENT',
] as const;
export type AuditEventType = (typeof AUDIT_EVENT_TYPES)[number];

export const REVIEW_STATUSES = ['PENDING', 'IN_REVIEW', 'APPROVED', 'ESCALATED', 'RETRIAGE_REQUESTED'] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

export const MARKER_SOURCES = ['TRIAGE', 'CRM', 'REVIEWER'] as const;
export type MarkerSource = (typeof MARKER_SOURCES)[number];

export const ACTOR_TYPES = ['AGENT', 'ORCHESTRATOR', 'SYSTEM', 'USER'] as const;
export type ActorType = (typeof ACTOR_TYPES)[number];

/** MCP-T01 allow-list (contracts/mcp-tools.md). */
export const QUERY_NAMES = [
  'PG_CUSTOMER_PROFILE',
  'PG_PRIOR_COMPLAINTS_90D',
  'PG_COMPLAINT_CASE',
  'PG_EVIDENCE_FOR_COMPLAINT',
  'PG_REVIEW_QUEUE',
  'T24_ACCOUNTS',
  'T24_TRANSACTIONS',
] as const;
export type QueryName = (typeof QUERY_NAMES)[number];

export const P1_TRIGGERS = ['VULNERABILITY', 'DEADLINE_UNDER_48H', 'LEGAL_THREAT', 'HARDSHIP_LOCKOUT'] as const;
export type P1Trigger = (typeof P1_TRIGGERS)[number];
