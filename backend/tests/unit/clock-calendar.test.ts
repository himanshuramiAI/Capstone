import { describe, expect, it } from 'vitest';
import {
  FixedClock,
  SystemClock,
  addBusinessDaysCloseOfBusiness,
  addCalendarDays,
  isBusinessDay,
} from '@clearview/shared';

const HOLIDAYS = ['2026-04-03', '2026-04-06', '2026-05-04'];

describe('clock', () => {
  it('FixedClock returns the same instant every time', () => {
    const c = new FixedClock('2026-03-02T09:00:00Z');
    expect(c.now().toISOString()).toBe('2026-03-02T09:00:00.000Z');
    expect(c.now().getTime()).toBe(c.now().getTime());
  });

  it('FixedClock can be advanced', () => {
    const c = new FixedClock('2026-03-02T09:00:00Z');
    c.advanceMs(60_000);
    expect(c.now().toISOString()).toBe('2026-03-02T09:01:00.000Z');
  });

  it('FixedClock rejects an invalid anchor', () => {
    expect(() => new FixedClock('not a date')).toThrow();
  });

  it('SystemClock returns a Date near the real time', () => {
    const before = Date.now();
    const t = new SystemClock().now().getTime();
    expect(t).toBeGreaterThanOrEqual(before);
    expect(t).toBeLessThanOrEqual(Date.now());
  });
});

describe('calendar', () => {
  it('Monday to Friday are business days, weekends are not', () => {
    expect(isBusinessDay('2026-03-02', [])).toBe(true); // Monday
    expect(isBusinessDay('2026-03-06', [])).toBe(true); // Friday
    expect(isBusinessDay('2026-03-07', [])).toBe(false); // Saturday
    expect(isBusinessDay('2026-03-08', [])).toBe(false); // Sunday
  });

  it('bank holidays are not business days', () => {
    expect(isBusinessDay('2026-04-03', HOLIDAYS)).toBe(false);
    expect(isBusinessDay('2026-04-06', HOLIDAYS)).toBe(false);
  });

  it('3rd business day close of business is 17:30 Europe/London (GMT)', () => {
    // Received Mon 2026-03-02; 3rd business day after is Thu 2026-03-05 17:30 GMT = 17:30Z
    const due = addBusinessDaysCloseOfBusiness('2026-03-02T09:00:00Z', 3, []);
    expect(due.toISOString()).toBe('2026-03-05T17:30:00.000Z');
  });

  it('close of business is 17:30 local in BST, i.e. 16:30Z', () => {
    // Received Mon 2026-06-01; 3rd business day after is Thu 2026-06-04 17:30 BST = 16:30Z
    const due = addBusinessDaysCloseOfBusiness('2026-06-01T09:00:00Z', 3, []);
    expect(due.toISOString()).toBe('2026-06-04T16:30:00.000Z');
  });

  it('crosses the GMT to BST switch (29 March 2026)', () => {
    // Received Fri 2026-03-27 10:00Z; business days Mon 30, Tue 31, Wed 1 Apr -> Wed 2026-04-01 17:30 BST = 16:30Z
    const due = addBusinessDaysCloseOfBusiness('2026-03-27T10:00:00Z', 3, []);
    expect(due.toISOString()).toBe('2026-04-01T16:30:00.000Z');
  });

  it('skips weekends and supplied bank holidays', () => {
    // Received Wed 2026-04-01; Thu 2, (Fri 3 hol), (Mon 6 hol), Tue 7, Wed 8 -> Wed 2026-04-08 17:30 BST
    const due = addBusinessDaysCloseOfBusiness('2026-04-01T09:00:00Z', 3, HOLIDAYS);
    expect(due.toISOString()).toBe('2026-04-08T16:30:00.000Z');
  });

  it('a complaint received on a weekend counts from the next business day', () => {
    // Received Sat 2026-03-07; business days Mon 9, Tue 10, Wed 11 -> Wed 2026-03-11 17:30Z
    const due = addBusinessDaysCloseOfBusiness('2026-03-07T12:00:00Z', 3, []);
    expect(due.toISOString()).toBe('2026-03-11T17:30:00.000Z');
  });

  it('addCalendarDays adds exactly N x 24h of elapsed time', () => {
    expect(addCalendarDays('2026-03-02T09:00:00Z', 56).toISOString()).toBe('2026-04-27T09:00:00.000Z');
  });
});
