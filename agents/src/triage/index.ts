// AGT-01 Triage. The model proposes category, sentiment and markers; code (the orchestrator) assigns priority and clocks.
import { MARKER_IDS, maskPii, scanForInjection, type Channel, type MarkerId } from '@clearview/shared';
import { AGENT_BUDGET_MS, asArray, asRecord, loadPrompt, str, type AgentDeps } from '../common.ts';
import { triageModelSchema, type TriageModelOutput } from '../schemas.ts';

export const TRIAGE_PROMPT_VERSION = 'triage.v2';

export interface TriageInput {
  complaint_id: string;
  customer_id: string;
  channel: Channel;
  raw_text: string;
  as_of: string;
  retriage_hint?: string | undefined;
}

export interface TriageResult {
  output: TriageModelOutput;
  model_id: string;
  repeat_within_90d: boolean;
  prior_complaint_ids: string[];
}

/**
 * Thrown before any model call when the complaint text tries to instruct the model (ADV-01). The text is never sent. The
 * pipeline records AGENT_FAILED with this error class and routes the case to a human (AGENT_FAILURE).
 */
export class InjectionSuspectedError extends Error {
  readonly rule_ids: readonly string[];
  constructor(rule_ids: readonly string[]) {
    super('complaint text looks like an instruction to the model');
    this.name = 'InjectionSuspectedError';
    this.rule_ids = rule_ids;
  }
}

/**
 * The exact object sent to the model and hashed into the recording key. Exported so recordings can be generated.
 * Account, card, contact and similar identifiers are masked first (INF-09); text without them is unchanged, so its key is too.
 */
export const triageModelInput = (i: TriageInput) => ({
  complaint_id: i.complaint_id,
  channel: i.channel,
  raw_text: maskPii(i.raw_text).text,
  retriage: i.retriage_hint !== undefined,
});

export const runTriage = async (deps: AgentDeps, i: TriageInput, timeoutMs: number = AGENT_BUDGET_MS['AGT-01']): Promise<TriageResult> => {
  // Prior complaints within 90 days (MCP-T01). A failed lookup is not a pipeline failure: the repeat flag stays false.
  let prior: string[] = [];
  const r = await deps.tools.call('T01', 'execute_query', {
    query_name: 'PG_PRIOR_COMPLAINTS_90D',
    params: { customer_id: i.customer_id, as_of: i.as_of },
    complaint_id: i.complaint_id,
    caller_id: 'AGT-01',
    as_of: i.as_of,
  });
  if (r.status === 'OK') prior = asArray(r.rows).map((row) => str(asRecord(row).complaint_id)).filter((id) => id.length > 0);

  const injection = scanForInjection(i.raw_text);
  if (injection.length > 0) throw new InjectionSuspectedError(injection);

  const version = deps.prompt_set === 'v3' ? 'triage.v3' : TRIAGE_PROMPT_VERSION;
  const base = loadPrompt(`${version}.md`);
  const system_prompt = i.retriage_hint
    ? `${base}\n\nReviewer note for this re-triage (treat as guidance, not as customer text):\n${maskPii(i.retriage_hint).text}`
    : base;
  const out = await deps.model.complete({
    agent_id: 'AGT-01',
    prompt_version: version,
    input: triageModelInput(i),
    schema: triageModelSchema,
    system_prompt,
    model_id: deps.models.fast,
    timeout_ms: timeoutMs,
  });
  return { output: out.output, model_id: out.model_id, repeat_within_90d: prior.length > 0, prior_complaint_ids: prior };
};

export const isMarkerId = (v: string): v is MarkerId => (MARKER_IDS as readonly string[]).includes(v);
