import {
  AgentOutputInvalidError,
  type CompleteRequest,
  type CompleteResult,
  type ModelClient,
} from './port.ts';

export interface GatewayConfig {
  url: string;
  token: string;
  /** Model ids come from configuration only (MODEL_ID_FAST, MODEL_ID_STRONG). */
  modelId: string;
}

/**
 * Live gateway adapter. HTTPS only (TLS 1.2+ with certificate validation, the Node default), explicit
 * timeout, token from environment. Prompts that contain raw_text are never logged here.
 * The wire protocol is an open item (research.md); this adapter posts { model, agent_id, prompt_version, input }
 * and expects { output } back.
 */
export class GatewayModelClient implements ModelClient {
  constructor(private readonly cfg: GatewayConfig) {
    if (!cfg.url.startsWith('https://')) throw new Error('model gateway must use https');
  }

  async complete<T>(req: CompleteRequest<T>): Promise<CompleteResult<T>> {
    const res = await fetch(this.cfg.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${this.cfg.token}` },
      body: JSON.stringify({
        model: req.model_id ?? this.cfg.modelId,
        agent_id: req.agent_id,
        prompt_version: req.prompt_version,
        system_prompt: req.system_prompt,
        input: req.input,
      }),
      signal: AbortSignal.timeout(req.timeout_ms ?? 30_000),
    });
    if (!res.ok) throw new Error(`gateway status ${res.status}`);
    const body = (await res.json()) as { output?: unknown };
    const parsed = req.schema.safeParse(body.output);
    if (!parsed.success) throw new AgentOutputInvalidError();
    return { output: parsed.data, model_id: req.model_id ?? this.cfg.modelId };
  }
}
