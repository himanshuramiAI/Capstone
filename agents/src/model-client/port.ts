import type { ZodType } from 'zod';

/** Thrown when a model output fails its zod schema: counts as an agent failure (AGENT_FAILURE). */
export class AgentOutputInvalidError extends Error {
  constructor(message = 'model output failed schema validation') {
    super(message);
    this.name = 'AgentOutputInvalidError';
  }
}

export interface CompleteRequest<T> {
  agent_id: string;
  prompt_version: string;
  input: unknown;
  schema: ZodType<T>;
  /** Prompt text sent to the model. Never logged. */
  system_prompt?: string;
  /** Model id from configuration (MODEL_ID_FAST or MODEL_ID_STRONG). Never hard-coded. */
  model_id?: string | undefined;
  /** Hard timeout from the agent budget (ms). */
  timeout_ms?: number;
}

export interface CompleteResult<T> {
  output: T;
  model_id: string;
}

/** Port used by every agent. The runtime adapter is the gateway client; tests inject their own implementations. */
export interface ModelClient {
  complete<T>(req: CompleteRequest<T>): Promise<CompleteResult<T>>;
}
