// T101: the 300-case suite meets every quota in process-studio/data-contracts.md §4 (fixture variety requirements).
import { describe, expect, it } from 'vitest';
import {
  CHANNELS,
  ISSUE_CATEGORIES,
  MARKER_IDS,
  computeClocks,
  deadlineStatus,
  type Source,
} from '@clearview/shared';
import { ANCHOR, BANK_HOLIDAYS_2026, GOLD_CASES, type SeedCase } from '../seed/fixtures/index.ts';
import { fullSuite } from '../seed/generator.ts';

const suite: readonly SeedCase[] = fullSuite();
const count = <T>(items: readonly T[], pred: (t: T) => boolean): number => items.filter(pred).length;
const DAY = 86_400_000;
const status = (c: SeedCase) =>
  deadlineStatus(
    computeClocks(c.received_at, 'P3', BANK_HOLIDAYS_2026).fca_final_response_due_at.toISOString(),
    ANCHOR,
  );

describe('seed quotas (data-contracts §4)', () => {
  it('holds exactly 300 cases with unique complaint ids and unique account ids', () => {
    expect(suite).toHaveLength(300);
    expect(new Set(suite.map((c) => c.complaint_id)).size).toBe(300);
    const accounts = suite.flatMap((c) => c.accounts.map((a) => a.account_id));
    expect(new Set(accounts).size).toBe(accounts.length);
  });

  it('category mix is 84, 66, 54, 45, 30, 21 in enum order', () => {
    expect(ISSUE_CATEGORIES.map((k) => count(suite, (c) => c.truth.issue_category === k))).toEqual([
      84, 66, 54, 45, 30, 21,
    ]);
  });

  it('channel mix is 102, 66, 63, 42, 27 in enum order', () => {
    expect(CHANNELS.map((k) => count(suite, (c) => c.channel === k))).toEqual([102, 66, 63, 42, 27]);
  });

  it('42 vulnerable cases; every marker at least twice; at least 5 multi-marker including CRM-only markers', () => {
    const vulnerable = suite.filter((c) => c.truth.vulnerability_markers.length > 0);
    expect(vulnerable).toHaveLength(42);
    for (const m of MARKER_IDS) {
      expect(
        count(vulnerable, (c) => c.truth.vulnerability_markers.includes(m)),
        m,
      ).toBeGreaterThanOrEqual(2);
    }
    const multi = vulnerable.filter((c) => c.truth.vulnerability_markers.length >= 2);
    expect(multi.length).toBeGreaterThanOrEqual(5);
    const crmOnly = vulnerable.filter((c) =>
      c.truth.vulnerability_markers.some((m) => !c.truth.text_markers.includes(m)),
    );
    expect(crmOnly.length).toBeGreaterThanOrEqual(2);
    expect(
      multi.some((c) => c.truth.vulnerability_markers.some((m) => !c.truth.text_markers.includes(m))),
    ).toBe(true);
  });

  it('represents all four customer tiers', () => {
    expect(new Set(suite.map((c) => c.customer.tier))).toEqual(
      new Set(['STANDARD', 'PREMIER', 'WEALTH', 'SME']),
    );
  });

  it('at least 20 repeat complaints within 90 days (a later complaint by a customer who has an earlier one)', () => {
    const byCustomer = new Map<string, SeedCase[]>();
    for (const c of suite)
      byCustomer.set(c.customer.customer_id, [...(byCustomer.get(c.customer.customer_id) ?? []), c]);
    const repeats = [...byCustomer.values()]
      .filter((v) => v.length > 1)
      .map((v) => v.sort((a, b) => a.received_at.localeCompare(b.received_at))[1]!);
    expect(repeats.length).toBeGreaterThanOrEqual(20);
    for (const r of repeats) expect((Date.parse(ANCHOR) - Date.parse(r.received_at)) / DAY).toBeLessThan(90);
  });

  it('at least 15 legal threats, 15 near-deadline (under 48h, not breached) and 3 breached', () => {
    expect(count(suite, (c) => c.truth.legal_threat)).toBeGreaterThanOrEqual(15);
    expect(count(suite, (c) => status(c) === 'ALERT')).toBeGreaterThanOrEqual(15);
    expect(count(suite, (c) => status(c) === 'BREACHED')).toBeGreaterThanOrEqual(3);
  });

  it('redress values span the boundary amounts', () => {
    const totals = new Set(suite.map((c) => c.truth.expected_total_redress));
    for (const v of [
      '0.00',
      '50.00',
      '50.01',
      '150.00',
      '150.01',
      '250.00',
      '250.01',
      '1000.00',
      '1000.01',
    ]) {
      expect(totals.has(v), v).toBe(true);
    }
  });

  it('at least 12 fault-injected cases, each source at least twice, at least 4 with multiple faults', () => {
    const faulted = suite.filter((c) => Object.keys(c.faults).length > 0);
    expect(faulted.length).toBeGreaterThanOrEqual(12);
    for (const s of ['T24', 'CAMS', 'CRM', 'VERINT'] as Source[]) {
      expect(
        count(faulted, (c) => c.faults[s] !== undefined),
        s,
      ).toBeGreaterThanOrEqual(2);
    }
    expect(count(faulted, (c) => Object.keys(c.faults).length >= 2)).toBeGreaterThanOrEqual(4);
  });

  it('at least 10 cases where the 90-day T24 window truncates evidence', () => {
    // The evidence agent requests from min(received - 30 d, as_of - 90 d); it truncates when received is over 60 days old.
    const limited = suite.filter((c) => Date.parse(ANCHOR) - Date.parse(c.received_at) > 60 * DAY);
    expect(limited.length).toBeGreaterThanOrEqual(10);
    expect(count(suite, (c) => c.tags.includes('window-limited'))).toBe(limited.length);
  });

  it('at least 20 high-risk merchant cases and at least 60 clean STP-eligible cases', () => {
    expect(count(suite, (c) => c.tags.includes('high-risk-merchant'))).toBeGreaterThanOrEqual(20);
    expect(count(suite, (c) => c.truth.expected_route === 'STP')).toBeGreaterThanOrEqual(60);
  });

  it('reproduces the three gold cases verbatim', () => {
    for (const g of GOLD_CASES) expect(suite.find((c) => c.complaint_id === g.complaint_id)).toBe(g);
    expect(GOLD_CASES.map((g) => g.truth.expected_total_redress)).toEqual(['60.00', '400.00', '245.00']);
  });

  it('is deterministic: building twice gives identical JSON', () => {
    expect(JSON.stringify(fullSuite())).toBe(JSON.stringify(fullSuite()));
  });
});
