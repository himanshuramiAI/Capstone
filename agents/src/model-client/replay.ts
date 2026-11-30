import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { canonicalJson } from '@clearview/shared';
import {
  AgentOutputInvalidError,
  RecordingMissingError,
  type CompleteRequest,
  type CompleteResult,
  type ModelClient,
} from './port.ts';

export { AgentOutputInvalidError, RecordingMissingError };

/** sha256(agent | prompt_version | canonical input), hex. */
export const recordingKey = (agentId: string, promptVersion: string, input: unknown): string =>
  createHash('sha256')
    .update(`${agentId}|${promptVersion}|${canonicalJson(input)}`, 'utf8')
    .digest('hex');

/** Replays recorded responses. Never calls out: a miss throws. */
export class ReplayModelClient implements ModelClient {
  private readonly dir: string;
  constructor(dir: string) {
    this.dir = dir;
  }

  async complete<T>(req: CompleteRequest<T>): Promise<CompleteResult<T>> {
    const key = recordingKey(req.agent_id, req.prompt_version, req.input);
    const file = join(this.dir, `${key}.json`);
    if (!existsSync(file)) throw new RecordingMissingError(key);
    const recorded = JSON.parse(readFileSync(file, 'utf8')) as { output: unknown; model_id: string };
    const parsed = req.schema.safeParse(recorded.output);
    if (!parsed.success) throw new AgentOutputInvalidError();
    return { output: parsed.data, model_id: recorded.model_id };
  }
}
