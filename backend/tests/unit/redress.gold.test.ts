import { describe, expect, it } from 'vitest';
import { DI_BAND_PENCE, calculateRedress, formatPence, parsePence } from '@clearview/shared';

const item = (amount: string, reference?: string) => ({ amount_pence: parsePence(amount), reference });

describe('gold precedents reproduce exactly with zero interest (BR-03)', () => {
  it.each([
    ['PREC-2025-0412', '35.00', 'MINOR', '60.00'],
    ['PREC-2025-1189', '200.00', 'MODERATE', '400.00'],
    ['PREC-2026-0094', '45.00', 'MODERATE', '245.00'],
  ] as const)('%s: loss %s + %s = %s', (_id, loss, band, total) => {
    const r = calculateRedress({ loss_items: [item(loss, 'LEDGER-1')], di_band: band, deprivation_days: 0 });
    expect(formatPence(r.total_pence)).toBe(total);
    expect(r.interest_pence).toBe(0n);
  });
});

describe('D&I bands and totals', () => {
  it('band amounts are exactly 0, 25, 200 and 500 pounds', () => {
    expect(DI_BAND_PENCE).toEqual({ NONE: 0n, MINOR: 2500n, MODERATE: 20000n, SEVERE: 50000n });
  });

  it('di_amount equals the band amount and total = loss + D&I + interest', () => {
    const r = calculateRedress({ loss_items: [item('100.00', 'R1')], di_band: 'SEVERE', deprivation_days: 30 });
    expect(r.di_pence).toBe(50000n);
    expect(r.total_pence).toBe(r.direct_loss_pence + r.di_pence + r.interest_pence);
  });

  it('sums several referenced losses', () => {
    const r = calculateRedress({
      loss_items: [item('10.10', 'A'), item('20.20', 'B')],
      di_band: 'NONE',
      deprivation_days: 0,
    });
    expect(r.direct_loss_pence).toBe(3030n);
    expect(r.total_pence).toBe(3030n);
  });

  it('a loss without an evidence reference is not counted', () => {
    const r = calculateRedress({
      loss_items: [item('35.00', 'LEDGER-1'), item('500.00'), { amount_pence: 900n, reference: '' }],
      di_band: 'NONE',
      deprivation_days: 0,
    });
    expect(r.direct_loss_pence).toBe(3500n);
    expect(r.uncounted_items).toBe(2);
  });

  it('no losses and no D&I gives 0.00', () => {
    const r = calculateRedress({ loss_items: [], di_band: 'NONE', deprivation_days: 0 });
    expect(formatPence(r.total_pence)).toBe('0.00');
  });
});

describe('interest: direct_loss x 0.08 x days / 365, half-up to pence, on loss only', () => {
  it('100.00 over 30 days = 65.75 pence rounds up to 66', () => {
    const r = calculateRedress({ loss_items: [item('100.00', 'R')], di_band: 'NONE', deprivation_days: 30 });
    expect(r.interest_pence).toBe(66n);
  });

  it('a full year is 8% of the loss', () => {
    const r = calculateRedress({ loss_items: [item('1000.00', 'R')], di_band: 'NONE', deprivation_days: 365 });
    expect(formatPence(r.interest_pence)).toBe('80.00');
  });

  it('rounds down below the half-penny', () => {
    const r = calculateRedress({ loss_items: [item('1.00', 'R')], di_band: 'NONE', deprivation_days: 1 });
    expect(r.interest_pence).toBe(0n);
  });

  it('D&I earns no interest', () => {
    const r = calculateRedress({ loss_items: [], di_band: 'SEVERE', deprivation_days: 365 });
    expect(r.interest_pence).toBe(0n);
  });

  it('zero days of deprivation means zero interest', () => {
    const r = calculateRedress({ loss_items: [item('500.00', 'R')], di_band: 'NONE', deprivation_days: 0 });
    expect(r.interest_pence).toBe(0n);
  });

  it('rejects a negative or non-integer day count', () => {
    expect(() => calculateRedress({ loss_items: [], di_band: 'NONE', deprivation_days: -1 })).toThrow();
    expect(() => calculateRedress({ loss_items: [], di_band: 'NONE', deprivation_days: 1.5 })).toThrow();
  });
});
