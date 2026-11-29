// Money is integer pence (bigint). Confidence is integer ten-thousandths (number, 0..10000).
// No binary floating point is used for either. Rounding is half-up.

const MONEY_RE = /^(\d+)(?:\.(\d{1,2}))?$/;

export const parsePence = (value: string): bigint => {
  if (typeof value !== 'string') throw new TypeError('money must be a decimal string');
  const m = MONEY_RE.exec(value);
  if (!m) throw new RangeError(`invalid money string: ${value}`);
  const pounds = BigInt(m[1]!);
  const pence = BigInt((m[2] ?? '').padEnd(2, '0') || '0');
  return pounds * 100n + pence;
};

export const formatPence = (pence: bigint): string => {
  if (pence < 0n) throw new RangeError('negative money is not supported');
  const pounds = pence / 100n;
  const rem = pence % 100n;
  return `${pounds}.${rem.toString().padStart(2, '0')}`;
};

/** n / d rounded half-up, for non-negative n and positive d. */
export const divRoundHalfUp = (n: bigint, d: bigint): bigint => {
  if (d <= 0n) throw new RangeError('divisor must be positive');
  if (n < 0n) throw new RangeError('negative numerator is not supported');
  return (2n * n + d) / (2n * d);
};

export const CONFIDENCE_SCALE = 10000;

/** Round the ratio num/den (0..1) half-up to four places and return ten-thousandths. */
export const roundHalfUpToConfidence = (num: bigint, den: bigint): number => {
  const v = Number(divRoundHalfUp(num * BigInt(CONFIDENCE_SCALE), den));
  if (v < 0 || v > CONFIDENCE_SCALE) throw new RangeError('confidence out of range');
  return v;
};

const CONF_RE = /^(\d+)(?:\.(\d+))?$/;

export const confidenceFromDecimalString = (value: string): number => {
  const m = CONF_RE.exec(value);
  if (!m) throw new RangeError(`invalid confidence string: ${value}`);
  const frac = m[2] ?? '';
  const num = BigInt(m[1]! + frac);
  const den = 10n ** BigInt(frac.length);
  return roundHalfUpToConfidence(num, den);
};

export const confidenceToString = (tenThousandths: number): string => {
  if (!Number.isInteger(tenThousandths) || tenThousandths < 0 || tenThousandths > CONFIDENCE_SCALE) {
    throw new RangeError('confidence out of range');
  }
  const whole = Math.trunc(tenThousandths / CONFIDENCE_SCALE);
  const frac = tenThousandths % CONFIDENCE_SCALE;
  return `${whole}.${String(frac).padStart(4, '0')}`;
};
