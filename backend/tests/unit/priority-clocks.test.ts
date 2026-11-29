import { describe, expect, it } from 'vitest';
import {
  assignPriority,
  computeClocks,
  deadlineStatus,
  sentimentLabel,
  type PriorityInput,
} from '@clearview/shared';

const none: PriorityInput = {
  issue_category: 'DUPLICATE_CHARGES_FEES',
  vulnerability: false,
  deadline_under_48h: false,
  legal_threat: false,
  hardship_lockout: false,
  atm_cash_dispense_failure: false,
  redress_over_150: false,
  repeat_within_90d: false,
};

describe('sentiment_label banding (data-model Complaint.sentiment_label)', () => {
  it.each([
    [-1.0, 'NEGATIVE'],
    [-0.25, 'NEGATIVE'],
    [-0.24, 'NEUTRAL'],
    [0.0, 'NEUTRAL'],
    [0.24, 'NEUTRAL'],
    [0.25, 'POSITIVE'],
    [1.0, 'POSITIVE'],
  ] as const)('score %s is %s', (score, label) => {
    expect(sentimentLabel(score)).toBe(label);
  });

  it('rounds to two decimals before banding', () => {
    expect(sentimentLabel(-0.2499)).toBe('NEGATIVE'); // rounds to -0.25
    expect(sentimentLabel(-0.2449)).toBe('NEUTRAL'); // rounds to -0.24
    expect(sentimentLabel(0.2451)).toBe('POSITIVE'); // rounds to 0.25
    expect(sentimentLabel(0.2449)).toBe('NEUTRAL'); // rounds to 0.24
  });

  it('rejects out-of-range scores', () => {
    expect(() => sentimentLabel(1.01)).toThrow();
    expect(() => sentimentLabel(-1.01)).toThrow();
    expect(() => sentimentLabel(Number.NaN)).toThrow();
  });
});

describe('BR-01 priority', () => {
  it('defaults by category when nothing else fires', () => {
    expect(assignPriority(none).priority).toBe('P3');
    expect(assignPriority({ ...none, issue_category: 'MORTGAGE_LOAN_DISPUTE' }).priority).toBe('P3');
    expect(assignPriority({ ...none, issue_category: 'ACCOUNT_CLOSURE_SWITCHING' }).priority).toBe('P3');
    expect(assignPriority({ ...none, issue_category: 'DATA_PRIVACY' }).priority).toBe('P3');
    expect(assignPriority({ ...none, issue_category: 'UNAUTHORISED_TRANSACTION' }).priority).toBe('P2');
  });

  it('ATM and payment failures are P2 only for a cash dispense failure', () => {
    expect(assignPriority({ ...none, issue_category: 'ATM_PAYMENT_FAILURE' }).priority).toBe('P3');
    expect(
      assignPriority({ ...none, issue_category: 'ATM_PAYMENT_FAILURE', atm_cash_dispense_failure: true }).priority,
    ).toBe('P2');
  });

  it('redress above 150.00 and a repeat within 90 days are P2', () => {
    expect(assignPriority({ ...none, redress_over_150: true }).priority).toBe('P2');
    expect(assignPriority({ ...none, repeat_within_90d: true }).priority).toBe('P2');
  });

  it('a missing category defaults to P3', () => {
    expect(assignPriority({ ...none, issue_category: undefined }).priority).toBe('P3');
  });

  it.each([
    ['vulnerability', 'VULNERABILITY'],
    ['deadline_under_48h', 'DEADLINE_UNDER_48H'],
    ['legal_threat', 'LEGAL_THREAT'],
    ['hardship_lockout', 'HARDSHIP_LOCKOUT'],
  ] as const)('%s is a P1 trigger recorded as %s', (flag, trigger) => {
    const r = assignPriority({ ...none, [flag]: true });
    expect(r.priority).toBe('P1');
    expect(r.p1_triggers).toEqual([trigger]);
  });

  it('records every trigger that fired', () => {
    const r = assignPriority({ ...none, vulnerability: true, legal_threat: true, deadline_under_48h: true });
    expect(r.p1_triggers).toEqual(['VULNERABILITY', 'DEADLINE_UNDER_48H', 'LEGAL_THREAT']);
  });

  it('priority is never lowered across steps', () => {
    expect(assignPriority({ ...none, prior: 'P1' }).priority).toBe('P1');
    expect(assignPriority({ ...none, issue_category: 'UNAUTHORISED_TRANSACTION', prior: 'P1' }).priority).toBe('P1');
    expect(assignPriority({ ...none, prior: 'P2' }).priority).toBe('P2');
    expect(assignPriority({ ...none, prior: 'P3', redress_over_150: true }).priority).toBe('P2');
  });

  it('prior P1 triggers are kept even when the current step fires none', () => {
    const r = assignPriority({ ...none, prior: 'P1', prior_p1_triggers: ['VULNERABILITY'] });
    expect(r.p1_triggers).toEqual(['VULNERABILITY']);
  });
});

describe('BR-01 / BR-02 clocks', () => {
  const received = '2026-03-02T09:00:00Z'; // Monday

  it('sla_due_at is received_at + 4h, 24h or 72h of elapsed time', () => {
    expect(computeClocks(received, 'P1', []).sla_due_at.toISOString()).toBe('2026-03-02T13:00:00.000Z');
    expect(computeClocks(received, 'P2', []).sla_due_at.toISOString()).toBe('2026-03-03T09:00:00.000Z');
    expect(computeClocks(received, 'P3', []).sla_due_at.toISOString()).toBe('2026-03-05T09:00:00.000Z');
  });

  it('an upgrade recomputes sla_due_at from received_at, so it may already be overdue', () => {
    const before = computeClocks(received, 'P3', []).sla_due_at;
    const after = computeClocks(received, 'P1', []).sla_due_at;
    expect(after.getTime()).toBeLessThan(before.getTime());
    expect(after.getTime() - Date.parse(received)).toBe(4 * 3600_000);
  });

  it('src_due_at is the third business day at 17:30 Europe/London', () => {
    expect(computeClocks(received, 'P3', []).src_due_at.toISOString()).toBe('2026-03-05T17:30:00.000Z');
  });

  it('fca_final_response_due_at is received_at + 56 calendar days', () => {
    expect(computeClocks(received, 'P3', []).fca_final_response_due_at.toISOString()).toBe('2026-04-27T09:00:00.000Z');
  });
});

describe('BR-02 deadlineStatus boundary 47h59m vs 48h00m', () => {
  const due = '2026-04-27T09:00:00Z';
  const at = (remainingMs: number) => new Date(Date.parse(due) - remainingMs).toISOString();
  const H = 3600_000;

  it('well before the deadline is OK', () => {
    expect(deadlineStatus(due, at(30 * 24 * H))).toBe('OK');
  });
  it('exactly 48h00m remaining is OK', () => {
    expect(deadlineStatus(due, at(48 * H))).toBe('OK');
  });
  it('47h59m remaining is ALERT', () => {
    expect(deadlineStatus(due, at(48 * H - 60_000))).toBe('ALERT');
  });
  it('one millisecond remaining is ALERT', () => {
    expect(deadlineStatus(due, at(1))).toBe('ALERT');
  });
  it('zero remaining is BREACHED', () => {
    expect(deadlineStatus(due, at(0))).toBe('BREACHED');
  });
  it('past the deadline is BREACHED', () => {
    expect(deadlineStatus(due, at(-H))).toBe('BREACHED');
  });
});
