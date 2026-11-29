// GET /v1/summary: the five KPI cards (T091). Definitions come from process-studio/data-contracts.md section 5.
// Money is integer pence (bigint); the percentage is integer tenths, half-up. Time comes from the injectable clock.
import { divRoundHalfUp, formatPence } from '@clearview/shared';
import { kpiCounts } from '../persistence/read-models.ts';
import type { ApiDeps } from './context.ts';

const HOUR_MS = 3_600_000;
/** P1 SLA window is 4 hours (BR-01); "near breach" means less than 25% of it remains, that is under 1 hour. */
const NEAR_BREACH_MS = HOUR_MS;

export interface Summary {
  total_active_cases: number;
  in_flight_pipeline: number;
  p1_breach_risk: { near_breach: number; overdue: number };
  avg_redress_payout: { amount: string; count: number };
  stp_rate_percent: string;
}

const tenthsToString = (t: bigint): string => `${t / 10n}.${t % 10n}`;

export const buildSummary = async (api: ApiDeps, from?: string, to?: string): Promise<Summary> => {
  const now = api.orch.clock.now();
  const k = await kpiCounts(api.orch.sql, now.toISOString(), new Date(now.getTime() + NEAR_BREACH_MS).toISOString(), from, to);
  const avgPence = k.redress_count === 0 ? 0n : divRoundHalfUp(k.redress_pence_sum, BigInt(k.redress_count));
  const stpTenths = k.routed_count === 0 ? 0n : divRoundHalfUp(BigInt(k.stp_count) * 1000n, BigInt(k.routed_count));
  return {
    total_active_cases: k.total_active_cases,
    in_flight_pipeline: k.in_flight_pipeline,
    p1_breach_risk: { near_breach: k.p1_near_breach, overdue: k.p1_overdue },
    avg_redress_payout: { amount: formatPence(avgPence), count: k.redress_count },
    stp_rate_percent: tenthsToString(stpTenths),
  };
};
