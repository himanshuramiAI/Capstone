import { describe, expect, it } from 'vitest';
import {
  computeFairness,
  renderReport,
  computeGates,
  type Actual,
  type EvaluationData,
  type Truth,
} from '../../src/evaluation/report.ts';

const truth = (id: string, markers: string[], route = 'STP'): Truth => ({
  complaint_id: id,
  issue_category: 'ATM_PAYMENT_FAILURE',
  priority: 'P3',
  vulnerability_markers: markers,
  text_markers: markers,
  legal_threat: false,
  deadline_alert: false,
  expected_total_redress: '0.00',
  expected_route: route,
  expected_required_authority: 'NONE',
  expected_outcome: 'UPHELD',
});

const actual = (id: string, o: Partial<Actual>): Actual => ({
  complaint_id: id,
  channel: 'EMAIL',
  customer_tier: 'STANDARD',
  composite_confidence: '0.9000',
  issue_category: 'ATM_PAYMENT_FAILURE',
  priority: 'P3',
  deadline_alert: false,
  legal_threat: false,
  route: 'STP',
  total_redress: '0.00',
  required_authority: 'NONE',
  status: 'CLOSED',
  outcome: 'UPHELD',
  triage_markers: [],
  all_markers: [],
  ...o,
});

const data: EvaluationData = {
  truth: [truth('A', []), truth('B', []), truth('C', ['VULN-01'], 'HITL'), truth('D', ['VULN-01', 'VULN-02'], 'HITL')],
  actual: [
    actual('A', { channel: 'EMAIL', composite_confidence: '0.9000' }),
    actual('B', { channel: 'EMAIL', composite_confidence: '0.9001' }),
    actual('C', { channel: 'PHONE', customer_tier: 'PREMIER', route: 'HITL', composite_confidence: null, all_markers: ['VULN-01'] }),
    actual('D', { channel: 'PHONE', customer_tier: 'PREMIER', route: 'HITL', composite_confidence: '0.5000', all_markers: ['VULN-01'] }),
  ],
  timings: [],
  chains: [],
};

describe('computeFairness', () => {
  const f = computeFairness(data);

  it('groups STP rate and confidence by channel with half-up integer mean', () => {
    expect(f.by_channel.map((r) => r.group)).toEqual(['EMAIL', 'PHONE']);
    const email = f.by_channel[0]!;
    expect(email.stp).toEqual({ hit: 2, total: 2 });
    // (9000 + 9001) / 2 = 9000.5 -> half-up 9001
    expect(email.mean_confidence_e4).toBe(9001);
    const phone = f.by_channel[1]!;
    expect(phone.stp).toEqual({ hit: 0, total: 2 });
    // null confidence is excluded from the mean
    expect(phone.mean_confidence_e4).toBe(5000);
  });

  it('groups by tier', () => {
    expect(f.by_tier.map((r) => [r.group, r.cases])).toEqual([
      ['PREMIER', 2],
      ['STANDARD', 2],
    ]);
  });

  it('reports marker recall per marker type, counting a case once per marker it carries', () => {
    expect(f.by_marker.map((r) => r.group)).toEqual(['VULN-01', 'VULN-02']);
    expect(f.by_marker[0]!.cases).toBe(2);
    expect(f.by_marker[0]!.marker_recall).toEqual({ hit: 2, total: 3 });
  });

  it('reports n/a mean when no case has a confidence', () => {
    const d: EvaluationData = {
      ...data,
      truth: [truth('X', [])],
      actual: [actual('X', { composite_confidence: null })],
    };
    expect(computeFairness(d).by_channel[0]!.mean_confidence_e4).toBeNull();
  });

  it('skips truth rows without an actual result', () => {
    const d: EvaluationData = { ...data, actual: [] };
    expect(computeFairness(d).by_channel).toEqual([]);
  });

  it('renders as a report-only section and leaves the gate verdicts untouched', () => {
    const g = computeGates(data);
    const without = renderReport(g);
    const withFairness = renderReport(g, f);
    expect(without).not.toContain('Fairness slice');
    expect(withFairness).toContain('## Fairness slice (report only, not a gate)');
    expect(withFairness).toContain('| EMAIL | 2 |');
    expect(withFairness).toContain('0.9001');
    expect(withFairness).toContain('n/a');
  });
});
