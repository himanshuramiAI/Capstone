import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CompleteRequest, CompleteResult, ModelClient } from './port.ts';
import { recordingKey } from './replay.ts';

/** Wraps a live client and writes recordings so replay mode can reproduce the run offline. */
export class RecordingModelClient implements ModelClient {
  constructor(
    private readonly inner: ModelClient,
    private readonly dir: string,
  ) {}

  async complete<T>(req: CompleteRequest<T>): Promise<CompleteResult<T>> {
    const result = await this.inner.complete(req);
    mkdirSync(this.dir, { recursive: true });
    const key = recordingKey(req.agent_id, req.prompt_version, req.input);
    writeFileSync(join(this.dir, `${key}.json`), JSON.stringify({ output: result.output, model_id: result.model_id }, null, 2));
    return result;
  }
}
