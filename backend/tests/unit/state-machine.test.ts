import { describe, expect, it } from 'vitest';
import {
  ALLOWED_TRANSITIONS,
  CASE_STATUSES,
  IN_FLIGHT_STATUSES,
  TERMINAL_STATUSES,
  isTerminal,
  transition,
  type CaseStatus,
} from '@clearview/shared';

const ALLOWED: Array<[CaseStatus, CaseStatus]> = [
  ['RECEIVED', 'TRIAGED'],
  ['TRIAGED', 'EVIDENCED'],
  ['EVIDENCED', 'POLICY_ASSESSED'],
  ['POLICY_ASSESSED', 'DRAFTED'],
  ['DRAFTED', 'GATE_EVALUATED'],
  ['GATE_EVALUATED', 'STP_APPROVED'],
  ['STP_APPROVED', 'DISPATCHED'],
  ['GATE_EVALUATED', 'HITL_PENDING'],
  ['HITL_PENDING', 'IN_REVIEW'],
  ['IN_REVIEW', 'HITL_PENDING'],
  ['IN_REVIEW', 'HUMAN_APPROVED'],
  ['HUMAN_APPROVED', 'DISPATCHED'],
  ['IN_REVIEW', 'RETRIAGE_REQUESTED'],
  ['RETRIAGE_REQUESTED', 'TRIAGED'],
  ['IN_REVIEW', 'ESCALATED'],
  ['HITL_PENDING', 'ESCALATED'],
  ['HITL_PENDING', 'PIPELINE_FAILED'],
  // any pipeline state -> HITL_PENDING on agent failure
  ['RECEIVED', 'HITL_PENDING'],
  ['TRIAGED', 'HITL_PENDING'],
  ['EVIDENCED', 'HITL_PENDING'],
  ['POLICY_ASSESSED', 'HITL_PENDING'],
  ['DRAFTED', 'HITL_PENDING'],
  ['RETRIAGE_REQUESTED', 'HITL_PENDING'], // AGT-01 re-run fails
  // dispatch failure returns the case to HITL
  ['STP_APPROVED', 'HITL_PENDING'],
  ['HUMAN_APPROVED', 'HITL_PENDING'],
];

describe('case state machine', () => {
  it('has the 14 states from data-contracts', () => {
    expect(CASE_STATUSES).toHaveLength(14);
  });

  it.each(ALLOWED)('allows %s -> %s', (from, to) => {
    expect(transition(from, to)).toBe(to);
  });

  it('allows exactly the listed transitions and no others', () => {
    const listed = new Set(ALLOWED.map(([f, t]) => `${f}>${t}`));
    for (const from of CASE_STATUSES) {
      for (const to of CASE_STATUSES) {
        const key = `${from}>${to}`;
        if (listed.has(key)) {
          expect(ALLOWED_TRANSITIONS[from]).toContain(to);
        } else {
          expect(() => transition(from, to), key).toThrow();
          expect(ALLOWED_TRANSITIONS[from]).not.toContain(to);
        }
      }
    }
  });

  it('a refused transition throws and returns no new state', () => {
    let state: CaseStatus = 'RECEIVED';
    try {
      state = transition(state, 'DISPATCHED');
    } catch {
      // expected
    }
    expect(state).toBe('RECEIVED');
  });

  it('terminal states have no outgoing transitions', () => {
    for (const t of TERMINAL_STATUSES) {
      expect(isTerminal(t)).toBe(true);
      expect(ALLOWED_TRANSITIONS[t]).toHaveLength(0);
    }
    expect([...TERMINAL_STATUSES].sort()).toEqual(['DISPATCHED', 'ESCALATED', 'PIPELINE_FAILED']);
    expect(isTerminal('HITL_PENDING')).toBe(false);
  });

  it('in-flight states are RECEIVED..GATE_EVALUATED plus RETRIAGE_REQUESTED', () => {
    expect([...IN_FLIGHT_STATUSES].sort()).toEqual(
      ['DRAFTED', 'EVIDENCED', 'GATE_EVALUATED', 'POLICY_ASSESSED', 'RECEIVED', 'RETRIAGE_REQUESTED', 'TRIAGED'].sort(),
    );
  });
});
