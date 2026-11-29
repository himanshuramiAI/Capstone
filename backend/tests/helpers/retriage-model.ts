// Test double for re-triage runs. A re-triage changes the AGT-01 recording key (`retriage: true`), and no recording exists for
// it, so this adapter answers the re-run from the original recording and remembers the prompts it was given.
import {
  ReplayModelClient,
  type CompleteRequest,
  type CompleteResult,
  type ModelClient,
} from '@clearview/agents';
import { RECORDINGS_DIR } from './stack.ts';

export class RetriageAwareModel implements ModelClient {
  readonly retriagePrompts: string[] = [];
  private readonly replay = new ReplayModelClient(RECORDINGS_DIR);

  async complete<T>(req: CompleteRequest<T>): Promise<CompleteResult<T>> {
    const input = req.input as Record<string, unknown>;
    if (req.agent_id === 'AGT-01' && input.retriage === true) {
      this.retriagePrompts.push(req.system_prompt ?? '');
      return this.replay.complete({ ...req, input: { ...input, retriage: false } });
    }
    return this.replay.complete(req);
  }
}
