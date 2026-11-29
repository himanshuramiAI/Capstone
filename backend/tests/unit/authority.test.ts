import { describe, expect, it } from 'vitest';
import { canApprove, parsePence, requiredAuthority, type Authority } from '@clearview/shared';

const req = (total: string, legal = false, vulnerable = false) =>
  requiredAuthority({ total_pence: parsePence(total), legal_threat: legal, vulnerable });

describe('BR-05 amount bands (boundaries)', () => {
  it.each([
    ['0.00', 'ANALYST'],
    ['50.00', 'ANALYST'],
    ['50.01', 'TEAM_LEAD'],
    ['250.00', 'TEAM_LEAD'],
    ['250.01', 'MANAGER'],
    ['1000.00', 'MANAGER'],
    ['1000.01', 'INTERNAL_OMBUDSMAN'],
  ] as const)('%s needs %s', (total, level) => {
    expect(req(total)).toBe(level);
  });

  it('gold precedents: 60.00 TEAM_LEAD, 400.00 MANAGER, 245.00 TEAM_LEAD', () => {
    expect(req('60.00')).toBe('TEAM_LEAD');
    expect(req('400.00')).toBe('MANAGER');
    expect(req('245.00')).toBe('TEAM_LEAD');
  });
});

describe('BR-05 adjustments', () => {
  it('a legal threat forces INTERNAL_OMBUDSMAN regardless of amount', () => {
    expect(req('0.00', true)).toBe('INTERNAL_OMBUDSMAN');
    expect(req('60.00', true)).toBe('INTERNAL_OMBUDSMAN');
  });

  it('a vulnerable case floors at TEAM_LEAD', () => {
    expect(req('0.00', false, true)).toBe('TEAM_LEAD');
    expect(req('50.00', false, true)).toBe('TEAM_LEAD');
  });

  it('a vulnerable case above the floor keeps the higher amount band', () => {
    expect(req('400.00', false, true)).toBe('MANAGER');
    expect(req('1000.01', false, true)).toBe('INTERNAL_OMBUDSMAN');
  });

  it('legal threat and vulnerable together is INTERNAL_OMBUDSMAN', () => {
    expect(req('10.00', true, true)).toBe('INTERNAL_OMBUDSMAN');
  });
});

describe('canApprove: server-side authority', () => {
  const roles: Authority[] = ['ANALYST', 'TEAM_LEAD', 'MANAGER', 'INTERNAL_OMBUDSMAN'];

  it('honours level order', () => {
    for (const actor of roles) {
      for (const needed of roles) {
        const r = canApprove(actor, needed);
        expect(r.allowed).toBe(roles.indexOf(actor) >= roles.indexOf(needed));
      }
    }
  });

  it('a refusal names the required authority', () => {
    const r = canApprove('ANALYST', 'MANAGER');
    expect(r).toEqual({ allowed: false, reason: 'INSUFFICIENT_AUTHORITY', required_authority: 'MANAGER' });
  });

  it('an allowed result maps the role to its approval basis', () => {
    expect(canApprove('TEAM_LEAD', 'TEAM_LEAD')).toEqual({ allowed: true, approval_basis: 'HUMAN_TEAM_LEAD' });
    expect(canApprove('INTERNAL_OMBUDSMAN', 'ANALYST')).toEqual({
      allowed: true,
      approval_basis: 'HUMAN_INTERNAL_OMBUDSMAN',
    });
  });

  it('SYSTEM_STP_AUTO is rejected for any human', () => {
    // @ts-expect-error SYSTEM_STP_AUTO is not a role
    expect(canApprove('SYSTEM_STP_AUTO', 'ANALYST')).toMatchObject({ allowed: false });
    // @ts-expect-error unknown role
    expect(canApprove('ROOT', 'ANALYST')).toMatchObject({ allowed: false });
  });
});
