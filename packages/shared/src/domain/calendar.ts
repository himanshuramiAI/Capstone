// Business-day math and 17:30 Europe/London close of business with native Temporal (BR-02).

const ZONE = 'Europe/London';
const CLOSE_OF_BUSINESS = '17:30';

export const isBusinessDay = (isoDate: string, holidays: readonly string[]): boolean => {
  const d = Temporal.PlainDate.from(isoDate);
  return d.dayOfWeek <= 5 && !holidays.includes(d.toString());
};

/** Close of business (17:30 Europe/London) on the n-th business day after the receipt date. */
export const addBusinessDaysCloseOfBusiness = (
  receivedIso: string,
  n: number,
  holidays: readonly string[],
): Date => {
  let date = Temporal.Instant.from(receivedIso).toZonedDateTimeISO(ZONE).toPlainDate();
  let counted = 0;
  while (counted < n) {
    date = date.add({ days: 1 });
    if (isBusinessDay(date.toString(), holidays)) counted += 1;
  }
  const due = date.toZonedDateTime({ timeZone: ZONE, plainTime: CLOSE_OF_BUSINESS });
  return new Date(Number(due.epochMilliseconds));
};

/** Elapsed calendar time of exactly n x 24 hours. */
export const addCalendarDays = (iso: string, days: number): Date =>
  new Date(Date.parse(iso) + days * 24 * 60 * 60 * 1000);
