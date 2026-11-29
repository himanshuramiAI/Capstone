// T122 (data-model.md Complaint.complaint_id): seeded ids match ^CMP-(\d{6}|GOLD-\d{4})$.
import { describe, expect, it } from 'vitest';
import { GOLD_CASES } from '../seed/fixtures/index.ts';
import { fullSuite } from '../seed/generator.ts';

const ID = /^CMP-(\d{6}|GOLD-\d{4})$/;

describe('complaint id format', () => {
  it('every seeded complaint_id matches the pattern', () => {
    for (const c of fullSuite()) expect(c.complaint_id, c.complaint_id).toMatch(ID);
  });

  it('the gold ids are exactly the three fixed ids', () => {
    expect(GOLD_CASES.map((c) => c.complaint_id)).toEqual([
      'CMP-GOLD-0412',
      'CMP-GOLD-1189',
      'CMP-GOLD-0094',
    ]);
  });

  it('rejects malformed ids', () => {
    expect(ID.test('CMP-GOLD-04120')).toBe(false);
    expect(ID.test('CMP-12345')).toBe(false);
    expect(ID.test('CMP-1234567')).toBe(false);
  });

  it('generated ids are unique', () => {
    const ids = fullSuite().map((c) => c.complaint_id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
