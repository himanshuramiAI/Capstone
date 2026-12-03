// Test double for re-triage runs: delegates to the synthetic oracle and remembers the Triage prompts it was given for
// re-triage runs, so tests can check the reviewer's hint reached the model.
import type { CompleteRequest, CompleteResult, ModelClient } from '@clearview/agents';
import { OracleModelClient } from '../../src/evaluation/oracle.ts';

export class RetriageAwareModel implements ModelClient {
  readonly retriagePrompts: string[] = [];
  private readonly oracle = new OracleModelClient();

  async complete<T>(req: CompleteRequest<T>): Promise<CompleteResult<T>> {
    const input = req.input as Record<string, unknown>;
    if (req.agent_id === 'AGT-01' && input.retriage === true) {
      this.retriagePrompts.push(req.system_prompt ?? '');
    }
    return this.oracle.complete(req);
  }
}
