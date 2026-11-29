// Case state machine: exactly the transitions in data-contracts §3 (plus the documented failure returns to HITL).
import type { CaseStatus } from './enums.ts';

export const ALLOWED_TRANSITIONS: Readonly<Record<CaseStatus, readonly CaseStatus[]>> = {
  RECEIVED: ['TRIAGED', 'HITL_PENDING'],
  TRIAGED: ['EVIDENCED', 'HITL_PENDING'],
  EVIDENCED: ['POLICY_ASSESSED', 'HITL_PENDING'],
  POLICY_ASSESSED: ['DRAFTED', 'HITL_PENDING'],
  DRAFTED: ['GATE_EVALUATED', 'HITL_PENDING'],
  GATE_EVALUATED: ['STP_APPROVED', 'HITL_PENDING'],
  STP_APPROVED: ['DISPATCHED', 'HITL_PENDING'], // HITL_PENDING on DISPATCH_FAILED
  HITL_PENDING: ['IN_REVIEW', 'ESCALATED', 'PIPELINE_FAILED'],
  IN_REVIEW: ['HITL_PENDING', 'HUMAN_APPROVED', 'RETRIAGE_REQUESTED', 'ESCALATED'],
  HUMAN_APPROVED: ['DISPATCHED', 'HITL_PENDING'], // HITL_PENDING on DISPATCH_FAILED
  RETRIAGE_REQUESTED: ['TRIAGED', 'HITL_PENDING'],
  DISPATCHED: [],
  ESCALATED: [],
  PIPELINE_FAILED: [],
};

export const TERMINAL_STATUSES: readonly CaseStatus[] = ['DISPATCHED', 'ESCALATED', 'PIPELINE_FAILED'];

/** KPI "in-flight": RECEIVED to GATE_EVALUATED plus RETRIAGE_REQUESTED. */
export const IN_FLIGHT_STATUSES: readonly CaseStatus[] = [
  'RECEIVED',
  'TRIAGED',
  'EVIDENCED',
  'POLICY_ASSESSED',
  'DRAFTED',
  'GATE_EVALUATED',
  'RETRIAGE_REQUESTED',
];

export const isTerminal = (s: CaseStatus): boolean => TERMINAL_STATUSES.includes(s);

/** Returns the new state, or throws and changes nothing. */
export const transition = (from: CaseStatus, to: CaseStatus): CaseStatus => {
  if (!ALLOWED_TRANSITIONS[from].includes(to)) {
    throw new Error(`illegal case transition ${from} -> ${to}`);
  }
  return to;
};
