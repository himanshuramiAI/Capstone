import { describe, expect, it } from 'vitest';
import {
  canonicalJson,
  confidenceToString,
  runLetterChecklist,
  type ChecklistCase,
} from '@clearview/shared';

describe('domain edge cases', () => {
  it('canonical JSON rejects unsupported types', () => {
    expect(() => canonicalJson(() => 1)).toThrow(TypeError);
    expect(() => canonicalJson(Symbol('x'))).toThrow(TypeError);
  });

  it('confidenceToString rejects out-of-range values', () => {
    expect(() => confidenceToString(10001)).toThrow(RangeError);
    expect(() => confidenceToString(-1)).toThrow(RangeError);
    expect(() => confidenceToString(1.5)).toThrow(RangeError);
    expect(confidenceToString(10000)).toBe('1.0000');
    expect(confidenceToString(5)).toBe('0.0005');
  });

  it('C3 passes when nothing is owed and no redress is stated', () => {
    const facts: ChecklistCase = {
      complaint_id: 'CMP-1',
      outcome: 'NOT_UPHELD',
      vulnerable: false,
      has_vuln_12: false,
      dispatch_at: '2026-03-04T10:00:00Z',
      src_due_at: '2026-03-05T17:30:00Z',
      marker_ids: [],
    };
    const body =
      'Our reference CMP-1. We have not upheld your complaint. You may refer to the Financial Ombudsman Service within 6 months, or after 8 weeks.';
    const r = runLetterChecklist(
      { type: 'FINAL_RESPONSE', body },
      { direct_loss: '0.00', di_amount: '0.00', interest_amount: '0.00', total_redress: '0.00' },
      facts,
    );
    expect(r.checks.find((c) => c.check_id === 'C3')?.passed).toBe(true);
  });
});
