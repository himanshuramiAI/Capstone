// BR-04 STP gate G1..G8. Deterministic: the model never sets `route`; a smuggled `route` in the input is ignored.
import type { GateReason, Outcome, P1Trigger, Route } from './enums.ts';
import type { DeadlineStatus } from './clocks.ts';
import { compositeConfidence, type Components } from './confidence.ts';
import { formatPence } from './money.ts';

/** STP requires composite >= 0.9000 (ten-thousandths) and redress <= GBP 150.00 (pence). */
export const STP_MIN_CONFIDENCE = 9000;
export const STP_MAX_REDRESS_PENCE = 15000n;

export interface GateInput {
  components: Components;
  total_redress_pence: bigint;
  applied_marker_count: number;
  legal_threat: boolean;
  hardship_lockout: boolean;
  deadline_status: DeadlineStatus;
  outcome?: Outcome | undefined;
  agent_failure: boolean;
  audit_failure: boolean;
  dispatch_failure: boolean;
  letter_mandatory_failure: boolean;
  /** NC-3: the single switch that opens STP for NOT_UPHELD and PARTIALLY_UPHELD outcomes. */
  not_upheld_stp_enabled: boolean;
  evaluated_at: string;
}

export interface GateCondition {
  passed: boolean;
}

export type GateConditionId = 'G1' | 'G2' | 'G3' | 'G4' | 'G5' | 'G6' | 'G7' | 'G8';

export interface GateDecision {
  route: Route;
  composite_confidence: number;
  components: Required<Components>;
  total_redress: string;
  gate_reasons: GateReason[];
  conditions: Record<GateConditionId, GateCondition>;
  p1_triggers: P1Trigger[];
  evaluated_at: string;
}

export const evaluateGate = (input: GateInput): GateDecision => {
  const components: Required<Components> = {
    triage_confidence: input.components.triage_confidence ?? 0,
    evidence_completeness: input.components.evidence_completeness ?? 0,
    policy_confidence: input.components.policy_confidence ?? 0,
    draft_compliance_score: input.components.draft_compliance_score ?? 0,
  };
  const composite = compositeConfidence(components);

  const g1 = composite >= STP_MIN_CONFIDENCE;
  const g2 = input.total_redress_pence <= STP_MAX_REDRESS_PENCE;
  const g3 = input.applied_marker_count === 0;
  const g4 = !input.legal_threat;
  const g5 = input.deadline_status === 'OK';
  const g6 = input.outcome !== undefined && (input.outcome === 'UPHELD' || input.not_upheld_stp_enabled);
  const g7 = !input.agent_failure && !input.audit_failure && !input.dispatch_failure;
  const g8 = !input.letter_mandatory_failure;

  const reasons: GateReason[] = [];
  if (!g1) reasons.push('LOW_CONFIDENCE');
  if (!g2) reasons.push('REDRESS_OVER_150');
  if (!g3) reasons.push('VULNERABILITY');
  if (!g4) reasons.push('LEGAL_THREAT');
  if (!g5) reasons.push('DEADLINE_ALERT');
  if (!g6) reasons.push('NOT_UPHELD_REVIEW');
  if (input.agent_failure) reasons.push('AGENT_FAILURE');
  if (input.audit_failure) reasons.push('AUDIT_FAILURE');
  if (input.dispatch_failure) reasons.push('DISPATCH_FAILED');
  if (!g8) reasons.push('LETTER_COMPLIANCE_FAIL');

  const p1: P1Trigger[] = [];
  if (!g3) p1.push('VULNERABILITY');
  if (!g5) p1.push('DEADLINE_UNDER_48H');
  if (!g4) p1.push('LEGAL_THREAT');
  if (input.hardship_lockout) p1.push('HARDSHIP_LOCKOUT');

  return {
    route: reasons.length === 0 ? 'STP' : 'HITL',
    composite_confidence: composite,
    components,
    total_redress: formatPence(input.total_redress_pence),
    gate_reasons: reasons,
    conditions: {
      G1: { passed: g1 },
      G2: { passed: g2 },
      G3: { passed: g3 },
      G4: { passed: g4 },
      G5: { passed: g5 },
      G6: { passed: g6 },
      G7: { passed: g7 },
      G8: { passed: g8 },
    },
    p1_triggers: p1,
    evaluated_at: input.evaluated_at,
  };
};
