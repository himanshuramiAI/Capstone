import { describe, expect, it } from 'vitest';
import {
  confidenceFromDecimalString,
  confidenceToString,
  divRoundHalfUp,
  formatPence,
  parsePence,
  roundHalfUpToConfidence,
} from '@clearview/shared';

describe('money: integer-pence bigint', () => {
  it('parses and formats "60.00"', () => {
    expect(parsePence('60.00')).toBe(6000n);
    expect(formatPence(6000n)).toBe('60.00');
  });

  it('always formats exactly two decimals', () => {
    expect(formatPence(0n)).toBe('0.00');
    expect(formatPence(5n)).toBe('0.05');
    expect(formatPence(15000n)).toBe('150.00');
    expect(formatPence(15001n)).toBe('150.01');
    expect(formatPence(100000n)).toBe('1000.00');
  });

  it('parses strings with one, two or no decimals', () => {
    expect(parsePence('35')).toBe(3500n);
    expect(parsePence('35.5')).toBe(3550n);
    expect(parsePence('0.01')).toBe(1n);
  });

  it('rejects malformed or over-precise money strings', () => {
    expect(() => parsePence('1.234')).toThrow();
    expect(() => parsePence('abc')).toThrow();
    expect(() => parsePence('')).toThrow();
    expect(() => parsePence('-1.00')).toThrow();
  });

  it('never accepts a JavaScript number for money', () => {
    // @ts-expect-error numbers are not allowed
    expect(() => parsePence(60)).toThrow();
  });

  it('rounds half-up at the half-penny boundary', () => {
    expect(divRoundHalfUp(1n, 2n)).toBe(1n); // 0.5 -> 1
    expect(divRoundHalfUp(3n, 2n)).toBe(2n); // 1.5 -> 2
    expect(divRoundHalfUp(499n, 1000n)).toBe(0n);
    expect(divRoundHalfUp(500n, 1000n)).toBe(1n);
    expect(divRoundHalfUp(7n, 4n)).toBe(2n); // 1.75 -> 2
    expect(divRoundHalfUp(5n, 4n)).toBe(1n); // 1.25 -> 1
  });

  it('rejects a zero divisor and a negative operand', () => {
    expect(() => divRoundHalfUp(1n, 0n)).toThrow();
    expect(() => divRoundHalfUp(-1n, 2n)).toThrow();
  });
});

describe('confidence: integer ten-thousandths, half-up to four places', () => {
  it('0.89995 rounds to 0.9000', () => {
    expect(confidenceFromDecimalString('0.89995')).toBe(9000);
    expect(confidenceToString(9000)).toBe('0.9000');
  });

  it('0.89994 rounds down to 0.8999', () => {
    expect(confidenceFromDecimalString('0.89994')).toBe(8999);
  });

  it('formats with exactly four decimals', () => {
    expect(confidenceToString(0)).toBe('0.0000');
    expect(confidenceToString(10000)).toBe('1.0000');
    expect(confidenceToString(8999)).toBe('0.8999');
  });

  it('roundHalfUpToConfidence rounds a numerator and denominator', () => {
    expect(roundHalfUpToConfidence(89995n, 100000n)).toBe(9000);
    expect(roundHalfUpToConfidence(89994n, 100000n)).toBe(8999);
  });

  it('rejects out-of-range or malformed values', () => {
    expect(() => confidenceFromDecimalString('1.0001')).toThrow();
    expect(() => confidenceFromDecimalString('-0.1')).toThrow();
    expect(() => confidenceFromDecimalString('x')).toThrow();
  });
});
