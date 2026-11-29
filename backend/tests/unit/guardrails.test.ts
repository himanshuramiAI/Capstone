import { describe, expect, it } from 'vitest';
import { GUARDRAILS, assignPriority, deriveGuardrails, type GuardrailState } from '@clearview/shared';

const state = (over: Partial<GuardrailState> = {}): GuardrailState => ({
  applied_marker_count: 0,
  legal_threat: false,
  deadline_status: 'OK',
  status: 'HITL_PENDING',
  ...over,
});

describe('guardrails are derived from case state', () => {
  it('a clean case has none', () => {
    expect(deriveGuardrails(state())).toEqual([]);
  });

  it('each condition raises exactly its guardrail', () => {
    expect(deriveGuardrails(state({ applied_marker_count: 1 }))).toEqual(['VULNERABLE_CUSTOMER']);
    expect(deriveGuardrails(state({ legal_threat: true }))).toEqual(['LEGAL_THREAT']);
    expect(deriveGuardrails(state({ deadline_status: 'ALERT' }))).toEqual(['FCA_DEADLINE_UNDER_48H']);
    expect(deriveGuardrails(state({ deadline_status: 'BREACHED' }))).toEqual(['FCA_DEADLINE_UNDER_48H']);
  });

  it('all three can be active together, in a fixed order', () => {
    expect(deriveGuardrails(state({ applied_marker_count: 2, legal_threat: true, deadline_status: 'ALERT' }))).toEqual([
      'VULNERABLE_CUSTOMER',
      'LEGAL_THREAT',
      'FCA_DEADLINE_UNDER_48H',
    ]);
  });

  it('is a pure function of state: the same state always gives the same result (no dismissal state)', () => {
    const s = state({ applied_marker_count: 1, legal_threat: true });
    expect(deriveGuardrails(s)).toEqual(deriveGuardrails({ ...s }));
    expect(deriveGuardrails.length).toBe(1);
    expect(GUARDRAILS).toHaveLength(3);
  });

  it('LEGAL_THREAT and FCA_DEADLINE_UNDER_48H clear once DISPATCHED; VULNERABLE_CUSTOMER stays (FR-034)', () => {
    const dispatched = state({ applied_marker_count: 1, legal_threat: true, deadline_status: 'ALERT', status: 'DISPATCHED' });
    expect(deriveGuardrails(dispatched)).toEqual(['VULNERABLE_CUSTOMER']);
  });

  it('nothing other than dispatch clears a guardrail (escalated, in review, approved all keep them)', () => {
    for (const status of ['ESCALATED', 'IN_REVIEW', 'HUMAN_APPROVED', 'HITL_PENDING', 'RETRIAGE_REQUESTED'] as const) {
      expect(deriveGuardrails(state({ legal_threat: true, deadline_status: 'ALERT', status }))).toEqual([
        'LEGAL_THREAT',
        'FCA_DEADLINE_UNDER_48H',
      ]);
    }
  });
});

describe('priority is never downgraded across steps (FR-008)', () => {
  const none = {
    issue_category: 'DUPLICATE_CHARGES_FEES' as const,
    vulnerability: false,
    deadline_under_48h: false,
    legal_threat: false,
    hardship_lockout: false,
    atm_cash_dispense_failure: false,
    redress_over_150: false,
    repeat_within_90d: false,
  };

  it('Triage P3, Evidence late vulnerability P1, Policy re-run without the trigger stays P1', () => {
    const triage = assignPriority(none);
    expect(triage.priority).toBe('P3');
    const evidence = assignPriority({ ...none, vulnerability: true, prior: triage.priority, prior_p1_triggers: triage.p1_triggers });
    expect(evidence.priority).toBe('P1');
    const policy = assignPriority({ ...none, prior: evidence.priority, prior_p1_triggers: evidence.p1_triggers });
    expect(policy.priority).toBe('P1');
    expect(policy.p1_triggers).toEqual(['VULNERABILITY']);
  });

  it('a late detection after Policy still upgrades to P1', () => {
    const policy = assignPriority({ ...none, redress_over_150: true });
    expect(policy.priority).toBe('P2');
    const late = assignPriority({ ...none, legal_threat: true, prior: policy.priority });
    expect(late.priority).toBe('P1');
    expect(assignPriority({ ...none, prior: late.priority }).priority).toBe('P1');
  });
});
