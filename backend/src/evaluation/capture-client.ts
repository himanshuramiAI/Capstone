import { maskPii } from '@clearview/shared';
import {
  AgentOutputInvalidError,
  type CompleteRequest,
  type CompleteResult,
  type ModelClient,
} from '@clearview/agents';

export type CallOutcomeClass = 'ok' | 'invalid' | 'timeout' | 'http_error' | 'error';

export interface CapturedModelCall {
  call_id: string;
  agent_id: string;
  prompt_version: string;
  model_id: string;
  masked_input: unknown;
  raw_output?: unknown;
  latency_ms: number;
  outcome: CallOutcomeClass;
  error_message?: string;
  /** PII shapes found in the request that was actually sent (0 means masking held). Counts only, never the values. */
  pii_hits?: number;
  timestamp: string;
}

/** Number of PII shapes (BR/INF-09 rules) in every string of a request. Used to check that masking held before inference. */
export const countPii = (val: unknown): number => {
  if (typeof val === 'string') {
    return Object.values(maskPii(val).counts).reduce((n, c) => n + c, 0);
  }
  if (Array.isArray(val)) {
    return val.reduce<number>((n, v) => n + countPii(v), 0);
  }
  if (val !== null && typeof val === 'object') {
    return Object.values(val as Record<string, unknown>).reduce<number>((n, v) => n + countPii(v), 0);
  }
  return 0;
};

export const maskValuePii = (val: unknown): unknown => {
  if (typeof val === 'string') {
    return maskPii(val).text;
  }
  if (Array.isArray(val)) {
    return val.map(maskValuePii);
  }
  if (val !== null && typeof val === 'object') {
    const res: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      res[k] = maskValuePii(v);
    }
    return res;
  }
  return val;
};

export const sanitizeErrorMessage = (msg: string): string =>
  msg
    .replace(/Bearer\s+[A-Za-z0-9_\-.]+/gi, 'Bearer [REDACTED]')
    .replace(/(?:token|key|secret|password|pat)[=:\s]+([^\s&,]+)/gi, (match, val) =>
      match.replace(val, '[REDACTED]'),
    )
    .replace(/[a-zA-Z0-9_-]{16,}/g, (match) => {
      if (match.startsWith('CMP-') || match.startsWith('AGT-') || match.startsWith('PREC-')) return match;
      return '[REDACTED]';
    });

export const classifyCallError = (err: unknown): CallOutcomeClass => {
  if (err instanceof AgentOutputInvalidError || (err instanceof Error && err.name === 'AgentOutputInvalidError')) {
    return 'invalid';
  }
  if (err instanceof Error) {
    const name = err.name.toLowerCase();
    const msg = err.message.toLowerCase();
    if (name.includes('timeout') || name.includes('abort') || msg.includes('timeout') || msg.includes('aborted')) {
      return 'timeout';
    }
    if (msg.includes('status') || msg.includes('gateway') || msg.includes('http')) {
      return 'http_error';
    }
  }
  return 'error';
};

/**
 * Decorator that wraps any ModelClient and captures call telemetry at the boundary:
 * raw model output before any agent post-processing or error recovery, masked request
 * payload (no PII or secrets), latency, and outcome classification.
 */
export class CapturingModelClient implements ModelClient {
  private readonly calls: CapturedModelCall[] = [];
  private readonly callsByComplaint = new Map<string, CapturedModelCall[]>();
  private callCounter = 0;

  constructor(private readonly inner: ModelClient) {}

  private extractComplaintId(input: unknown): string | undefined {
    if (input !== null && typeof input === 'object') {
      const rec = input as Record<string, unknown>;
      if (typeof rec['complaint_id'] === 'string') {
        return rec['complaint_id'];
      }
    }
    return undefined;
  }

  async complete<T>(req: CompleteRequest<T>): Promise<CompleteResult<T>> {
    const callId = `call-${++this.callCounter}`;
    const complaintId = this.extractComplaintId(req.input);
    const modelId = req.model_id ?? 'unknown';
    const timestamp = new Date().toISOString();
    const t0 = Date.now();

    const maskedInput = maskValuePii(req.input);
    const piiHits = countPii(req.input);

    try {
      const result = await this.inner.complete(req);
      const latencyMs = Date.now() - t0;

      const record: CapturedModelCall = {
        call_id: callId,
        agent_id: req.agent_id,
        prompt_version: req.prompt_version,
        model_id: result.model_id || modelId,
        masked_input: maskedInput,
        raw_output: result.output,
        latency_ms: latencyMs,
        outcome: 'ok',
        pii_hits: piiHits,
        timestamp,
      };

      this.calls.push(record);
      if (complaintId) {
        const list = this.callsByComplaint.get(complaintId) ?? [];
        list.push(record);
        this.callsByComplaint.set(complaintId, list);
      }

      return result;
    } catch (err: unknown) {
      const latencyMs = Date.now() - t0;
      const outcome = classifyCallError(err);
      const rawMsg = err instanceof Error ? err.message : String(err);
      const sanitized = sanitizeErrorMessage(rawMsg);

      const record: CapturedModelCall = {
        call_id: callId,
        agent_id: req.agent_id,
        prompt_version: req.prompt_version,
        model_id: modelId,
        masked_input: maskedInput,
        latency_ms: latencyMs,
        outcome,
        error_message: sanitized,
        pii_hits: piiHits,
        timestamp,
      };

      this.calls.push(record);
      if (complaintId) {
        const list = this.callsByComplaint.get(complaintId) ?? [];
        list.push(record);
        this.callsByComplaint.set(complaintId, list);
      }

      throw err;
    }
  }

  getCalls(complaintId?: string): CapturedModelCall[] {
    if (complaintId) {
      return [...(this.callsByComplaint.get(complaintId) ?? [])];
    }
    return [...this.calls];
  }

  clear(complaintId?: string): void {
    if (complaintId) {
      this.callsByComplaint.delete(complaintId);
    } else {
      this.calls.length = 0;
      this.callsByComplaint.clear();
    }
  }
}
