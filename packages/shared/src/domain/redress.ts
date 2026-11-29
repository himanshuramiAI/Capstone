// BR-03 redress calculation in integer pence. No binary floating point.
import { DI_BAND_PENCE, type DiBand } from './enums.ts';
import { divRoundHalfUp } from './money.ts';

export interface LossItem {
  amount_pence: bigint;
  /** Evidence record reference. A loss without one is not counted (FR-012). */
  reference?: string | undefined;
}

export interface RedressInput {
  loss_items: readonly LossItem[];
  di_band: DiBand;
  deprivation_days: number;
}

export interface RedressResult {
  direct_loss_pence: bigint;
  di_pence: bigint;
  interest_pence: bigint;
  total_pence: bigint;
  uncounted_items: number;
}

export const calculateRedress = (i: RedressInput): RedressResult => {
  if (!Number.isInteger(i.deprivation_days) || i.deprivation_days < 0) {
    throw new RangeError('deprivation_days must be a non-negative integer');
  }
  let loss = 0n;
  let uncounted = 0;
  for (const item of i.loss_items) {
    if (item.reference && item.reference.length > 0) loss += item.amount_pence;
    else uncounted += 1;
  }
  const di = DI_BAND_PENCE[i.di_band];
  // direct_loss x 8% x days / 365, simple interest on the loss only (D&I earns none), half-up to pence.
  const interest = divRoundHalfUp(loss * 8n * BigInt(i.deprivation_days), 100n * 365n);
  return {
    direct_loss_pence: loss,
    di_pence: di,
    interest_pence: interest,
    total_pence: loss + di + interest,
    uncounted_items: uncounted,
  };
};
