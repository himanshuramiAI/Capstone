// T080: BR-10 reviewer action rules (pure domain, packages/shared).
import { describe, expect, it } from 'vitest';
import {
  OVERRIDE_NOTE_MIN_CHARS,
  RETRIAGE_LIMIT,
  canApprove,
  computeOverride,
  isValidOverrideNote,
  lineDiff,
  mergeGateReasons,
  overrideDisposition,
  redressLine,
  retriageAllowed,
  withRedressBreakdown,
  type Authority,
} from '@clearview/shared';

const base = { di_band: 'MINOR', direct_loss: '35.00', interest_amount: '0.00', legal_threat: false, vulnerable: false } as const;

describe('override justification note (BR-10, data-model RedressDecision.override_note)', () => {
  it('needs at least 20 characters, counted after trimming', () => {
    expect(OVERRIDE_NOTE_MIN_CHARS).toBe(20);
    expect(isValidOverrideNote('x'.repeat(19))).toBe(false);
    expect(isValidOverrideNote('x'.repeat(20))).toBe(true);
    expect(isValidOverrideNote(`   ${'x'.repeat(19)}   `)).toBe(false);
    expect(isValidOverrideNote('')).toBe(false);
  });
});

describe('override recomputes total and required authority', () => {
  it('total = direct loss + D&I band amount + interest, in exact pence', () => {
    const r = computeOverride({ ...base, interest_amount: '1.07' });
    expect(r).toMatchObject({ direct_loss: '35.00', di_amount: '25.00', interest_amount: '1.07', total_redress: '61.07' });
    expect(r.total_pence).toBe(6107n);
  });

  it.each([
    ['0.00', 'NONE', 'ANALYST'],
    ['25.00', 'MINOR', 'ANALYST'], // 50.00 exactly
    ['25.01', 'MINOR', 'TEAM_LEAD'], // 50.01
    ['225.00', 'MINOR', 'TEAM_LEAD'], // 250.00
    ['225.01', 'MINOR', 'MANAGER'], // 250.01
    ['975.00', 'MINOR', 'MANAGER'], // 1000.00
    ['975.01', 'MINOR', 'INTERNAL_OMBUDSMAN'], // 1000.01
  ] as const)('loss %s with band %s needs %s', (loss, band, level) => {
    expect(computeOverride({ ...base, direct_loss: loss, di_band: band }).required_authority).toBe(level);
  });

  it('a vulnerable case is at least TEAM_LEAD and a legal threat is INTERNAL_OMBUDSMAN at any amount', () => {
    expect(computeOverride({ ...base, direct_loss: '0.00', di_band: 'NONE', vulnerable: true }).required_authority).toBe('TEAM_LEAD');
    expect(computeOverride({ ...base, direct_loss: '0.00', di_band: 'NONE', legal_threat: true }).required_authority).toBe('INTERNAL_OMBUDSMAN');
  });

  it('rejects a malformed amount', () => {
    expect(() => computeOverride({ ...base, direct_loss: '-1.00' })).toThrow();
  });
});

describe('override cannot clear a gate reason', () => {
  it('the merged reasons keep every earlier reason and add new ones, in canonical order', () => {
    expect(mergeGateReasons(['VULNERABILITY'], [])).toEqual(['VULNERABILITY']);
    expect(mergeGateReasons(['VULNERABILITY'], ['REDRESS_OVER_150'])).toEqual(['REDRESS_OVER_150', 'VULNERABILITY']);
    expect(mergeGateReasons(['LEGAL_THREAT', 'LOW_CONFIDENCE'], ['LOW_CONFIDENCE'])).toEqual(['LOW_CONFIDENCE', 'LEGAL_THREAT']);
  });
});

