// Gate evaluation from stored facts (BR-04, G1 to G8). `route` is set here and nowhere else; no model output reaches it.
import {
  computeClocks,
  deadlineStatus,
  evaluateGate,
  confidenceToString,
  parsePence,
  requiredAuthority,
  type Authority,
  type GateDecision,
} from '@clearview/shared';
import { saveGate } from '../persistence/complaints.ts';
import { latestDecision, latestAssessment } from '../persistence/policy.ts';
import { latestLetter } from '../persistence/letters.ts';
import type { OrchestratorDeps } from './context.ts';
import { loadComponents, loadFacts, mandatoryFailure } from './facts.ts';

export interface GateFlags {
  agent_failure?: boolean;
  audit_failure?: boolean;
  dispatch_failure?: boolean;
}

export interface GateOutcome {
  decision: GateDecision;
  required_authority: Authority;
  total_pence: bigint;
}

export const computeGate = async (d: OrchestratorDeps, id: string, flags: GateFlags = {}): Promise<GateOutcome> => {
  const f = await loadFacts(d.sql, id);
  const components = await loadComponents(d.sql, f.c);
  const redress = await latestDecision(d.sql, id);
  const policy = await latestAssessment(d.sql, id);
  const letter = await latestLetter(d.sql, id);
  const total = redress ? parsePence(redress.total_redress) : 0n;
  const now = d.clock.now().toISOString();
  const fcaDue = f.c.fca_final_response_due_at ?? computeClocks(f.c.received_at, 'P3', d.agents.holidays).fca_final_response_due_at.toISOString();
  const decision = evaluateGate({
    components,
    total_redress_pence: total,
    applied_marker_count: f.applied.length,
    legal_threat: f.c.legal_threat,
    hardship_lockout: f.c.hardship_lockout,
    deadline_status: deadlineStatus(fcaDue, now),
    outcome: policy?.outcome,
    agent_failure: flags.agent_failure ?? false,
    audit_failure: flags.audit_failure ?? false,
    dispatch_failure: flags.dispatch_failure ?? false,
    letter_mandatory_failure: mandatoryFailure(letter),
    not_upheld_stp_enabled: d.notUpheldStpEnabled,
    evaluated_at: now,
  });
  return {
    decision,
    total_pence: total,
    required_authority: requiredAuthority({ total_pence: total, legal_threat: f.c.legal_threat, vulnerable: f.vulnerable }),
  };
};

/** The GateDecision as stored in the GATE_EVALUATED audit payload (confidence values as four-place decimal strings). */
export const gatePayload = (o: GateOutcome): Record<string, unknown> => ({
  route: o.decision.route,
  gate_reasons: o.decision.gate_reasons,
  composite_confidence: confidenceToString(o.decision.composite_confidence),
  components: Object.fromEntries(Object.entries(o.decision.components).map(([k, v]) => [k, confidenceToString(v)])),
  conditions: o.decision.conditions,
  p1_triggers: o.decision.p1_triggers,
  total_redress: o.decision.total_redress,
  required_authority: o.required_authority,
  evaluated_at: o.decision.evaluated_at,
});

export const persistGate = async (d: OrchestratorDeps, id: string, o: GateOutcome): Promise<void> => {
  await d.sql.transaction((tx) =>
    saveGate(tx, id, {
      route: o.decision.route,
      gate_reasons: o.decision.gate_reasons,
      composite_confidence: confidenceToString(o.decision.composite_confidence),
      total_redress: o.decision.total_redress,
      required_authority: o.required_authority,
    }),
  );
};
