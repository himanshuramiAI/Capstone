// Small seeded PRNG (sfc32 seeded through xmur3) replacing the unmaintained `seedrandom`.
// The suite seed is the string CLEARVIEW-2026 (plan.md, research.md).

export const SEED_STRING = 'CLEARVIEW-2026';

const xmur3 = (str: string): (() => number) => {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i += 1) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^= h >>> 16) >>> 0;
  };
};

export interface Prng {
  /** Float in [0, 1). Used only for non-money, non-confidence choices. */
  next(): number;
  /** Integer in [min, max] inclusive. */
  int(min: number, max: number): number;
  pick<T>(items: readonly T[]): T;
  /** Deterministic Fisher-Yates shuffle returning a new array. */
  shuffle<T>(items: readonly T[]): T[];
}

export const createPrng = (seed: string = SEED_STRING): Prng => {
  const s = xmur3(seed);
  let a = s();
  let b = s();
  let c = s();
  let d = s();
  const raw = (): number => {
    a >>>= 0;
    b >>>= 0;
    c >>>= 0;
    d >>>= 0;
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
  const int = (min: number, max: number): number => min + Math.floor(raw() * (max - min + 1));
  return {
    next: raw,
    int,
    pick: <T>(items: readonly T[]): T => items[int(0, items.length - 1)]!,
    shuffle: <T>(items: readonly T[]): T[] => {
      const out = [...items];
      for (let i = out.length - 1; i > 0; i -= 1) {
        const j = int(0, i);
        [out[i], out[j]] = [out[j]!, out[i]!];
      }
      return out;
    },
  };
};
