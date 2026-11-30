// Synthetic model oracle: answers each agent from the seeded case's ModelPlan. It is the "model" that the recorded
// responses in agents/recordings/ were captured from, so replay is exact. Never used in production (MODEL_MODE=replay|gateway).
import type { CompleteRequest, CompleteResult, ModelClient } from '@clearview/agents';
import { caseByComplaintId, type ModelPlan } from '@clearview/db/fixtures';

type Input = Record<string, unknown>;

const asInput = (v: unknown): Input => (v !== null && typeof v === 'object' ? (v as Input) : {});

export class OracleModelClient implements ModelClient {
  private readonly planFor: (complaintId: string) => ModelPlan | undefined;
  constructor(planFor: (complaintId: string) => ModelPlan | undefined = (id) => caseByComplaintId(id)?.plan) {
    this.planFor = planFor;
  }

  async complete<T>(req: CompleteRequest<T>): Promise<CompleteResult<T>> {
    const input = asInput(req.input);
    const id = String(input.complaint_id ?? '');
    const plan = this.planFor(id);
    if (!plan) throw new Error('oracle has no plan for this complaint');
    const output = this.answer(req.agent_id, plan, input);
    const parsed = req.schema.parse(output);
    return { output: parsed, model_id: req.model_id ?? 'synthetic-oracle' };
  }

  private answer(agent: string, plan: ModelPlan, input: Input): unknown {
    switch (agent) {
      case 'AGT-01':
        return plan.triage;
      case 'AGT-02': {
        const sources = (input.sources as Array<{ evidence_id: string; source: string; status: string }> | undefined) ?? [];
        const ids = sources.map((s) => s.evidence_id);
        return {
          ...plan.evidence,
          evidence_summary: `Sources reviewed: ${sources.map((s) => `${s.source} ${s.status}`).join(', ')}. Evidence: ${ids.join(', ')}.`,
        };
      }
      case 'AGT-03': {
        const losses = (input.loss_candidates as Array<{ evidence_id: string }> | undefined) ?? [];
        return {
          ...plan.policy,
          outcome_rationale: `${plan.policy.disp_rule} applied; outcome ${plan.policy.outcome}. Evidence: ${losses.map((l) => l.evidence_id).join(', ') || 'none'}.`,
        };
      }
      case 'AGT-04':
        return plan.draft;
      default:
        throw new Error('unknown agent');
    }
  }
}
