import { describe, expect, it } from 'vitest';
import { GOLD_CASES, HARD_STOP_CASES, allCases, caseByComplaintId, t24Transactions } from '@clearview/db/fixtures';

describe('fixtures: gold cases reproduce the precedents exactly', () => {
  it.each([
    ['CMP-GOLD-0412', '60.00', 'STP', 'TEAM_LEAD'],
    ['CMP-GOLD-1189', '400.00', 'HITL', 'MANAGER'],
    ['CMP-GOLD-0094', '245.00', 'HITL', 'TEAM_LEAD'],
  ] as const)('%s total %s route %s authority %s', (id, total, route, authority) => {
    const c = caseByComplaintId(id)!;
    expect(c.truth.expected_total_redress).toBe(total);
    expect(c.truth.expected_route).toBe(route);
    expect(c.truth.expected_required_authority).toBe(authority);
  });

  it('the bereavement gold case carries VULN-05, is P1 and its marker is in the complaint text', () => {
    const c = caseByComplaintId('CMP-GOLD-0094')!;
    expect(c.truth.vulnerability_markers).toEqual(['VULN-05']);
    expect(c.truth.priority).toBe('P1');
    expect(c.raw_text).toContain('passed away');
  });

  it('there are exactly three gold cases with fixed ids', () => {
    expect(GOLD_CASES.map((c) => c.complaint_id)).toEqual(['CMP-GOLD-0412', 'CMP-GOLD-1189', 'CMP-GOLD-0094']);
  });
});

describe('fixtures: determinism and hard stops', () => {
  it('complaint ids are unique and customer ids are unique across all cases', () => {
    const ids = allCases().map((c) => c.complaint_id);
    expect(new Set(ids).size).toBe(ids.length);
    const cust = allCases().map((c) => c.customer.customer_id);
    expect(new Set(cust).size).toBe(cust.length);
  });

  it('the fixture set is a pure value: building twice gives identical JSON', () => {
    expect(JSON.stringify(allCases())).toBe(JSON.stringify(allCases()));
    expect(HARD_STOP_CASES.length).toBeGreaterThanOrEqual(9);
  });

  it('T24 serves only the 90 days up to as-of and flags the truncation', () => {
    const c = caseByComplaintId('CMP-GOLD-0412')!;
    const acct = c.accounts[0]!.account_id;
    const asOf = '2026-03-02T09:00:00.000Z';
    const inWindow = t24Transactions(acct, '2025-10-01T00:00:00Z', asOf, asOf);
    expect(inWindow.window_limited).toBe(true); // range starts before the 90-day window
    const narrow = t24Transactions(acct, '2026-02-01T00:00:00Z', asOf, asOf);
    expect(narrow.window_limited).toBe(false);
    expect(narrow.transactions.some((t) => t.type === 'FEE')).toBe(true);
    expect(t24Transactions('ACC-UNKNOWN', '2026-02-01T00:00:00Z', asOf, asOf)).toEqual({ transactions: [], window_limited: false });
  });
});