describe('a case reassigned above the actor stays in HITL', () => {
  it.each([
    ['TEAM_LEAD', 'MANAGER', 'REASSIGNED'],
    ['ANALYST', 'INTERNAL_OMBUDSMAN', 'REASSIGNED'],
    ['MANAGER', 'MANAGER', 'RETAINED'],
    ['MANAGER', 'ANALYST', 'RETAINED'],
  ] as const)('%s with new required %s is %s', (actor, required, expected) => {
    expect(overrideDisposition(actor, required)).toBe(expected);
  });
});

describe('a reviewer can never produce SYSTEM_STP_AUTO', () => {
  it('every human role yields a HUMAN_* basis, never SYSTEM_STP_AUTO', () => {
    for (const role of ['ANALYST', 'TEAM_LEAD', 'MANAGER', 'INTERNAL_OMBUDSMAN'] as const satisfies readonly Authority[]) {
      const d = canApprove(role, 'ANALYST');
      expect(d.allowed && d.approval_basis).toMatch(/^HUMAN_/);
    }
    expect(canApprove('SYSTEM_STP_AUTO' as Authority, 'ANALYST')).toEqual({ allowed: false, reason: 'INVALID_ROLE' });
  });
});

describe('re-triage limit', () => {
  it('allows two re-triages and refuses the third', () => {
    expect(RETRIAGE_LIMIT).toBe(2);
    expect([0, 1, 2, 3].map(retriageAllowed)).toEqual([true, true, false, false]);
  });
});

describe('letter breakdown after an override', () => {
  const d = { direct_loss: '35.00', di_amount: '25.00', interest_amount: '0.00', total_redress: '60.00' };
  const body = ['Dear Customer,', 'Opening.', redressLine(d), 'This letter is our final response.', 'FOS paragraph about the Financial Ombudsman Service.', 'Closing.'].join('\n\n');

  it('replaces the existing redress line in place', () => {
    const next = { direct_loss: '100.00', di_amount: '25.00', interest_amount: '2.00', total_redress: '127.00' };
    const out = withRedressBreakdown(body, next);
    expect(out).toContain(redressLine(next));
    expect(out).not.toContain('£60.00');
    expect(out.split('\n\n')).toHaveLength(body.split('\n\n').length);
  });

  it('removes the line when nothing is due', () => {
    const out = withRedressBreakdown(body, { direct_loss: '0.00', di_amount: '0.00', interest_amount: '0.00', total_redress: '0.00' });
    expect(out).not.toContain('Redress:');
    expect(withRedressBreakdown(out, { direct_loss: '0.00', di_amount: '0.00', interest_amount: '0.00', total_redress: '0.00' })).toBe(out);
  });

  it('inserts the line before the letter-type statement when it was absent', () => {
    const without = withRedressBreakdown(body, { direct_loss: '0.00', di_amount: '0.00', interest_amount: '0.00', total_redress: '0.00' });
    const out = withRedressBreakdown(without, d).split('\n\n');
    expect(out[out.indexOf(redressLine(d)) + 1]).toBe('This letter is our final response.');
  });

  it('falls back to before the FOS paragraph, then to the end', () => {
    const noType = ['Dear Customer,', 'FOS paragraph about the Financial Ombudsman Service.', 'Closing.'].join('\n\n');
    expect(withRedressBreakdown(noType, d).split('\n\n')).toEqual(['Dear Customer,', redressLine(d), 'FOS paragraph about the Financial Ombudsman Service.', 'Closing.']);
    expect(withRedressBreakdown('Dear Customer,', d).split('\n\n')).toEqual(['Dear Customer,', redressLine(d)]);
  });
});

describe('letter edit text diff', () => {
  it('reports removed and added lines as a multiset difference', () => {
    expect(lineDiff('a\nb\nc', 'a\nc\nd')).toEqual({ removed: ['b'], added: ['d'] });
    expect(lineDiff('a\na\nb', 'a\nb')).toEqual({ removed: ['a'], added: [] });
    expect(lineDiff('same', 'same')).toEqual({ removed: [], added: [] });
  });
});
