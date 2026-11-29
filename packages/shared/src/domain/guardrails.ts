// Guardrail banners are derived from case state on every read and cannot be dismissed (FR-033, FR-034).
import type { CaseStatus } from './enums.ts';
import type { DeadlineStatus } from './clocks.ts';

export const GUARDRAILS = ['VULNERABLE_CUSTOMER', 'LEGAL_THREAT', 'FCA_DEADLINE_UNDER_48H'] as const;
export type Guardrail = (typeof GUARDRAILS)[number];

export interface GuardrailState {
  applied_marker_count: number;
  legal_threat: boolean;
  deadline_status: DeadlineStatus;
  status: CaseStatus;
}

/**
 * VULNERABLE_CUSTOMER stays for the life of the case. LEGAL_THREAT and FCA_DEADLINE_UNDER_48H clear only once the
 * case is DISPATCHED (the underlying condition is resolved by dispatch); nothing else clears them.
 */
export const deriveGuardrails = (s: GuardrailState): Guardrail[] => {
  const dispatched = s.status === 'DISPATCHED';
  const out: Guardrail[] = [];
  if (s.applied_marker_count > 0) out.push('VULNERABLE_CUSTOMER');
  if (s.legal_threat && !dispatched) out.push('LEGAL_THREAT');
  if (s.deadline_status !== 'OK' && !dispatched) out.push('FCA_DEADLINE_UNDER_48H');
  return out;
};
