import {
  AgentOutputInvalidError,
  type CompleteRequest,
  type CompleteResult,
  type ModelClient,
} from './port.ts';

export interface GatewayConfig {
  /** Gateway base URL (for example https://host/v1/chat-models). `/chat/completions` is appended unless already present. */
  url: string;
  token: string;
  /** Model ids come from configuration only (MODEL_ID_FAST, MODEL_ID_STRONG). */
  modelId: string;
}

interface ChatCompletion {
  choices?: Array<{ message?: { content?: unknown } }>;
}

const FALLBACK_SYSTEM = 'You are one agent in a complaints pipeline. Return a single JSON object only, with no prose and no code fence.';

/** Models sometimes wrap JSON in a fenced block even when asked not to; accept that, reject anything else. */
const parseJsonContent = (content: unknown): unknown => {
  if (typeof content !== 'string') return undefined;
  const fenced = /^\s*```(?:json)?\s*([\s\S]*?)\s*```\s*$/i.exec(content);
  try {
    return JSON.parse(fenced ? fenced[1]! : content);
  } catch {
    return undefined;
  }
};

/**
 * Live gateway adapter for an OpenAI-compatible chat endpoint (`POST <base>/chat/completions`). HTTPS only (TLS 1.2+ with
 * certificate validation, the Node default), explicit timeout, token from environment, temperature 0, JSON-object output.
 * The agent input is sent as the user message and the reply is validated with the agent's zod schema. Prompts and replies
 * contain customer text, so nothing here logs them and errors carry only the HTTP status.
 */
export class GatewayModelClient implements ModelClient {
  private readonly endpoint: string;
  private readonly cfg: GatewayConfig;

  constructor(cfg: GatewayConfig) {
    if (!cfg.url.startsWith('https://')) throw new Error('model gateway must use https');
    this.cfg = cfg;
    const base = cfg.url.replace(/\/+$/, '');
    this.endpoint = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
  }

  async complete<T>(req: CompleteRequest<T>): Promise<CompleteResult<T>> {
    const model = req.model_id ?? this.cfg.modelId;
    const res = await fetch(this.endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${this.cfg.token}` },
      body: JSON.stringify({
        model,
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: req.system_prompt ?? FALLBACK_SYSTEM },
          { role: 'user', content: JSON.stringify(req.input) },
        ],
      }),
      signal: AbortSignal.timeout(req.timeout_ms ?? 30_000),
    });
    if (!res.ok) throw new Error(`gateway status ${res.status}`);
    const body = (await res.json()) as ChatCompletion;
    const parsed = req.schema.safeParse(parseJsonContent(body.choices?.[0]?.message?.content));
    if (!parsed.success) throw new AgentOutputInvalidError();
    return { output: parsed.data, model_id: model };
  }
}
