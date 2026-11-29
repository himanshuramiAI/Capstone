// Drafting helpers shared by the pipeline (first letter) and dispatch / review (redraft). Letters are insert-only: every
// draft adds version n+1. The model supplies prose only; figures come from the stored redress decision.
import { runDraft, type DraftResult } from '@clearview/agents';
import { confidenceFromDecimalString } from '@clearview/shared';
import { insertLetter, latestLetter, letterId } from '../persistence/letters.ts';
import { latestAssessment, latestDecision } from '../persistence/policy.ts';
import type { Tx } from '../persistence/sql.ts';
import { AGENT_TIMEOUTS_MS } from './timeouts.ts';
import { raceTimeout, type OrchestratorDeps } from './context.ts';
import { loadFacts } from './facts.ts';

export interface DraftOutcome {
  result: DraftResult;
  version: number;
  letter_id: string;
  latency_ms: number;
}

export const makeDraft = async (d: OrchestratorDeps, id: string, nowIso: string): Promise<DraftOutcome> => {
  const f = await loadFacts(d.sql, id);
  const decision = await latestDecision(d.sql, id);
  const policy = await latestAssessment(d.sql, id);
  if (!decision || !policy || !f.c.src_due_at) throw new Error('draft prerequisites missing');
  const started = Date.now();
  const result = await raceTimeout(
    runDraft(
      d.agents,
      {
        complaint_id: id,
        outcome: policy.outcome,
        decision: {
          direct_loss: decision.direct_loss,
          di_amount: decision.di_amount,
          interest_amount: decision.interest_amount,
          total_redress: decision.total_redress,
        },
        vulnerable: f.vulnerable,
        has_vuln_12: f.has_vuln_12,
        marker_ids: f.applied,
        as_of: nowIso,
        src_due_at: f.c.src_due_at,
      },
      d.agentTimeoutMs?.['AGT-04'] ?? AGENT_TIMEOUTS_MS['AGT-04'],
    ),
    d.agentTimeoutMs?.['AGT-04'] ?? AGENT_TIMEOUTS_MS['AGT-04'],
  );
  const prev = await latestLetter(d.sql, id);
  const version = (prev?.version ?? 0) + 1;
  return { result, version, letter_id: letterId(id, version), latency_ms: Date.now() - started };
};

export const storeDraft = async (tx: Tx, id: string, o: DraftOutcome, author: string): Promise<void> => {
  await insertLetter(tx, {
    letter_id: o.letter_id,
    complaint_id: id,
    version: o.version,
    letter_type: o.result.letter_type,
    subject: o.result.subject,
    body: o.result.body,
    author,
    compliance_checks: o.result.checklist.checks.map((k) => ({ check_id: k.check_id, passed: k.passed, detail: k.detail })),
    draft_compliance_score: o.result.draft_compliance_score,
  });
};

export { confidenceFromDecimalString };
